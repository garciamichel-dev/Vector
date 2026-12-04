"""Reglas de alerta pre-registradas de la 0.4 (E1–E3). Cada regla recibe las filas de calibración y de
evaluación de UN modelo, año y horizonte, y devuelve la alerta (0/1) de cada fila de evaluación.

La puntuación que se ordena o se compara con el umbral es la cruda en M0.2 (como la regla del IRV en
producción; la isotónica es monótona y solo agrega empates) y la probabilidad calibrada en M0.3.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from ..v030.evaluacion import elegir_umbral
from . import estrato

PRESUPUESTOS = (3, 5, 8)
PRECISION_MINIMA = 0.30


def _s(df: pd.DataFrame, modelo: str) -> np.ndarray:
    return (df["puntuacion"] if modelo.startswith("m02") else df["probabilidad"]).to_numpy(float)


def _sin(df: pd.DataFrame) -> np.ndarray:
    return df["sin_casos"].to_numpy(bool)


def umbral_referencia(cal: pd.DataFrame, ev: pd.DataFrame, modelo: str) -> np.ndarray:
    """Regla 0.2 (sensibilidad 80 % en calibración) en M0.2; escenario A congelado en M0.3."""
    esc = "v020" if modelo.startswith("m02") else "A"
    u = elegir_umbral(np.where(_sin(cal), -1, _s(cal, modelo)), cal["y"].to_numpy(int), esc)
    return ((_s(ev, modelo) >= u) & ~_sin(ev)).astype(int)


def umbral_v020(cal: pd.DataFrame, ev: pd.DataFrame, modelo: str) -> np.ndarray:
    u = elegir_umbral(np.where(_sin(cal), -1, _s(cal, modelo)), cal["y"].to_numpy(int), "v020")
    return ((_s(ev, modelo) >= u) & ~_sin(ev)).astype(int)


def presupuesto(ev: pd.DataFrame, modelo: str, k: float, por_estrato: bool = False) -> np.ndarray:
    """Cada semana, los ⌈k·N/100⌉ municipios con mayor puntuación (sin los que no tienen casos recientes)."""
    s = np.where(_sin(ev), -np.inf, _s(ev, modelo))
    d = pd.DataFrame({"semana": ev["semana"].to_numpy(), "s": s, "i": np.arange(len(ev))})
    if por_estrato:
        d["g"] = ev["poblacion"].map(estrato).to_numpy()
    else:
        d["g"] = "todos"
    alerta = np.zeros(len(ev), int)
    for _, g in d.groupby(["semana", "g"]):
        cupo = math.ceil(k * len(g) / 100)
        top = g[np.isfinite(g["s"])].nlargest(cupo, "s")
        alerta[top["i"].to_numpy()] = 1
    return alerta


def precision_minima(cal: pd.DataFrame, ev: pd.DataFrame, modelo: str, p_min: float = PRECISION_MINIMA) -> np.ndarray:
    s_cal = np.where(_sin(cal), -1, _s(cal, modelo))
    y = cal["y"].to_numpy(int)
    cand = np.unique(s_cal[s_cal > -1])
    elegido, mejor = None, (-1.0, None)
    for u in cand:           # de menor a mayor: el primero que cumple es el más bajo
        a = s_cal >= u
        n = int(a.sum())
        if n == 0:
            continue
        prec = float(y[a].mean())
        if prec >= p_min and elegido is None:
            elegido = u
        if n >= 10 and prec > mejor[0]:
            mejor = (prec, u)
    u = elegido if elegido is not None else (mejor[1] if mejor[1] is not None else np.inf)
    return ((_s(ev, modelo) >= u) & ~_sin(ev)).astype(int)


def umbral_alto(cal: pd.DataFrame, modelo: str) -> float:
    """Mediana de la puntuación de los brotes de calibración (ancla del rojo, IRV 70)."""
    s = np.where(_sin(cal), -1, _s(cal, modelo))
    pos = s[cal["y"].to_numpy(int) == 1]
    return float(np.median(pos)) if len(pos) else np.inf


def confirmacion(ev: pd.DataFrame, base: np.ndarray, alto: float | None = None, modelo: str = "m02") -> np.ndarray:
    """Alerta en t solo si la regla base alertó en t y en t−1 (mismo municipio). Si `alto` se da, también
    alerta con una sola semana cuando la puntuación es ≥ alto. Sin semana previa evaluada: no confirma."""
    d = pd.DataFrame({"m": ev["municipio_id"].to_numpy(), "w": pd.to_datetime(ev["semana"].to_numpy()),
                      "a": np.asarray(base, int), "i": np.arange(len(ev))}).sort_values(["m", "w"])
    previo = d.groupby("m")["a"].shift(1).fillna(0).to_numpy(int)
    contiguo = (d["w"] - d.groupby("m")["w"].shift(1)).dt.days.eq(7).to_numpy()
    conf = (d["a"].to_numpy(int) == 1) & (previo == 1) & contiguo
    out = np.zeros(len(ev), int)
    out[d["i"].to_numpy()] = conf.astype(int)
    if alto is not None:
        out |= ((_s(ev, modelo) >= alto) & ~_sin(ev)).astype(int)
    return out


def estrato_v020(cal: pd.DataFrame, ev: pd.DataFrame, modelo: str) -> np.ndarray:
    out = np.zeros(len(ev), int)
    ec, ee = cal["poblacion"].map(estrato).to_numpy(), ev["poblacion"].map(estrato).to_numpy()
    for g in np.unique(ee):
        c, sel = cal[ec == g], ee == g
        if c["y"].sum() < 5:     # pocos brotes en el estrato: umbral general
            out[sel] = umbral_v020(cal, ev[sel], modelo)
        else:
            out[sel] = umbral_v020(c, ev[sel], modelo)
    return out


def todas(cal: pd.DataFrame, ev: pd.DataFrame, modelo: str) -> dict[str, np.ndarray]:
    """Todas las reglas pre-registradas para un modelo, año y horizonte."""
    r = {"referencia": umbral_referencia(cal, ev, modelo)}
    if not modelo.startswith("m02"):
        r["v020"] = umbral_v020(cal, ev, modelo)
    for k in PRESUPUESTOS:
        r[f"presupuesto_{k}"] = presupuesto(ev, modelo, k)
    r["precision_30"] = precision_minima(cal, ev, modelo)
    alto = umbral_alto(cal, modelo)
    for nombre in ("referencia", "presupuesto_5"):
        r[f"confirmacion({nombre})"] = confirmacion(ev, r[nombre])
        r[f"confirmacion_o_alto({nombre})"] = confirmacion(ev, r[nombre], alto, modelo)
    r["estrato_v020"] = estrato_v020(cal, ev, modelo)
    r["estrato_presupuesto_5"] = presupuesto(ev, modelo, 5, por_estrato=True)
    return r
