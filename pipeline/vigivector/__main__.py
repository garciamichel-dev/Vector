"""Uso: python -m vigivector <etapa> [<etapa> ...]

Etapas: inegi, osm, dge, dge_cortes, power, imerg, modis, descargar (todas las anteriores),
        modelo (entrena + backtesting), predecir (pronóstico vigente + JSON de la app),
        historico (Predicción vs Real), retrospectivo (regenera los pronósticos simulados),
        experimentos (selección pre-registrada de variables), diagnostico, todo
"""
from __future__ import annotations

import datetime as dt
import json
import logging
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


def _correr(nombre: str, fn) -> bool:
    t0 = time.time()
    log.info("==== %s ====", nombre)
    try:
        fn()
        _registrar(nombre, True)
        log.info("==== %s OK (%.0f s) ====", nombre, time.time() - t0)
        return True
    except config.EtapaOmitida as e:
        log.warning("==== %s OMITIDA: %s ====", nombre, e)
        _registrar(nombre, False, f"omitida: {e}")
        return True
    except Exception as e:
        log.error("==== %s FALLÓ: %s ====\n%s", nombre, e, traceback.format_exc())
        _registrar(nombre, False, f"{type(e).__name__}: {e}")
        return False


def main(etapas: list[str]) -> int:
    from .fuentes import app_firestore, dge, dge_cortes, imerg, inegi, modis, osm, power

    descargas = {"inegi": inegi.ejecutar, "osm": osm.ejecutar, "dge": dge.ejecutar,
                 "dge_cortes": dge_cortes.ejecutar, "power": power.ejecutar, "imerg": imerg.ejecutar,
                 "modis": modis.ejecutar, "app": app_firestore.ejecutar}
    explicitas = set(etapas)
    if "descargar" in etapas or "todo" in etapas:
        etapas = [e for e in etapas if e not in ("descargar", "todo")] + list(descargas) + (
            ["modelo", "predecir", "historico", "validacion_colonias", "publicacion", "boletin", "avisos"]
            if "todo" in etapas else [])
    fallos = []
    for e in etapas:
        if e in descargas:
            ok = _correr(e, descargas[e])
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
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or ["todo"]))
