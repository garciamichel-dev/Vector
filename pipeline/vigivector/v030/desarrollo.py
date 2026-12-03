"""Fases de desarrollo 0.3 (solo pliegues 2022–2024; 2025 no se toca). Ver reports/v030/PREREGISTRO.md.

Cada fase parte de lo elegido en la anterior y deja su tabla en reports/v030/resumen_<fase>.csv.
La selección final queda en reports/v030/seleccion.json (configuración congelada para la prueba 2025).
"""
from __future__ import annotations

import dataclasses
import json
import logging

import numpy as np

from .experimentos import SALIDA, Configuracion, correr, tabla

log = logging.getLogger("vigivector.v030.desarrollo")

MEJORA_MINIMA = 0.005
CAIDA_MAXIMA_PLIEGUE = 0.02
NUEVOS = ["epi_ventanas", "epi_historico", "vecinos_estado", "clima_v3", "entorno", "serotipo", "epi_t0"]


def _pr(r: dict, clave: str = "pr_auc") -> float:
    return float(r["resumen"]["general"][clave])


def _por_pliegue(r: dict, clave: str = "pr_auc") -> dict[str, float]:
    return {Y: float(np.nanmean([v[clave] for h, v in por_h.items() if h != "anticipacion" and v[clave] is not None]))
            for Y, por_h in r["resultados"].items()}


def _acepta(nuevo: dict, actual: dict) -> bool:
    """Regla pre-registrada: +0.005 de PR-AUC promedio y ningún pliegue cae más de 0.02."""
    if _pr(nuevo) - _pr(actual) < MEJORA_MINIMA:
        return False
    a, b = _por_pliegue(actual), _por_pliegue(nuevo)
    return all(b[Y] - a[Y] >= -CAIDA_MAXIMA_PLIEGUE for Y in a)


def fase_baseline() -> dict:
    regs = [correr(Configuracion(id="baseline_v020", descripcion="Modelo 0.2 re-entrenado con las particiones 0.3", escenario="v020"))]
    tabla(regs, "baseline")
    return regs[0]


def fase_definiciones() -> dict:
    regs = []
    for d in ("A", "B", "C", "D"):
        regs.append(correr(Configuracion(id=f"v030_target_{d}", definicion=d, escenario="A",
                                         descripcion=f"Definición de brote {d} con variables y XGBoost de 0.2")))
    tabla(regs, "definiciones")
    ref = regs[0]
    eleccion = "A"
    for r in regs[1:]:
        # ¿Entrenar con otra definición mejora la detección de brotes A? (PR-AUC contra A)
        vs = float(np.nanmean([r["resumen"][h]["vs_A_pr_auc"] for h in ("0", "1", "2", "3")]))
        r["pr_auc_contra_A"] = vs
        if vs - _pr(ref) >= 0.01:
            eleccion = r["configuracion"]["definicion"]
    return {"eleccion": eleccion, "registros": {r["id"]: r["resumen"]["general"] | {"pr_auc_contra_A": r.get("pr_auc_contra_A")}
                                                 for r in regs}}


def fase_variables(definicion: str) -> dict:
    actual = correr(Configuracion(id="v030_vars_base", definicion=definicion, escenario="A"))
    grupos = list(actual["configuracion"]["grupos"])
    regs, pasos = [actual], []
    pendientes = list(NUEVOS)
    while pendientes:
        candidatos = []
        for gnew in pendientes:
            r = correr(Configuracion(id=f"v030_vars_{'+'.join(g for g in grupos if g not in ('casos', 'clima', 'estructura'))}+{gnew}".replace("vars_+", "vars_"),
                                     definicion=definicion, grupos=grupos + [gnew], escenario="A"))
            regs.append(r)
            candidatos.append((_pr(r) - _pr(actual), gnew, r))
        candidatos.sort(key=lambda x: -x[0])
        delta, gnew, r = candidatos[0]
        if _acepta(r, actual):
            pasos.append({"agrega": gnew, "delta_pr_auc": round(delta, 4)})
            grupos.append(gnew)
            pendientes.remove(gnew)
            actual = r
        else:
            break
    # Quitar grupos de 0.2 que no aportan (se prefiere lo más simple si la caída es < 0.002)
    for gq in ("estructura", "clima"):
        prueba = [g for g in grupos if g != gq]
        r = correr(Configuracion(id=f"v030_vars_sin_{gq}", definicion=definicion, grupos=prueba, escenario="A"))
        regs.append(r)
        if _pr(r) >= _pr(actual) - 0.002:
            pasos.append({"quita": gq, "delta_pr_auc": round(_pr(r) - _pr(actual), 4)})
            grupos, actual = prueba, r
    tabla(regs, "variables")
    return {"grupos": grupos, "pasos": pasos, "pr_auc": _pr(actual), "id": actual["id"]}


def fase_nowcasting(definicion: str, grupos: list[str]) -> dict:
    regs = {}
    for modo in ("tiempo_real", "tiempo_real_v3", "asof", "final"):
        regs[modo] = correr(Configuracion(id=f"v030_nowcast_{modo}", definicion=definicion, grupos=grupos,
                                          casos_modo=modo, escenario="A"))
    tabla(list(regs.values()), "nowcasting")
    actual, eleccion = regs["tiempo_real"], "tiempo_real"
    # "final" es la referencia optimista (datos que no existían al decidir): no es elegible
    for modo in ("tiempo_real_v3", "asof"):
        if _acepta(regs[modo], actual):
            actual, eleccion = regs[modo], modo
    return {"eleccion": eleccion, "pr_auc": {m: _pr(r) for m, r in regs.items()}}


GRID_XGB = [
    {"max_depth": 3, "n_estimators": 300, "learning_rate": 0.04, "min_child_weight": 10},
    {"max_depth": 3, "n_estimators": 600, "learning_rate": 0.02, "min_child_weight": 20},
    {"max_depth": 4, "n_estimators": 400, "learning_rate": 0.04, "min_child_weight": 5, "tope_peso": 5.0},
    {"max_depth": 5, "n_estimators": 300, "learning_rate": 0.05, "min_child_weight": 10},
    {"max_depth": 2, "n_estimators": 800, "learning_rate": 0.03, "min_child_weight": 20},
    {"max_depth": 4, "n_estimators": 400, "learning_rate": 0.04, "min_child_weight": 5, "tope_peso": 1.0},
]


def fase_modelos(definicion: str, grupos: list[str], modo: str) -> dict:
    base = dict(definicion=definicion, grupos=grupos, casos_modo=modo, escenario="A")
    regs = {"xgb_v020": correr(Configuracion(id="v030_model_xgb_v020", modelo="xgb_v020", **base))}
    for i, g in enumerate(GRID_XGB):
        regs[f"xgb_v3_{i}"] = correr(Configuracion(id=f"v030_model_xgb_v3_{i}", modelo="xgb_v3", params=g, **base))
    for nombre, params in (("rf", {}), ("logit", {}), ("gam", {}), ("nb", {}), ("hurdle", {})):
        try:
            regs[nombre] = correr(Configuracion(id=f"v030_model_{nombre}", modelo=nombre, params=params, **base))
        except Exception as e:   # noqa: BLE001
            log.warning("Modelo %s falló: %s", nombre, e)
    orden = sorted(regs, key=lambda k: -_pr(regs[k]))
    # Ensambles de los 2 y 3 mejores de familias distintas
    familias, top = set(), []
    for k in orden:
        fam = k.split("_")[0]
        if fam not in familias:
            familias.add(fam)
            top.append(k)
    miembros = {k: {"modelo": regs[k]["configuracion"]["modelo"], "params": regs[k]["configuracion"]["params"]} for k in top[:3]}
    for n in (2, 3):
        ids = top[:n]
        regs[f"ensamble_{n}"] = correr(Configuracion(id=f"v030_ensemble_{n}", ensamble=[miembros[k] for k in ids],
                                                     descripcion="Promedio de: " + ", ".join(ids), **base))
    tabla(list(regs.values()), "modelos")
    # Elección: el mejor individual; un ensamble solo si supera al mejor individual según la regla
    mejor = max((k for k in regs if not k.startswith("ensamble")), key=lambda k: _pr(regs[k]))
    eleccion = mejor
    if not _acepta(regs[mejor], regs["xgb_v020"]) and mejor != "xgb_v020":
        eleccion = "xgb_v020"
    for n in (2, 3):
        if _acepta(regs[f"ensamble_{n}"], regs[eleccion]):
            eleccion = f"ensamble_{n}"
    return {"eleccion": eleccion, "configuracion": regs[eleccion]["configuracion"],
            "pr_auc": {k: round(_pr(r), 4) for k, r in regs.items()},
            "brier": {k: round(_pr(r, "brier"), 4) for k, r in regs.items()}}


def fase_calibracion(cfg_dict: dict) -> dict:
    regs = {}
    for metodo in ("ninguna", "isotonica", "platt"):
        c = Configuracion(**{**cfg_dict, "id": f"v030_calibration_{metodo}", "calibracion": metodo})
        regs[metodo] = correr(c)
    tabla(list(regs.values()), "calibracion")
    briers = {m: _pr(r, "brier") for m, r in regs.items()}
    # Más simple ante empate (< 0.0005)
    eleccion = min(briers, key=lambda m: (round(briers[m], 4), ("ninguna", "platt", "isotonica").index(m)))
    return {"eleccion": eleccion, "brier": briers, "ece": {m: _pr(r, "ece") for m, r in regs.items()},
            "brier_skill": {m: _pr(r, "brier_skill") for m, r in regs.items()}}


def fase_umbrales(cfg_dict: dict) -> dict:
    regs = {}
    for esc in ("A", "B", "C", "D", "v020"):
        c = Configuracion(**{**cfg_dict, "id": f"v030_threshold_{esc}", "escenario": esc})
        regs[esc] = correr(c)
    tabla(list(regs.values()), "umbrales")
    return {"escenarios": {e: r["resumen"]["general"] for e, r in regs.items()},
            "por_horizonte_14": {e: r["resumen"]["2"] for e, r in regs.items()}}


def ejecutar() -> dict:
    sel = {"baseline": fase_baseline()["resumen"]}
    d = fase_definiciones()
    sel["definiciones"] = d
    v = fase_variables(d["eleccion"])
    sel["variables"] = v
    n = fase_nowcasting(d["eleccion"], v["grupos"])
    sel["nowcasting"] = n
    m = fase_modelos(d["eleccion"], v["grupos"], n["eleccion"])
    sel["modelos"] = m
    cfg = dict(m["configuracion"])
    c = fase_calibracion(cfg)
    sel["calibracion"] = c
    cfg["calibracion"] = c["eleccion"]
    u = fase_umbrales(cfg)
    sel["umbrales"] = u
    cfg["escenario"] = "A"   # pre-registrado
    cfg["id"] = "v030_final"
    cfg["descripcion"] = "Configuración congelada en desarrollo (pliegues 2022–2024)"
    sel["congelada"] = cfg
    (SALIDA / "seleccion.json").write_text(json.dumps(sel, indent=1, ensure_ascii=False, default=str))
    return sel
