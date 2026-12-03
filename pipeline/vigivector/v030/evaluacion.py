"""Particiones temporales, calibración, umbrales y métricas de la versión 0.3.

Particiones (sin fuga): cada fila se asigna al año en que TERMINA y EMPIEZA su ventana de etiqueta.
  - entrenamiento: ventana completa en años <= Y-2
  - calibración/umbral: ventana completa dentro de Y-1
  - evaluación: ventana completa dentro de Y
Las filas cuya ventana cruza el cambio de año se descartan (embargo), así ningún brote de un conjunto
aparece en la etiqueta de otro. Pliegues de desarrollo: Y = 2022, 2023, 2024. Prueba final: Y = 2025.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score

from ..panel import VENTANAS

HORIZONTES = (0, 1, 2, 3)
DIAS = {0: 28, 1: 7, 2: 14, 3: 21}   # ventana: h0 = próximo mes (7–28 días); h1..h3 = ±7 días
PLIEGUES_DESARROLLO = (2022, 2023, 2024)
ANIO_PRUEBA = 2025


def anios_ventana(p: pd.DataFrame, h: int) -> tuple[pd.Series, pd.Series]:
    sem = VENTANAS[h]
    ini = (p["semana"] + pd.Timedelta(weeks=min(sem))).dt.year
    fin = (p["semana"] + pd.Timedelta(weeks=max(sem)) + pd.Timedelta(days=6)).dt.year
    return ini, fin


def particion(p: pd.DataFrame, h: int, anio_eval: int) -> dict[str, pd.Series]:
    ini, fin = anios_ventana(p, h)
    ok = p[f"y_h{h}"].notna()
    return {
        "entrenamiento": ok & (fin <= anio_eval - 2),
        "calibracion": ok & (ini == anio_eval - 1) & (fin == anio_eval - 1),
        "evaluacion": ok & (ini == anio_eval) & (fin == anio_eval),
    }


# ---------------------------------------------------------------- calibración

class Calibrador:
    """Mapea puntuaciones del modelo a probabilidades. metodo: ninguno | isotonica | platt."""

    def __init__(self, metodo: str):
        self.metodo = metodo
        self.f = None

    def ajustar(self, s: np.ndarray, y: np.ndarray) -> "Calibrador":
        s, y = np.asarray(s, float), np.asarray(y, float)
        if self.metodo == "isotonica" and 0 < y.sum() < len(y):
            self.f = IsotonicRegression(y_min=0, y_max=1, out_of_bounds="clip").fit(s, y)
        elif self.metodo == "platt" and 0 < y.sum() < len(y):
            z = np.log(np.clip(s, 1e-6, 1 - 1e-6) / (1 - np.clip(s, 1e-6, 1 - 1e-6)))
            self.f = LogisticRegression(C=1e6, max_iter=1000).fit(z[:, None], y)
        return self

    def __call__(self, s: np.ndarray) -> np.ndarray:
        s = np.asarray(s, float)
        if self.f is None:
            return s
        if self.metodo == "isotonica":
            return self.f.predict(s)
        z = np.log(np.clip(s, 1e-6, 1 - 1e-6) / (1 - np.clip(s, 1e-6, 1 - 1e-6)))
        return self.f.predict_proba(z[:, None])[:, 1]


# ---------------------------------------------------------------- umbrales

COSTO_FN_FP = 10   # escenario D: perder un brote cuesta 10 veces una visita/alerta innecesaria (supuesto)


def elegir_umbral(p: np.ndarray, y: np.ndarray, escenario: str) -> float:
    """Umbral sobre la probabilidad (calibrada), elegido SOLO con datos de calibración.

    A: máxima precisión con sensibilidad >= 0.70        B: máximo MCC
    C: el umbral más alto con sensibilidad >= 0.60      D: mínimo costo esperado (FN = 10 × FP)
    v020: sensibilidad 0.80 entre los brotes (regla de la 0.2: IRV >= 50)
    """
    p, y = np.asarray(p, float), np.asarray(y, int)
    if y.sum() == 0:
        return float(np.quantile(p, 0.95))
    if escenario == "v020":
        return float(np.quantile(p[y == 1], 0.20))
    cand = np.unique(np.concatenate([np.quantile(p, np.linspace(0.5, 0.999, 300)), p[y == 1]]))
    mejor, mejor_v = float(cand[0]), -np.inf
    for u in cand:
        a = p >= u
        tp = int((a & (y == 1)).sum())
        fp = int((a & (y == 0)).sum())
        fn = int((~a & (y == 1)).sum())
        tn = len(y) - tp - fp - fn
        sens = tp / max(1, tp + fn)
        prec = tp / max(1, tp + fp)
        if escenario == "A":
            v = prec if sens >= 0.70 else -np.inf
        elif escenario == "B":
            den = np.sqrt(float(tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
            v = (tp * tn - fp * fn) / den if den else -np.inf
        elif escenario == "C":
            v = u if sens >= 0.60 else -np.inf
        elif escenario == "D":
            v = -(COSTO_FN_FP * fn + fp)
        else:
            raise ValueError(escenario)
        if v > mejor_v:
            mejor, mejor_v = float(u), v
    return mejor


# ---------------------------------------------------------------- métricas

def ece(y: np.ndarray, p: np.ndarray, bins: int = 10) -> float:
    """Error de calibración esperado con contenedores de igual tamaño (adecuado para eventos raros)."""
    y, p = np.asarray(y, float), np.asarray(p, float)
    orden = np.argsort(p)
    partes = np.array_split(orden, bins)
    return float(sum(len(i) * abs(p[i].mean() - y[i].mean()) for i in partes if len(i)) / len(y))


def confusion(y: np.ndarray, a: np.ndarray) -> tuple[int, int, int, int]:
    y, a = np.asarray(y, int), np.asarray(a, bool)
    return int((a & (y == 1)).sum()), int((a & (y == 0)).sum()), int((~a & (y == 1)).sum()), int((~a & (y == 0)).sum())


def metricas(y: np.ndarray, p: np.ndarray, umbral: float, prevalencia_ref: float) -> dict:
    y = np.asarray(y, int)
    p = np.asarray(p, float)
    a = p >= umbral
    tp, fp, fn, tn = confusion(y, a)
    n = len(y)
    sens = tp / (tp + fn) if tp + fn else np.nan
    prec = tp / (tp + fp) if tp + fp else np.nan
    esp = tn / (tn + fp) if tn + fp else np.nan
    f1 = 2 * prec * sens / (prec + sens) if (tp > 0) else 0.0
    den = np.sqrt(float(tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
    mcc = (tp * tn - fp * fn) / den if den else 0.0
    hay = 0 < y.sum() < n
    bs = float(np.mean((p - y) ** 2))
    bs_ref = float(np.mean((prevalencia_ref - y) ** 2))
    return {
        "n": n, "positivos": int(y.sum()), "prevalencia": round(float(y.mean()), 4),
        "vp": tp, "fp": fp, "fn": fn, "vn": tn,
        "sensibilidad": sens, "precision": prec, "especificidad": esp, "f1": f1, "mcc": mcc,
        "auc": float(roc_auc_score(y, p)) if hay else np.nan,
        "pr_auc": float(average_precision_score(y, p)) if hay else np.nan,
        "brier": bs, "brier_skill": 1 - bs / bs_ref if bs_ref > 0 else np.nan, "ece": ece(y, p),
        "alertas_por_100": 100 * float(a.mean()),
        "falsas_por_acierto": fp / tp if tp else np.nan,
        "umbral": float(umbral),
    }


def redondear(d: dict, n: int = 4) -> dict:
    out = {}
    for k, v in d.items():
        if isinstance(v, (float, np.floating)):
            out[k] = round(float(v), n) if np.isfinite(v) else None
        elif isinstance(v, dict):
            out[k] = redondear(v, n)
        else:
            out[k] = v
    return out


def episodios(p: pd.DataFrame) -> pd.DataFrame:
    """Inicios de brote: semana con brote y sin brote en las 2 previas (como en 0.2)."""
    d = p[["municipio_id", "semana", "brote"]].sort_values(["municipio_id", "semana"])
    g = d.groupby("municipio_id")["brote"]
    previo = g.shift(1).fillna(0) + g.shift(2).fillna(0)
    return d[(d["brote"] == 1) & (previo == 0)][["municipio_id", "semana"]]


def anticipacion(p: pd.DataFrame, alertas: dict[int, pd.Series], anio: int) -> dict:
    """¿Se alertó 14–21 días antes del inicio de cada brote del año? (mismo criterio que 0.2).

    alertas[h]: Serie booleana indexada como p (alerta emitida en la semana t para el horizonte h)."""
    ini = episodios(p[p["semana"].dt.year == anio])
    idx = p.set_index(["municipio_id", "semana"]).index
    al = {h: pd.Series(a.values, index=idx) for h, a in alertas.items()}
    detect, adel = 0, []
    for _, r in ini.iterrows():
        for h, antes in ((3, 3), (0, 3), (2, 2), (0, 2)):
            t = (r["municipio_id"], r["semana"] - pd.Timedelta(weeks=antes))
            if h in al and t in al[h].index and bool(al[h].loc[t]):
                detect += 1
                adel.append(7 * antes)
                break
    return {"inicios": int(len(ini)), "anticipados_14_21_dias": detect,
            "porcentaje_anticipado": round(100 * detect / max(1, len(ini)), 1),
            "adelanto_mediano_dias": float(np.median(adel)) if adel else None}


# ---------------------------------------------------------------- intervalos

def bootstrap(grupos: np.ndarray, fn, b: int = 1000, semilla: int = 20250303) -> dict:
    """IC 95 % remuestreando conglomerados completos (p. ej. municipios o bloques de 4 semanas).

    fn(indices) -> dict de métricas."""
    rng = np.random.default_rng(semilla)
    ids, inv = np.unique(np.asarray(grupos), return_inverse=True)
    filas = [np.flatnonzero(inv == i) for i in range(len(ids))]
    reps = [fn(np.concatenate([filas[i] for i in rng.integers(0, len(ids), len(ids))])) for _ in range(b)]
    out = {}
    for k in reps[0]:
        v = np.array([r[k] for r in reps], float)
        v = v[np.isfinite(v)]
        if len(v) > b * 0.5:
            out[k] = [round(float(np.percentile(v, 2.5)), 4), round(float(np.percentile(v, 97.5)), 4)]
    return out
