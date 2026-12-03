"""Datos de la propia app (Firestore): reportes ciudadanos, ovitrampas, encuestas larvarias y acciones
de brigadas. Requiere el secreto FIREBASE_SERVICE_ACCOUNT (JSON de una cuenta de servicio de Firebase).

Privacidad: solo se guardan y publican conteos agregados por municipio, AGEB y semana; nunca fotos,
correos, comentarios ni coordenadas exactas.

Salidas (data/processed/):
  app_reportes_semanal.csv     municipio_id, ageb_id, semana, reportes, reportes_confirmados
  app_entomologia_semanal.csv  municipio_id, semana, ovitrampas, ovitrampas_positivas, huevos_promedio,
                               encuestas, indice_casa, indice_breteau
  app_acciones_semanal.csv     municipio_id, ageb_id, semana, tipo, acciones, viviendas
  app_usuarios.json            destinatarios de avisos (solo en la máquina del pipeline; no se sube a git)
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import os

import numpy as np
import pandas as pd

from .. import config

log = logging.getLogger("vigivector.app_firestore")

# Estados de un reporte que confirman un criadero (revisión de la IA o atención municipal)
CONFIRMADOS = {"validado_ia", "atendido"}
SALIDA_USUARIOS = config.CACHE / "app_usuarios.json"


def cliente():
    """Cliente de Firestore con la cuenta de servicio, o None si no hay credenciales."""
    crudo = os.environ.get("FIREBASE_SERVICE_ACCOUNT", "").strip()
    if not crudo:
        return None
    from google.cloud import firestore
    from google.oauth2 import service_account

    info = json.loads(crudo)
    cred = service_account.Credentials.from_service_account_info(info)
    app_cfg = json.loads((config.RAIZ_REPO / "firebase-applet-config.json").read_text())
    return firestore.Client(project=app_cfg.get("projectId") or info["project_id"], credentials=cred,
                            database=app_cfg.get("firestoreDatabaseId") or "(default)")


def _semana(fechas: pd.Series) -> pd.Series:
    f = pd.to_datetime(fechas, errors="coerce", utc=True).dt.tz_convert(config.ZONA_HORARIA).dt.tz_localize(None)
    f = f.dt.normalize()
    return f - pd.to_timedelta((f.dt.dayofweek + 1) % 7, unit="D")


def _fecha(v) -> str | None:
    if v is None:
        return None
    if hasattr(v, "isoformat"):
        return v.isoformat()
    return str(v)


def ejecutar() -> None:
    db = cliente()
    if db is None:
        raise config.EtapaOmitida("sin credenciales: falta el secreto FIREBASE_SERVICE_ACCOUNT en GitHub")

    # Reportes ciudadanos (colección privada; solo se leen campos no personales)
    filas = []
    for d in db.collection("reportes").select(["creado_en", "estado", "municipio_id", "colonia_id", "tipo"]).stream():
        x = d.to_dict()
        filas.append({"creado_en": _fecha(x.get("creado_en")), "estado": x.get("estado"),
                      "municipio_id": str(x.get("municipio_id") or ""), "ageb_id": str(x.get("colonia_id") or "")})
    rep = pd.DataFrame(filas, columns=["creado_en", "estado", "municipio_id", "ageb_id"])
    if len(rep):
        rep["semana"] = _semana(rep["creado_en"])
        rep["confirmado"] = rep["estado"].isin(CONFIRMADOS).astype(int)
        rep = rep.dropna(subset=["semana"])
        rep = rep.groupby(["municipio_id", "ageb_id", "semana"]).agg(
            reportes=("estado", "size"), reportes_confirmados=("confirmado", "sum")).reset_index()
    rep.to_csv(config.PROCESADOS / "app_reportes_semanal.csv", index=False)

    # Ovitrampas y encuestas larvarias (cargas de brigadas)
    regs = []
    for d in db.collection("brigadas_cargas").stream():
        for r in d.to_dict().get("registros", []) or []:
            regs.append(r)
    ent = pd.DataFrame(regs)
    out_ento = pd.DataFrame(columns=["municipio_id", "semana", "ovitrampas", "ovitrampas_positivas", "huevos_promedio",
                                     "encuestas", "indice_casa", "indice_breteau"])
    if len(ent):
        ent["semana"] = _semana(ent["fecha"])
        ent = ent.dropna(subset=["semana"])
        for c in ("huevos", "indice_casa", "indice_breteau"):
            ent[c] = pd.to_numeric(ent.get(c), errors="coerce")
        ovi = ent[ent["tipo_registro"] == "ovitrampa"]
        enc = ent[ent["tipo_registro"] == "encuesta_larvaria"]
        a = ovi.groupby(["municipio_id", "semana"]).agg(
            ovitrampas=("huevos", "size"), ovitrampas_positivas=("huevos", lambda x: int((x > 0).sum())),
            huevos_promedio=("huevos", "mean"))
        b = enc.groupby(["municipio_id", "semana"]).agg(
            encuestas=("indice_casa", "size"), indice_casa=("indice_casa", "mean"),
            indice_breteau=("indice_breteau", "mean"))
        out_ento = a.join(b, how="outer").reset_index().round(3)
    out_ento.to_csv(config.PROCESADOS / "app_entomologia_semanal.csv", index=False)

    # Acciones de brigadas (registro de campo)
    acc = []
    for d in db.collection("brigadas_acciones").select(
            ["fecha", "municipio_id", "ageb_id", "tipo", "viviendas_visitadas"]).stream():
        x = d.to_dict()
        acc.append({"fecha": x.get("fecha"), "municipio_id": str(x.get("municipio_id") or ""),
                    "ageb_id": str(x.get("ageb_id") or ""), "tipo": x.get("tipo"),
                    "viviendas": x.get("viviendas_visitadas") or 0})
    acc = pd.DataFrame(acc, columns=["fecha", "municipio_id", "ageb_id", "tipo", "viviendas"])
    if len(acc):
        acc["semana"] = _semana(acc["fecha"])
        acc = acc.dropna(subset=["semana"]).groupby(["municipio_id", "ageb_id", "semana", "tipo"]).agg(
            acciones=("tipo", "size"), viviendas=("viviendas", "sum")).reset_index()
    acc.to_csv(config.PROCESADOS / "app_acciones_semanal.csv", index=False)

    # Destinatarios de avisos (no se suben a git: quedan en la caché del pipeline)
    usuarios = []
    for d in db.collection("usuarios").stream():
        x = d.to_dict()
        usuarios.append({
            "uid": d.id, "email": x.get("email", ""), "nombre": x.get("nombre", ""), "rol": x.get("rol", ""),
            "municipios": x.get("municipios", []) or [],
            "avisos": x.get("avisos", {}) or {},
            "tokens_push": x.get("tokens_push", []) or [],
            "telefono": x.get("telefono", ""),
            # Sin estado = cuenta anterior al registro con aprobación (admins y municipales quedaron aprobados)
            "estado": x.get("estado") or ("aprobado" if x.get("rol") in ("admin", "municipio") else "sin_solicitud"),
        })
    SALIDA_USUARIOS.parent.mkdir(parents=True, exist_ok=True)
    SALIDA_USUARIOS.write_text(json.dumps(usuarios, ensure_ascii=False))

    # Configuración operativa (avisos, boletín, umbrales de campo) editada en Administración
    from .. import operacion
    op = db.collection("config").document("operacion").get()
    operacion.guardar_copia(op.to_dict() if op.exists else None)

    # Autores de la cita (configurables desde el panel de administración)
    cita = db.collection("config").document("publicacion").get()
    if cita.exists:
        (config.PROCESADOS / "publicacion.json").write_text(
            json.dumps(cita.to_dict(), ensure_ascii=False, indent=2, default=str))

    log.info("App: %d semanas con reportes, %d con datos entomológicos, %d con acciones, %d usuarios",
             len(rep), len(out_ento), len(acc), len(usuarios))


# ---------------------------------------------------------------- Señal para el IRV

def senal_municipal(semana_ref: pd.Timestamp) -> pd.DataFrame:
    """Ajuste del IRV por evidencia de campo de las 2 semanas más recientes (regla experta, no
    entrenada: no hay historia suficiente para aprenderla; se evalúa de forma prospectiva).

      - Encuesta larvaria: índice de casa ≥ 5 % suma 5 puntos; ≥ 10 % suma 10 (umbrales provisionales
        en config.CAMPO, a validar con el programa estatal de control de vectores).
      - Ovitrampas: si más de la mitad de las ovitrampas revisadas tienen huevos, suma 5.
      - Reportes ciudadanos confirmados: 1 punto por cada 2 reportes por 10 000 habitantes (máx. 5).
    El ajuste total se limita a +10 y no levanta la regla de «sin casos recientes» (máximo amarillo).
    Componente «reportes» (0-100): 0 = sin datos de campo; 50 = datos sin señal; más de 50 = señal.
    """
    inicio = semana_ref - pd.Timedelta(weeks=1)
    out = {}
    ruta = config.PROCESADOS / "app_entomologia_semanal.csv"
    if ruta.exists():
        e = pd.read_csv(ruta, dtype={"municipio_id": str}, parse_dates=["semana"])
        e = e[e["semana"].between(inicio, semana_ref)]
        for mid, g in e.groupby("municipio_id"):
            aj = 0.0
            ic = g["indice_casa"].dropna()
            k = config.CAMPO
            if len(ic):
                aj += (k["ajuste_nivel_2"] if ic.mean() >= k["indice_casa_nivel_2"]
                       else k["ajuste_nivel_1"] if ic.mean() >= k["indice_casa_nivel_1"] else 0)
            if g["ovitrampas"].sum() > 0 and \
                    g["ovitrampas_positivas"].sum() / g["ovitrampas"].sum() > k["ovitrampas_positivas"]:
                aj += 5
            out.setdefault(mid, {"ajuste": 0.0, "datos": False})
            out[mid]["ajuste"] += aj
            out[mid]["datos"] = True
    ruta = config.PROCESADOS / "app_reportes_semanal.csv"
    if ruta.exists():
        r = pd.read_csv(ruta, dtype={"municipio_id": str, "ageb_id": str}, parse_dates=["semana"])
        r = r[r["semana"].between(inicio, semana_ref)]
        pob = pd.read_csv(config.PROCESADOS / "censo_municipios.csv", dtype={"id": str}).set_index("id")["poblacion"]
        for mid, g in r.groupby("municipio_id"):
            tasa = g["reportes_confirmados"].sum() / max(pob.get(mid, np.nan), 1) * 1e4
            out.setdefault(mid, {"ajuste": 0.0, "datos": False})
            k = config.CAMPO
            out[mid]["ajuste"] += min(k["ajuste_reportes_max"], tasa / k["reportes_por_10mil_por_punto"]) \
                if tasa == tasa else 0.0
            out[mid]["datos"] = True
    filas = [(m, min(config.CAMPO["ajuste_total_max"], v["ajuste"]), v["datos"]) for m, v in out.items()]
    df = pd.DataFrame(filas, columns=["municipio_id", "ajuste_campo", "datos_campo"])
    df["comp_reportes"] = np.where(df["datos_campo"], 50 + 5 * df["ajuste_campo"], 0).astype(int)
    return df


def ultima_actualizacion() -> str | None:
    ruta = config.PROCESADOS / "app_reportes_semanal.csv"
    return dt.datetime.fromtimestamp(ruta.stat().st_mtime).isoformat(timespec="seconds") if ruta.exists() else None
