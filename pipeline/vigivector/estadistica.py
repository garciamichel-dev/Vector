"""Métricas para evaluación y publicación.

- Métricas de clasificación (sensibilidad, precisión, especificidad, VPN, F1, MCC) y AUC.
- Puntuación de Brier y su "skill" frente a la climatología (proporción de brotes del periodo de
  entrenamiento) y curva de confiabilidad (probabilidad pronosticada vs frecuencia observada).
- Intervalos de confianza del 95 % por bootstrap por conglomerados: se remuestrean municipios completos
  (sus semanas están correlacionadas), 1000 réplicas, percentiles 2.5 y 97.5.
- Canal endémico por cuartiles (método usado por la vigilancia epidemiológica en México): para cada
  municipio y semana del año, cuartiles de los casos de los 5 años previos (semanas ±1).
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, roc_auc_score

B_BOOTSTRAP = 1000


def binarias(y: np.ndarray, alerta: np.ndarray) -> dict:
    y = np.asarray(y).astype(int)
    a = np.asarray(alerta).astype(bool)
    tp = int((a & (y == 1)).sum())
    fp = int((a & (y == 0)).sum())
    fn = int((~a & (y == 1)).sum())
    tn = int((~a & (y == 0)).sum())
    sens = tp / (tp + fn) if tp + fn else np.nan
    prec = tp / (tp + fp) if tp + fp else np.nan
    spec = tn / (tn + fp) if tn + fp else np.nan
    vpn = tn / (tn + fn) if tn + fn else np.nan
    f1 = 2 * prec * sens / (prec + sens) if prec == prec and sens == sens and prec + sens > 0 else np.nan
    den = np.sqrt(float(tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
    mcc = (tp * tn - fp * fn) / den if den > 0 else np.nan
    return {"vp": tp, "fp": fp, "fn": fn, "vn": tn, "sensibilidad": sens, "precision": prec,
            "especificidad": spec, "vpn": vpn, "f1": f1, "mcc": mcc}


def auc(y: np.ndarray, score: np.ndarray) -> float:
    y = np.asarray(y)
    return float(roc_auc_score(y, score)) if 0 < y.sum() < len(y) else np.nan


def pr_auc(y: np.ndarray, score: np.ndarray) -> float:
    """Área bajo la curva precisión-sensibilidad (precisión promedio). Con eventos raros es más
    informativa que el AUC: su referencia es la prevalencia, no 0.5."""
    y = np.asarray(y)
    return float(average_precision_score(y, score)) if 0 < y.sum() < len(y) else np.nan


def brier(y: np.ndarray, p: np.ndarray, referencia: float | None = None) -> dict:
    y = np.asarray(y, dtype=float)
    p = np.asarray(p, dtype=float)
    bs = float(np.mean((p - y) ** 2))
    ref = float(np.mean(y)) if referencia is None else referencia
    bs_ref = float(np.mean((ref - y) ** 2))
    return {"brier": bs, "brier_referencia": bs_ref, "brier_skill": 1 - bs / bs_ref if bs_ref > 0 else np.nan}


def confiabilidad(y: np.ndarray, p: np.ndarray, bins: int = 10) -> list[dict]:
    """Agrupa por deciles de probabilidad pronosticada."""
    y = np.asarray(y, dtype=float)
    p = np.asarray(p, dtype=float)
    cortes = np.unique(np.quantile(p, np.linspace(0, 1, bins + 1)))
    idx = np.clip(np.searchsorted(cortes, p, side="right") - 1, 0, len(cortes) - 2)
    out = []
    for b in range(len(cortes) - 1):
        sel = idx == b
        if sel.sum():
            out.append({"p_media": round(float(p[sel].mean()), 4), "observado": round(float(y[sel].mean()), 4),
                        "n": int(sel.sum())})
    return out


def bootstrap(municipios: np.ndarray, arrays: dict[str, np.ndarray], fn, b: int = B_BOOTSTRAP,
              semilla: int = 20251) -> dict:
    """IC 95 % remuestreando municipios completos (conglomerados).

    municipios: id de municipio por fila; arrays: columnas (y, irv, p...) con la misma longitud;
    fn(dict de arrays) -> dict de métricas."""
    rng = np.random.default_rng(semilla)
    municipios = np.asarray(municipios)
    ids, inversa = np.unique(municipios, return_inverse=True)
    filas = [np.flatnonzero(inversa == i) for i in range(len(ids))]
    reps = []
    for _ in range(b):
        idx = np.concatenate([filas[i] for i in rng.integers(0, len(ids), len(ids))])
        reps.append(fn({k: v[idx] for k, v in arrays.items()}))
    out = {}
    for k in reps[0]:
        v = np.array([r[k] for r in reps], dtype=float)
        v = v[np.isfinite(v)]
        if len(v) > b * 0.5:
            out[k] = [round(float(np.percentile(v, 2.5)), 3), round(float(np.percentile(v, 97.5)), 3)]
    return out


def canal_endemico(casos: pd.DataFrame, anios_previos: int = 5, minimo_anios: int = 3) -> pd.DataFrame:
    """Cuartiles por municipio, año y semana epidemiológica (1-52) con los años previos.

    casos: municipio_id, semana (domingo), casos (base final). Devuelve municipio_id, anio, sem,
    q1, q2, q3 (casos por semana)."""
    c = casos.dropna(subset=["casos"]).copy()
    c["anio"] = c["semana"].dt.year
    c["sem"] = ((c["semana"].dt.dayofyear - 1) // 7 + 1).clip(upper=52)
    salida = []
    for anio in range(c["anio"].min() + minimo_anios, c["anio"].max() + 2):
        hist = c[(c["anio"] < anio) & (c["anio"] >= anio - anios_previos)]
        if hist["anio"].nunique() < minimo_anios:
            continue
        # Suaviza con las semanas vecinas (±1)
        ext = pd.concat([hist.assign(sem=((hist["sem"] - 1 + k) % 52) + 1) for k in (-1, 0, 1)])
        q = ext.groupby(["municipio_id", "sem"])["casos"].quantile([0.25, 0.5, 0.75]).unstack()
        q.columns = ["q1", "q2", "q3"]
        q = q.reset_index()
        q["anio"] = anio
        salida.append(q)
    if not salida:
        return pd.DataFrame(columns=["municipio_id", "anio", "sem", "q1", "q2", "q3"])
    return pd.concat(salida, ignore_index=True)


def redondear(d: dict, n: int = 3) -> dict:
    return {k: (round(float(v), n) if isinstance(v, (float, np.floating)) and np.isfinite(v)
                else (None if isinstance(v, (float, np.floating)) else v)) for k, v in d.items()}
