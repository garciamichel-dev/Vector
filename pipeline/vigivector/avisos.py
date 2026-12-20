"""Avisos automáticos.

1. Alertas a usuarios municipales cuando su municipio SUBE a naranja o a rojo (un aviso por subida; no
   se repite mientras se mantenga el nivel; si baja de naranja, la siguiente subida vuelve a avisar).
2. Vigilancia del sistema: si alguna etapa falló o los datos están atrasados, avisa a los
   administradores (correo) y el workflow abre un issue en GitHub (te llega por correo de GitHub).

Canales (cada uno se activa solo si su secreto existe en GitHub):
  correo    GMAIL_USER, GMAIL_APP_PASSWORD (contraseña de aplicación de Gmail)
  push      FIREBASE_SERVICE_ACCOUNT (Firebase Cloud Messaging); los usuarios activan las
            notificaciones desde la app y su token queda en usuarios/{uid}.tokens_push
  whatsapp  WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_PLANTILLA (Meta Cloud API). Apagado por ahora.

Estado (sin datos personales): pipeline/historico/avisos_estado.json
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import os
import smtplib
from email.message import EmailMessage
from zoneinfo import ZoneInfo

import requests

from . import config
from .fuentes.app_firestore import SALIDA_USUARIOS

log = logging.getLogger("vigivector.avisos")

ESTADO = config.RAIZ_PIPELINE / "historico" / "avisos_estado.json"
URL_APP = os.environ.get("VV_URL_APP", "https://vigivector.ai.studio")
RANGO = {"verde": 0, "amarillo": 1, "naranja": 2, "rojo": 3}
ADMIN_RESPALDO = os.environ.get("VV_ADMIN_EMAIL", "garcia.michel@gmail.com")
NOMBRE_NIVEL = {"naranja": "NARANJA (precaución)", "rojo": "ROJO (alerta)"}


# ---------------------------------------------------------------- Canales

def envio_activo() -> bool:
    """Solo la rama principal envía avisos (las pruebas en otras ramas no notifican a nadie)."""
    return os.environ.get("VV_ENVIAR_AVISOS") == "1"


def correo_disponible() -> bool:
    return bool(os.environ.get("GMAIL_USER") and os.environ.get("GMAIL_APP_PASSWORD"))


def enviar_correo(destinos: list[str], asunto: str, html: str, texto: str,
                  adjuntos: list[tuple[str, bytes, str]] | None = None) -> int:
    """Envía un correo (copia oculta a todos). Devuelve cuántos destinatarios."""
    destinos = sorted({d.strip() for d in destinos if d and "@" in d})
    if not destinos or not correo_disponible():
        return 0
    if not envio_activo():
        log.info("[simulación] correo «%s» a %d destinatarios", asunto, len(destinos))
        return 0
    usuario = os.environ["GMAIL_USER"]
    msg = EmailMessage()
    msg["Subject"] = asunto
    msg["From"] = f"VigiVector <{usuario}>"
    msg["To"] = usuario
    msg["Bcc"] = ", ".join(destinos)
    msg.set_content(texto)
    msg.add_alternative(html, subtype="html")
    for nombre, datos, tipo in adjuntos or []:
        principal, sub = tipo.split("/")
        msg.add_attachment(datos, maintype=principal, subtype=sub, filename=nombre)
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=60) as s:
        s.login(usuario, os.environ["GMAIL_APP_PASSWORD"].replace(" ", ""))
        s.send_message(msg)
    return len(destinos)


def _token_fcm() -> tuple[str, str] | None:
    crudo = os.environ.get("FIREBASE_SERVICE_ACCOUNT", "").strip()
    if not crudo:
        return None
    from google.auth.transport.requests import Request
    from google.oauth2 import service_account
    info = json.loads(crudo)
    cred = service_account.Credentials.from_service_account_info(
        info, scopes=["https://www.googleapis.com/auth/firebase.messaging"])
    cred.refresh(Request())
    app_cfg = json.loads((config.RAIZ_REPO / "firebase-applet-config.json").read_text())
    return cred.token, app_cfg.get("projectId") or info["project_id"]


def _con_sitio() -> bool:
    """Los avisos no enlazan el sitio mientras no esté en su dirección definitiva (mismo interruptor que el
    boletín: Administración → Boletín → «Mostrar el sitio», o VV_BOLETIN_CON_SITIO=1)."""
    from . import operacion
    return os.environ.get("VV_BOLETIN_CON_SITIO") == "1" or bool(operacion.cargar()["boletin"]["mostrar_sitio"])


def enviar_push(tokens: list[str], titulo: str, cuerpo: str, url: str | None) -> tuple[int, list[str]]:
    """Notificación web (FCM HTTP v1). Devuelve (enviados, tokens inválidos)."""
    if tokens and not envio_activo():
        log.info("[simulación] push «%s» a %d dispositivos", titulo, len(set(tokens)))
        return 0, []
    auth = _token_fcm() if tokens else None
    if not auth:
        return 0, []
    token, proyecto = auth
    enviados, invalidos = 0, []
    for t in set(tokens):
        r = requests.post(
            f"https://fcm.googleapis.com/v1/projects/{proyecto}/messages:send",
            headers={"Authorization": f"Bearer {token}"}, timeout=30,
            json={"message": {"token": t,
                              "notification": {"title": titulo, "body": cuerpo},
                              **({"webpush": {"fcm_options": {"link": url},
                                              "notification": {"icon": f"{URL_APP}/pwa-192x192.png"}}} if url else {})}})
        if r.ok:
            enviados += 1
        elif r.status_code in (400, 404) and ("UNREGISTERED" in r.text or "INVALID_ARGUMENT" in r.text):
            invalidos.append(t)
        else:
            log.warning("Push falló (%s): %s", r.status_code, r.text[:200])
    return enviados, invalidos


def whatsapp_disponible() -> bool:
    return all(os.environ.get(k) for k in ("WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "WHATSAPP_PLANTILLA"))


def enviar_whatsapp(telefonos: list[str], parametros: list[str]) -> int:
    """Mensaje de plantilla aprobada por Meta (WhatsApp Business Cloud API). Apagado si no hay secretos."""
    if not whatsapp_disponible():
        return 0
    if not envio_activo():
        log.info("[simulación] WhatsApp a %d teléfonos", len({t for t in telefonos if t}))
        return 0
    n = 0
    for tel in {t for t in telefonos if t}:
        r = requests.post(
            f"https://graph.facebook.com/v20.0/{os.environ['WHATSAPP_PHONE_ID']}/messages", timeout=30,
            headers={"Authorization": f"Bearer {os.environ['WHATSAPP_TOKEN']}"},
            json={"messaging_product": "whatsapp", "to": tel.lstrip("+"), "type": "template",
                  "template": {"name": os.environ["WHATSAPP_PLANTILLA"], "language": {"code": "es_MX"},
                               "components": [{"type": "body", "parameters": [
                                   {"type": "text", "text": p} for p in parametros]}]}})
        n += int(r.ok)
        if not r.ok:
            log.warning("WhatsApp falló (%s): %s", r.status_code, r.text[:200])
    return n


def _quitar_tokens(invalidos: dict[str, list[str]]) -> None:
    if not invalidos:
        return
    try:
        from google.cloud import firestore
        from .fuentes.app_firestore import cliente
        db = cliente()
        for uid, toks in invalidos.items():
            db.collection("usuarios").document(uid).update({"tokens_push": firestore.ArrayRemove(toks)})
    except Exception as e:  # noqa: BLE001
        log.warning("No se pudieron limpiar tokens push inválidos: %s", e)


# ---------------------------------------------------------------- Alertas por municipio

def _usuarios() -> list[dict]:
    """Solo cuentas aprobadas por un administrador (las pendientes, suspendidas o desactivadas no reciben nada)."""
    todos = json.loads(SALIDA_USUARIOS.read_text()) if SALIDA_USUARIOS.exists() else []
    return [u for u in todos if u.get("estado", "aprobado") == "aprobado"]


def _quiere(u: dict, canal: str) -> bool:
    pref = u.get("avisos") or {}
    if canal in pref:
        return bool(pref[canal])
    return canal == "correo" and u.get("rol") in ("municipio", "admin")   # correo activado por defecto


def _destinatarios(mid: str, usuarios: list[dict]) -> list[dict]:
    return [u for u in usuarios if u.get("rol") == "admin"
            or (u.get("rol") in ("municipio", "brigadista") and mid in (u.get("municipios") or []))]


def ejecutar() -> None:
    salida = config.SALIDA_WEB
    idx = json.loads((salida / "riesgo" / "index.json").read_text())
    vigente = idx["vigente"]
    actual = json.loads((salida / "riesgo" / vigente / "municipios.json").read_text())
    estado = json.loads(ESTADO.read_text()) if ESTADO.exists() else {}
    primera_vez = not estado
    usuarios = _usuarios()
    from . import operacion
    op = operacion.cargar()["avisos"]
    umbral = RANGO[op["nivel_minimo"]]
    subidas = []
    for mid, z in actual.items():
        previo = estado.get(mid, {}).get("nivel", "verde")
        nivel = z["nivel"]
        if RANGO[nivel] >= umbral and RANGO[nivel] > RANGO[previo] and not primera_vez:
            subidas.append((mid, z, previo))
        # Se recuerda el nivel más alto avisado; si baja del umbral, se reinicia
        if RANGO[nivel] < umbral:
            estado[mid] = {"nivel": nivel, "semana": vigente}
        elif RANGO[nivel] > RANGO[previo]:
            estado[mid] = {"nivel": nivel, "semana": vigente}
    ESTADO.parent.mkdir(parents=True, exist_ok=True)
    ESTADO.write_text(json.dumps(estado, ensure_ascii=False, indent=1, sort_keys=True))
    if primera_vez:
        log.info("Avisos: estado inicial registrado (%d municipios); no se envía nada la primera vez", len(estado))
        return
    if not subidas:
        log.info("Avisos: ningún municipio subió a %s o más", op["nivel_minimo"])
        return
    if op["pausados"]:
        log.info("Avisos pausados desde Administración: %d subidas registradas sin enviar", len(subidas))
        return

    invalidos: dict[str, list[str]] = {}
    totales = {"correo": 0, "push": 0, "whatsapp": 0}
    con_sitio = _con_sitio()
    for mid, z, previo in subidas:
        url = f"{URL_APP}/tablero?municipio={mid}" if con_sitio else None
        titulo = f"VigiVector: {z['nombre']} subió a {z['nivel'].upper()}"
        pron = ", ".join(f"+{p['horizonte_dias']} d: {p['irv']}" for p in z.get("pronostico", []))
        cuerpo = (f"Índice de riesgo {z['irv']}/100 (antes {previo}). Pronóstico IRV {pron}. "
                  f"Semana {vigente}.")
        html = (f"<p><strong>{z['nombre']}</strong> pasó a nivel "
                f"<strong>{NOMBRE_NIVEL.get(z['nivel'], z['nivel'])}</strong> en la semana del {vigente}.</p>"
                f"<p>Índice de Riesgo Vectorial: <strong>{z['irv']}/100</strong> (nivel anterior: {previo}).<br>"
                f"Pronóstico: {pron}.<br>Casos recientes: {z.get('casos_semana') or 0} por semana"
                f"{' (estimación)' if z.get('es_estimacion') else ''}.</p>"
                + (f"<p><a href=\"{url}\">Abrir el tablero del municipio</a></p>" if url else "") +
                f"<p style=\"color:#64748b;font-size:12px\">Herramienta de apoyo preventivo; no sustituye la "
                f"información oficial de la Secretaría de Salud."
                f"{' Puede cambiar sus avisos en la app (Tablero → Mis avisos).' if url else ''}</p>")
        dest = _destinatarios(mid, usuarios)
        if not dest:
            dest = [{"email": ADMIN_RESPALDO, "rol": "admin"}]
        if op["correo"]:
            totales["correo"] += enviar_correo([u["email"] for u in dest if _quiere(u, "correo")] + op["correos_extra"],
                                               titulo, html, f"{titulo}\n{cuerpo}" + (f"\n{url}" if url else ""))
        for u in dest:
            if op["push"] and _quiere(u, "push") and u.get("tokens_push"):
                n, inv = enviar_push(u["tokens_push"], titulo, cuerpo, url)
                totales["push"] += n
                if inv:
                    invalidos.setdefault(u["uid"], []).extend(inv)
        if op["whatsapp"]:
            totales["whatsapp"] += enviar_whatsapp([u.get("telefono", "") for u in dest if _quiere(u, "whatsapp")],
                                                   [z["nombre"], z["nivel"], str(z["irv"]), url or "app VigiVector"])
    _quitar_tokens(invalidos)
    log.info("Avisos: %d municipios subieron; enviados %s", len(subidas), totales)


# ---------------------------------------------------------------- Vigilancia del sistema

ESTADO_VIGILANCIA = config.RAIZ_PIPELINE / "historico" / "vigilancia_estado.json"
SALTO_ALERTAS = 25       # municipios en naranja o rojo: cambio semana a semana que se revisa a mano (de 130)
FACTOR_ANCLA = 3.0       # el ancla del naranja (a50) se multiplica o divide por más de 3 entre reentrenamientos


ARCHIVOS_METODOLOGIA = ("metricas.json", "backtesting_merida.png", "backtesting_peninsula.png", "experimentos.json")


def revisar_metodologia(reportes=None, salida=None) -> list[str]:
    """Lo publicado en Conóceme (public/data/v1/metodologia) debe ser idéntico a pipeline/reports."""
    reportes = reportes or config.REPORTES
    salida = salida or config.SALIDA_WEB / "metodologia"
    distintos = [n for n in ARCHIVOS_METODOLOGIA
                 if (reportes / n).exists() and (not (salida / n).exists()
                                                 or (reportes / n).read_bytes() != (salida / n).read_bytes())]
    return [f"Conóceme desincronizado con pipeline/reports: {', '.join(distintos)} (correr la etapa «predecir»)"] \
        if distintos else []


def revisar_saltos(salida=None, ruta_estado=None) -> list[str]:
    """Saltos anómalos que no son fallos pero conviene revisar (plan 2.4): número de municipios en alerta y
    anclas de calibración del IRV. Guarda lo visto para compararlo en la siguiente corrida."""
    salida = salida or config.SALIDA_WEB
    ruta_estado = ruta_estado or ESTADO_VIGILANCIA
    estado = json.loads(ruta_estado.read_text()) if ruta_estado.exists() else {}
    problemas = []
    idx = salida / "riesgo" / "index.json"
    if idx.exists():
        vigente = json.loads(idx.read_text())["vigente"]
        mun = salida / "riesgo" / vigente / "municipios.json"
        if mun.exists():
            n = sum(1 for z in json.loads(mun.read_text()).values() if z.get("nivel") in ("naranja", "rojo"))
            previo = estado.get("alertas")
            if previo and previo["semana"] != vigente and abs(n - previo["n"]) > SALTO_ALERTAS:
                problemas.append(f"Salto en municipios en alerta: {previo['n']} (semana {previo['semana']}) → {n} "
                                 f"(semana {vigente}); revisar los datos de la DGE antes de difundir")
            if not previo or previo["semana"] != vigente:
                estado["alertas"] = {"semana": vigente, "n": n, "previo": previo}
    mod = salida / "metodologia" / "modelo.json"
    if mod.exists():
        anclas = {h: a[2] for h, a in json.loads(mod.read_text()).get("anclas_probabilidad", {}).items() if len(a) == 5}
        previas = estado.get("anclas", {})
        for h, a50 in anclas.items():
            p = previas.get(h)
            if p and a50 > 0 and p > 0 and not (1 / FACTOR_ANCLA <= a50 / p <= FACTOR_ANCLA):
                problemas.append(f"Salto en la calibración del IRV (horizonte {h}): el ancla del naranja pasó de "
                                 f"{p:.4f} a {a50:.4f}; revisar el reentrenamiento")
        if anclas:
            estado["anclas"] = anclas
    ruta_estado.parent.mkdir(parents=True, exist_ok=True)
    ruta_estado.write_text(json.dumps(estado, ensure_ascii=False, indent=1, sort_keys=True))
    return problemas


def vigilancia() -> dict:
    """Revisa fallos de la corrida y antigüedad de los datos. Devuelve el diagnóstico (y avisa)."""
    ahora = dt.datetime.now(ZoneInfo(config.ZONA_HORARIA))
    problemas = []
    ruta_f = config.REPORTES / "fallos.json"
    if ruta_f.exists():
        f = json.loads(ruta_f.read_text())
        for etapa in f.get("fallos", []):
            problemas.append(f"Falló la etapa «{etapa}»: {f.get('detalle', {}).get(etapa, '')[:300]}")
    try:
        problemas += revisar_metodologia() + revisar_saltos()
    except Exception as e:  # noqa: BLE001 — la vigilancia nunca debe fallar por esta revisión
        log.warning("No se pudo revisar saltos anómalos: %s", e)
    meta = config.SALIDA_WEB / "meta.json"
    if meta.exists():
        m = json.loads(meta.read_text())
        gen = dt.datetime.fromisoformat(m["generado_en"])
        if (ahora - gen).total_seconds() > 30 * 3600:
            problemas.append(f"Los datos de la app no se actualizan desde {m['generado_en']}")
        for fuente in m.get("fuentes", []):
            if fuente.get("estado") == "retrasada":
                problemas.append(f"Fuente atrasada: {fuente['nombre']} (última: {fuente.get('ultima_actualizacion')})")
    res = {"fecha": ahora.isoformat(timespec="seconds"), "problemas": problemas}
    (config.REPORTES / "vigilancia.json").write_text(json.dumps(res, ensure_ascii=False, indent=2))
    if problemas:
        admins = [u["email"] for u in _usuarios() if u.get("rol") == "admin"] or [ADMIN_RESPALDO]
        texto = "\n".join(f"- {p}" for p in problemas)
        enviar_correo(admins, "VigiVector: revisar el proceso automático",
                      "<p>El proceso automático de VigiVector detectó:</p><ul>"
                      + "".join(f"<li>{p}</li>" for p in problemas)
                      + "</ul><p>Detalle en GitHub → Actions.</p>", texto)
        log.warning("Vigilancia: %d problemas", len(problemas))
    else:
        log.info("Vigilancia: sin problemas")
    return res
