"""Selección pre-registrada de la configuración del modelo (sin mirar el año de prueba).

Regla (fijada antes de ver resultados de 2025):
  1. Cada variante se evalúa con origen móvil en 2022, 2023 y 2024: para el año Y se entrena con
     los años anteriores a Y-1, se calibra con Y-1 y se califica Y.
  2. Las variables de casos de prueba son SIEMPRE las que existían en su momento (cortes de la DGE con
     corrección por retraso). Así la variante "base final" se califica con datos realistas, no con la
     base definitiva que se conoce meses después.
  3. Puntuación = promedio de (AUC + MCC con alerta IRV >= 50) / 2 en los 4 horizontes y los 3 años.
  4. Gana la mayor puntuación; si otra variante más simple está a menos de 0.005, se elige la simple.
  5. 2025 (prueba) y 2026 (en vivo) se reportan para todas las variantes solo después de elegir.

Salida: pipeline/modelo_config.json (variante elegida) y reports/experimentos.json / EXPERIMENTOS.md
"""
from __future__ import annotations

import json
import logging

import numpy as np
import pandas as pd

from . import config, panel
from .modelo import entrenar, evaluar
from .panel import construir, etiquetar

log = logging.getLogger("vigivector.experimentos")

# (nombre, opciones, datos de casos para entrenar). Ordenadas de más simple a más compleja.
VARIANTES = [
    ("A_base", [], "final"),
    ("B_tiempo_real", ["tiempo_real"], "tiempo_real"),
    ("C_serotipo", ["tiempo_real", "serotipo"], "tiempo_real"),
    ("D_entorno", ["tiempo_real", "serotipo", "entorno"], "tiempo_real"),
    ("E_entidad", ["tiempo_real", "serotipo", "entorno", "entidad"], "tiempo_real"),
    ("F_anclas_estado", ["tiempo_real", "serotipo", "entorno", "anclas_entidad"], "tiempo_real"),
]
ANIOS_SELECCION = (2022, 2023, 2024)
TOLERANCIA = 0.005


def _puntaje(res: dict) -> float:
    vals = []
    for h in res["horizontes"].values():
        if h["auc"] is not None and h["mcc"] is not None:
            vals.append((h["auc"] + h["mcc"]) / 2)
    return float(np.mean(vals)) if vals else float("nan")


def _resumen(res: dict) -> dict:
    claves = ("sensibilidad", "precision", "especificidad", "auc", "f1", "mcc", "brier_skill",
              "canal_sensibilidad", "canal_precision", "canal_mcc", "ic95")
    return {k: {c: v.get(c) for c in claves if c in v} for k, v in res["horizontes"].items()} | {
        "brotes": res.get("brotes")}


def ejecutar() -> dict:
    base = {"final": construir(modo_casos="final", extra=True), "tiempo_real": construir(modo_casos="tiempo_real", extra=True)}
    rt_ok = base["tiempo_real"]["casos_en_tiempo_real"].sum() > 0
    variantes = VARIANTES if rt_ok else [v for v in VARIANTES if v[2] == "final"]
    resultados = {}
    for nombre, opciones, modo in variantes:
        panel.configurar(opciones, modo)
        por_anio = {}
        for anio in ANIOS_SELECCION:
            ent = etiquetar(base[modo], hasta_anio=anio - 1)
            prueba = etiquetar(base["tiempo_real"], hasta_anio=anio - 1)
            modelos = entrenar(ent, anio - 1)
            por_anio[anio] = evaluar(prueba, modelos, anio, ic=False)
        puntaje = float(np.nanmean([_puntaje(r) for r in por_anio.values()]))
        resultados[nombre] = {"opciones": opciones, "modo_casos": modo, "puntaje_seleccion": round(puntaje, 4),
                              "seleccion": {str(a): _resumen(r) for a, r in por_anio.items()}}
        log.info("Variante %s: puntaje de selección %.4f", nombre, puntaje)

    # Elección (regla 4)
    orden = [v[0] for v in variantes]
    mejor = max(orden, key=lambda n: resultados[n]["puntaje_seleccion"])
    for n in orden:   # la más simple dentro de la tolerancia
        if resultados[mejor]["puntaje_seleccion"] - resultados[n]["puntaje_seleccion"] < TOLERANCIA:
            elegido = n
            break
    log.info("Variante elegida: %s", elegido)

    # Reporte en 2025 (prueba) y 2026 (en vivo), con intervalos de confianza
    hoy = pd.Timestamp.today()
    for nombre, opciones, modo in variantes:
        panel.configurar(opciones, modo)
        ent = etiquetar(base[modo], hasta_anio=config.ANIO_CALIBRACION)
        prueba = etiquetar(base["tiempo_real"], hasta_anio=config.ANIO_CALIBRACION)
        modelos = entrenar(ent, config.ANIO_CALIBRACION)
        resultados[nombre]["prueba_2025"] = _resumen(evaluar(prueba, modelos, config.ANIO_PRUEBA))
        vivo = prueba[prueba["semana"] <= hoy - pd.Timedelta(weeks=7)]
        try:
            resultados[nombre]["en_vivo"] = _resumen(evaluar(vivo, modelos, hoy.year))
        except Exception as e:  # noqa: BLE001
            log.warning("En vivo no disponible para %s: %s", nombre, e)
        if modo == "final":
            # Como se reportaba antes: calificado con la base definitiva (optimista)
            resultados[nombre]["prueba_2025_con_base_final"] = _resumen(
                evaluar(ent, modelos, config.ANIO_PRUEBA, ic=False))

    elegido_cfg = resultados[elegido]
    salida = {
        "generado_en": hoy.isoformat(timespec="seconds"),
        "regla": __doc__.split("Regla")[1].split("Salida")[0].strip(),
        "anios_seleccion": list(ANIOS_SELECCION),
        "elegido": elegido,
        "variantes": resultados,
    }
    (config.REPORTES / "experimentos.json").write_text(json.dumps(salida, indent=2, ensure_ascii=False, default=str))
    (config.REPORTES / "EXPERIMENTOS.md").write_text(_md(salida))
    panel.CONFIG_MODELO.write_text(json.dumps({
        "variante": elegido, "opciones": elegido_cfg["opciones"], "modo_casos": elegido_cfg["modo_casos"],
        "seleccionado_en": hoy.date().isoformat(), "puntaje_seleccion": elegido_cfg["puntaje_seleccion"],
    }, indent=2, ensure_ascii=False) + "\n")
    panel.configurar()
    return salida


def _pct(x):
    return "—" if x is None else f"{100 * x:.1f} %"


def _md(s: dict) -> str:
    lineas = ["# Experimentos de configuración del modelo", "", f"Generado: {s['generado_en']}", "",
              "## Regla de selección (pre-registrada)", "", s["regla"], "",
              f"**Variante elegida: {s['elegido']}**", "",
              "| Variante | Puntaje 2022–2024 | 2025 AUC | 2025 detecta | 2025 acierta | 2025 MCC | 2025 Brier skill |",
              "|---|---|---|---|---|---|---|"]
    for n, r in s["variantes"].items():
        h = r.get("prueba_2025", {}).get("0", {})
        lineas.append(f"| {n} | {r['puntaje_seleccion']} | {h.get('auc')} | {_pct(h.get('sensibilidad'))} | "
                      f"{_pct(h.get('precision'))} | {h.get('mcc')} | {h.get('brier_skill')} |")
    lineas += ["", "Las métricas de 2025 son del horizonte «hoy (próximo mes)» con datos de casos tal como existían "
               "cada semana. El detalle por horizonte, los intervalos de confianza (bootstrap por municipio) y la "
               "comparación con el canal endémico están en experimentos.json."]
    return "\n".join(lineas) + "\n"
