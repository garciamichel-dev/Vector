"""Uso: python -m vigivector <etapa> [<etapa> ...]

Etapas: inegi, osm, dge, dge_cortes, power, imerg, app, descargar (todas las anteriores),
        experimentales (fuera de «todo»): modis, osm_hospedaje, serotipos,
        modelo (entrena + backtesting), predecir (pronóstico vigente + JSON de la app),
        diario (corrida ligera: casos, clima, lluvia, app, pronóstico con el modelo de la semana, histórico,
                boletín y avisos; sin reentrenar), todo (corrida semanal: todas las fuentes, reentrenamiento,
                backtesting y lo anterior),
        historico (Predicción vs Real), retrospectivo (regenera los pronósticos simulados),
        experimentos (selección pre-registrada de variables), diagnostico, todo
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import os
import sys
import time
import traceback
from zoneinfo import ZoneInfo

from . import config

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("vigivector")

ESTADO = config.PROCESADOS / "estado_fuentes.json"


def _registrar(fuente: str, ok: bool, detalle: str = "") -> None:
    estado = json.loads(ESTADO.read_text()) if ESTADO.exists() else {}
    previo = estado.get(fuente, {})
    ahora = dt.datetime.now(ZoneInfo(config.ZONA_HORARIA)).isoformat(timespec="seconds")
    estado[fuente] = {
        "ultimo_intento": ahora,
        "ultima_actualizacion": ahora if ok else previo.get("ultima_actualizacion"),
        "ok": ok,
        "detalle": detalle[-500:],
    }
    ESTADO.write_text(json.dumps(estado, indent=2, ensure_ascii=False))


def _correr_base(nombre: str, fn, indice: int = 1, total: int = 1) -> bool:
    from .progreso import PROGRESO
    t0 = time.time()
    log.info("==== %s ====", nombre)
    PROGRESO.etapa(nombre, indice, total)
    try:
        fn()
        _registrar(nombre, True)
        log.info("==== %s OK (%.0f s) ====", nombre, time.time() - t0)
        PROGRESO.fin_etapa(nombre, "ok", time.time() - t0)
        return True
    except config.EtapaOmitida as e:
        log.warning("==== %s OMITIDA: %s ====", nombre, e)
        _registrar(nombre, False, f"omitida: {e}")
        PROGRESO.fin_etapa(nombre, "omitida", time.time() - t0, str(e))
        return True
    except Exception as e:
        log.error("==== %s FALLÓ: %s ====\n%s", nombre, e, traceback.format_exc())
        _registrar(nombre, False, f"{type(e).__name__}: {e}")
        PROGRESO.fin_etapa(nombre, "fallo", time.time() - t0, f"{type(e).__name__}: {str(e)[:160]}")
        return False


def _publicar_sistema(etapas: list[str], fallos: list[str]) -> None:
    """Estado del sistema para Administración (public/data/v1/sistema.json): sin secretos ni datos personales."""
    from . import __version__
    ruta = config.SALIDA_WEB / "sistema.json"
    try:
        previo = json.loads(ruta.read_text()) if ruta.exists() else {}
    except json.JSONDecodeError:
        previo = {}
    ahora = dt.datetime.now(ZoneInfo(config.ZONA_HORARIA)).isoformat(timespec="seconds")
    estado = json.loads(ESTADO.read_text()) if ESTADO.exists() else {}
    if etapas != ["vigilancia"]:
        previo["corrida"] = {"fecha": ahora, "rama": os.environ.get("GITHUB_REF_NAME", "local"),
                             "id": os.environ.get("GITHUB_RUN_ID", ""), "etapas": etapas, "fallos": fallos}
    previo["version"] = __version__
    previo["etapas"] = {
        k: {"ok": bool(v.get("ok")), "omitida": str(v.get("detalle", "")).startswith("omitida"),
            "ultimo_intento": v.get("ultimo_intento"), "ultima_actualizacion": v.get("ultima_actualizacion")}
        for k, v in sorted(estado.items())}
    hay = lambda *ks: all(os.environ.get(k) for k in ks)  # noqa: E731
    previo["integraciones"] = {
        "firebase_service_account": hay("FIREBASE_SERVICE_ACCOUNT"),
        "gmail": hay("GMAIL_USER", "GMAIL_APP_PASSWORD"),
        "earthdata": hay("EARTHDATA_USERNAME", "EARTHDATA_PASSWORD"),
        "whatsapp": hay("WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "WHATSAPP_PLANTILLA"),
        "envio_avisos": os.environ.get("VV_ENVIAR_AVISOS") == "1",
    }
    vig = config.REPORTES / "vigilancia.json"
    if vig.exists():
        v = json.loads(vig.read_text())
        # Solo el título de cada problema (sin trazas de error)
        previo["vigilancia"] = {"fecha": v.get("fecha"), "problemas": [p.split(":")[0][:160] for p in v.get("problemas", [])]}
    mc = config.RAIZ_PIPELINE / "modelo_config.json"
    if mc.exists():
        previo["modelo"] = json.loads(mc.read_text())
    previo["generado_en"] = ahora
    ruta.write_text(json.dumps(previo, ensure_ascii=False, indent=1))


# Corrida diaria ligera (plan 2.1): sin INEGI ni OSM (fijos), sin reentrenar ni backtesting
DIARIO = ("dge", "dge_cortes", "power", "imerg", "app", "predecir", "historico", "validacion_colonias",
          "publicacion", "boletin", "avisos")


def main(etapas: list[str]) -> int:
    from . import operacion
    from .fuentes import app_firestore, dge, dge_cortes, imerg, inegi, modis, osm, power

    operacion.aplicar()  # umbrales de campo configurados en Administración (copia de la última corrida)

    descargas = {"inegi": inegi.ejecutar, "osm": osm.ejecutar, "dge": dge.ejecutar,
                 "dge_cortes": dge_cortes.ejecutar, "power": power.ejecutar, "imerg": imerg.ejecutar,
                 "app": app_firestore.ejecutar}
    # Fuentes experimentales: no entraron al modelo; solo corren si se piden explícitamente (plan 2.3)
    experimentales = {"modis": modis.ejecutar, "osm_hospedaje": lambda: osm.ejecutar(hospedajes=True),
                      "serotipos": lambda: dge_cortes.ejecutar(serotipos=True)}
    explicitas = set(etapas)
    if "todo" in etapas or "modelo" in etapas:
        os.environ.setdefault("VV_REENTRENAR", "1")   # semanal: el pronóstico vigente usa un modelo recién entrenado
    if "diario" in etapas:
        etapas = [e for e in etapas if e != "diario"] + list(DIARIO)
    if "descargar" in etapas or "todo" in etapas:
        etapas = [e for e in etapas if e not in ("descargar", "todo")] + list(descargas) + (
            ["modelo", "predecir", "historico", "validacion_colonias", "publicacion", "boletin", "avisos"]
            if "todo" in etapas else [])
    from . import progreso
    progreso.instalar()
    progreso.PROGRESO.iniciar(etapas, sorted(explicitas))
    total = len(etapas)
    fallos = []
    for i, e in enumerate(etapas, start=1):
        def _correr(nombre, fn, _i=i):  # noqa: E306 — numera la etapa para el progreso en vivo
            return _correr_base(nombre, fn, _i, total)
        if e in descargas:
            ok = _correr(e, descargas[e])
        elif e in experimentales:
            ok = _correr(e, experimentales[e])
        elif e == "modelo":
            from . import modelo
            ok = _correr(e, modelo.entrenar_y_evaluar)
        elif e == "predecir":
            from . import exportar
            ok = _correr(e, exportar.ejecutar)
        elif e == "historico":
            from . import historico
            ok = _correr(e, historico.ejecutar)
        elif e == "boletin":
            from . import boletin
            ok = _correr(e, lambda: boletin.ejecutar(forzar="boletin" in explicitas))
        elif e in ("avisos", "publicacion"):
            import importlib
            mod = importlib.import_module(f".{e}", __package__)
            ok = _correr(e, mod.ejecutar)
        elif e == "vigilancia":
            from . import avisos
            ok = _correr(e, avisos.vigilancia)
        elif e == "validacion_colonias":
            from . import validacion_colonias
            ok = _correr(e, validacion_colonias.ejecutar)
        elif e == "experimentos":
            from . import experimentos
            ok = _correr(e, experimentos.ejecutar)
        elif e == "diagnostico":
            from . import diagnostico
            ok = _correr(e, diagnostico.ejecutar)
        elif e == "retrospectivo":
            from . import historico
            ok = _correr(e, lambda: historico.generar_retrospectivo(forzar=True))
        else:
            log.error("Etapa desconocida: %s", e)
            ok = False
        if not ok:
            fallos.append(e)
    log.info("Resumen: %d etapas, fallaron %s", len(etapas), fallos or "ninguna")
    # Para la vigilancia del sistema (el workflow abre un issue y avisa por correo si hay fallos)
    (config.REPORTES / "fallos.json").write_text(json.dumps({
        "fecha": dt.datetime.now(ZoneInfo(config.ZONA_HORARIA)).isoformat(timespec="seconds"),
        "etapas": etapas, "fallos": fallos,
        "detalle": {f: json.loads(ESTADO.read_text()).get(f, {}).get("detalle", "") for f in fallos}
        if ESTADO.exists() else {},
    }, ensure_ascii=False, indent=2))
    try:
        _publicar_sistema(etapas, fallos)
    except Exception as e:  # noqa: BLE001
        log.warning("No se pudo publicar sistema.json: %s", e)
    progreso.PROGRESO.terminar(fallos)
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or ["todo"]))
