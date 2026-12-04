"""Evaluación pre-registrada de la 0.4 sobre las predicciones de generar.py.

Salidas en pipeline/reports/v040/:
  reglas.json          E1–E3: cada regla × modelo × año × horizonte (+ por estrato) y criterio de producción
  calibracion.json     E4: C0–C5 por año y horizonte y criterio de producción
  bandas.json          E5: cobertura, ancho y puntuación de intervalo de B1–B3 y decisión
  dca.json             E6: beneficio neto por umbral de probabilidad
  resumen_reglas.csv, resumen_calibracion.csv, resumen_bandas.csv
  figuras/dca_14d.png, figuras/reglas_14d.png, figuras/calibracion_14d.png, figuras/bandas_cobertura.png
"""
from __future__ import annotations

import datetime as dt
import json
import logging

import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score

from .. import config
from ..v030.evaluacion import ece
from . import ANIOS, ANIOS_DESARROLLO, ANIOS_VERIFICACION, H_PRINCIPAL, SEMILLA, VERSION, estrato, reglas
from .generar import CACHE

log = logging.getLogger("vigivector.v040.evaluar")

SALIDA = config.REPORTES / "v040"
DIAS = {0: 28, 1: 7, 2: 14, 3: 21}
B = 1000


def _cargar(nombre: str) -> pd.DataFrame:
    return pd.read_pickle(CACHE / f"{nombre}.pkl")


def _r(x, n=4):
    if x is None:
        return None
    x = float(x)
    return round(x, n) if np.isfinite(x) else None


# ---------------------------------------------------------------- métricas

def binarias(y: np.ndarray, a: np.ndarray) -> dict:
    y, a = np.asarray(y, int), np.asarray(a, int)
    tp, fp = int(((a == 1) & (y == 1)).sum()), int(((a == 1) & (y == 0)).sum())
    fn, tn = int(((a == 0) & (y == 1)).sum()), int(((a == 0) & (y == 0)).sum())
    den = np.sqrt(float(tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
    return {"n": len(y), "brotes": int(y.sum()), "alertas": tp + fp, "vp": tp, "fp": fp, "fn": fn, "vn": tn,
            "sensibilidad": _r(tp / (tp + fn)) if tp + fn else None,
            "precision": _r(tp / (tp + fp)) if tp + fp else None,
            "especificidad": _r(tn / (tn + fp)) if tn + fp else None,
            "mcc": _r((tp * tn - fp * fn) / den) if den else 0.0,
            "alertas_por_100": _r(100 * (tp + fp) / max(1, len(y)), 2),
            "falsas_por_acierto": _r(fp / tp, 2) if tp else None}


def probabilisticas(y: np.ndarray, p: np.ndarray, prev_ref: float) -> dict:
    y, p = np.asarray(y, int), np.asarray(p, float)
    hay = 0 < y.sum() < len(y)
    bs = float(np.mean((p - y) ** 2))
    bs_ref = float(np.mean((prev_ref - y) ** 2))
    return {"auc": _r(roc_auc_score(y, p)) if hay else None, "pr_auc": _r(average_precision_score(y, p)) if hay else None,
            "brier": _r(bs, 5), "brier_skill": _r(1 - bs / bs_ref) if bs_ref > 0 else None, "ece": _r(ece(y, p), 5),
            "prevalencia": _r(y.mean())}


def _mcc_vec(tp, fp, fn, tn):
    den = np.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(den > 0, (tp * tn - fp * fn) / np.where(den > 0, den, 1), 0.0)


def bootstrap_dif_mcc(municipio: np.ndarray, y: np.ndarray, a_base: np.ndarray, a_nueva: np.ndarray,
                      b: int = B, semilla: int = SEMILLA) -> dict:
    """ΔMCC (nueva − base) con IC 95 % por bootstrap pareado de municipios (conglomerados)."""
    ids, inv = np.unique(municipio, return_inverse=True)

    def cuentas(a):
        c = np.zeros((len(ids), 4))
        for j, (aa, yy) in enumerate(((1, 1), (1, 0), (0, 1), (0, 0))):
            np.add.at(c[:, j], inv, ((a == aa) & (y == yy)).astype(float))
        return c

    cb, cn = cuentas(np.asarray(a_base, int)), cuentas(np.asarray(a_nueva, int))
    rng = np.random.default_rng(semilla)
    w = rng.multinomial(len(ids), np.full(len(ids), 1 / len(ids)), size=b).astype(float)   # b × municipios
    sb, sn = w @ cb, w @ cn
    d = _mcc_vec(*sn.T) - _mcc_vec(*sb.T)
    punto = float(_mcc_vec(*cn.sum(0)) - _mcc_vec(*cb.sum(0)))
    return {"d_mcc": _r(punto), "ic95": [_r(np.percentile(d, 2.5)), _r(np.percentile(d, 97.5))]}


# ---------------------------------------------------------------- E1–E3 reglas

def evaluar_reglas() -> dict:
    filas, alertas = [], {}
    for modelo in ("m02", "m03"):
        t = _cargar(modelo)
        for (Y, h), g in t.groupby(["anio", "h"]):
            cal, ev = g[g["conjunto"] == "cal"].reset_index(drop=True), g[g["conjunto"] == "ev"].reset_index(drop=True)
            if len(ev) == 0:
                continue
            for regla, a in reglas.todas(cal, ev, modelo).items():
                alertas[(modelo, regla, int(Y), int(h))] = (ev[["municipio_id", "semana", "poblacion"]], ev["y"].to_numpy(int), a)
                m = binarias(ev["y"], a)
                filas.append({"modelo": modelo, "regla": regla, "anio": int(Y), "h": int(h), "estrato": "todos", **m})
                est = ev["poblacion"].map(estrato).to_numpy()
                for e in ("grande", "intermedio", "pequeno"):
                    sel = est == e
                    filas.append({"modelo": modelo, "regla": regla, "anio": int(Y), "h": int(h), "estrato": e,
                                  **binarias(ev["y"].to_numpy()[sel], a[sel])})
    df = pd.DataFrame(filas)
    df.to_csv(SALIDA / "resumen_reglas.csv", index=False)
    return {"tabla": df, "alertas": alertas}


def criterio_reglas(df: pd.DataFrame, alertas: dict) -> dict:
    h = H_PRINCIPAL
    t = df[(df["h"] == h) & (df["estrato"] == "todos")]
    ref = t[(t["modelo"] == "m02") & (t["regla"] == "referencia")].set_index("anio")
    out = {}
    for (modelo, regla), g in t.groupby(["modelo", "regla"]):
        if (modelo, regla) == ("m02", "referencia"):
            continue
        g = g.set_index("anio")
        dev = float(g.loc[list(ANIOS_DESARROLLO), "mcc"].mean())
        dev_ref = float(ref.loc[list(ANIOS_DESARROLLO), "mcc"].mean())
        c1 = dev > dev_ref
        c2 = all(g.loc[Y, "mcc"] >= ref.loc[Y, "mcc"] for Y in ANIOS_VERIFICACION if Y in g.index)
        c3 = all((g.loc[Y, "sensibilidad"] or 0) >= 0.60 for Y in ANIOS_VERIFICACION if Y in g.index)
        # Bootstrap pareado con 2025 y 2026 juntos (mismas filas en ambos modelos)
        partes_b, partes_n = [], []
        for Y in ANIOS_VERIFICACION:
            mb, yb, ab = alertas[("m02", "referencia", Y, h)]
            mn, yn, an = alertas[(modelo, regla, Y, h)]
            kb = mb["municipio_id"].astype(str) + "|" + mb["semana"].astype(str)
            kn = mn["municipio_id"].astype(str) + "|" + mn["semana"].astype(str)
            comun = pd.Index(kb).intersection(pd.Index(kn))
            ib = pd.Series(np.arange(len(kb)), index=kb.values).loc[comun].to_numpy()
            inn = pd.Series(np.arange(len(kn)), index=kn.values).loc[comun].to_numpy()
            partes_b.append((mb["municipio_id"].to_numpy()[ib], yb[ib], ab[ib]))
            partes_n.append(an[inn])
        mun = np.concatenate([p[0] for p in partes_b])
        y = np.concatenate([p[1] for p in partes_b])
        bs = bootstrap_dif_mcc(mun, y, np.concatenate([p[2] for p in partes_b]), np.concatenate(partes_n))
        c4 = bs["ic95"][0] is not None and bs["ic95"][0] > 0
        out[f"{modelo}:{regla}"] = {
            "mcc_desarrollo": _r(dev), "mcc_desarrollo_referencia": _r(dev_ref),
            "mcc_2025": _r(g.loc[2025, "mcc"]), "mcc_2026": _r(g.loc[2026, "mcc"]),
            "sens_2025": _r(g.loc[2025, "sensibilidad"]), "sens_2026": _r(g.loc[2026, "sensibilidad"]),
            "prec_2025": _r(g.loc[2025, "precision"]), "prec_2026": _r(g.loc[2026, "precision"]),
            "delta_mcc_2025_2026": bs, "criterios": {"1_dev": bool(c1), "2_no_peor": bool(c2), "3_sens_060": bool(c3),
                                                     "4_ic_excluye_0": bool(c4)},
            "pasa": bool(c1 and c2 and c3 and c4),
        }
    return {"horizonte_dias": DIAS[h], "referencia": "m02:referencia (regla 0.2, IRV ≥ 50)",
            "referencia_valores": {str(Y): {k: _r(ref.loc[Y, k]) for k in ("mcc", "sensibilidad", "precision", "alertas_por_100")}
                                   for Y in ANIOS if Y in ref.index},
            "candidatas": out}


# ---------------------------------------------------------------- E4 calibración

def _platt(sc, yc):
    z = lambda s: np.log(np.clip(s, 1e-6, 1 - 1e-6) / (1 - np.clip(s, 1e-6, 1 - 1e-6)))  # noqa: E731
    lr = LogisticRegression(C=1e6, max_iter=2000).fit(z(sc)[:, None], yc)
    return lambda s: lr.predict_proba(z(s)[:, None])[:, 1]


def _beta(sc, yc):
    f = lambda s: np.column_stack([np.log(np.clip(s, 1e-6, 1)), -np.log(np.clip(1 - s, 1e-6, 1))])  # noqa: E731
    lr = LogisticRegression(C=1e6, max_iter=2000).fit(f(sc), yc)
    return lambda s: lr.predict_proba(f(s))[:, 1]


def _iso(sc, yc):
    m = IsotonicRegression(y_min=0, y_max=1, out_of_bounds="clip").fit(sc, yc)
    return m.predict


def evaluar_calibracion() -> dict:
    base = _cargar("m02")
    variantes = {"C4_recencia": _cargar("m02_recencia"), "C5_ventana3": _cargar("m02_ventana3")}
    filas = []
    for (Y, h), g in base.groupby(["anio", "h"]):
        cal, ev = g[g["conjunto"] == "cal"], g[g["conjunto"] == "ev"]
        if len(ev) == 0:
            continue
        sc, yc, se, ye = cal["puntuacion"].to_numpy(), cal["y"].to_numpy(int), ev["puntuacion"].to_numpy(), ev["y"].to_numpy(int)
        prev = float(yc.mean())
        reciente = (cal["semana"] >= cal["semana"].max() - pd.Timedelta(weeks=25)).to_numpy()
        probs = {"C0_isotonica": ev["probabilidad"].to_numpy(), "C1_platt": _platt(sc, yc)(se), "C2_beta": _beta(sc, yc)(se),
                 "C3_isotonica_26s": _iso(sc[reciente], yc[reciente])(se) if 0 < yc[reciente].sum() < reciente.sum()
                 else ev["probabilidad"].to_numpy()}
        for nombre, p in probs.items():
            filas.append({"variante": nombre, "anio": int(Y), "h": int(h), **probabilisticas(ye, p, prev)})
        ref_alerta = reglas.umbral_referencia(cal.reset_index(drop=True), ev.reset_index(drop=True), "m02")
        filas[-4].update({f"regla_{k}": v for k, v in binarias(ye, ref_alerta).items() if k in ("sensibilidad", "mcc")})
        for nombre, t in variantes.items():
            gv = t[(t["anio"] == Y) & (t["h"] == h)]
            cv, ev2 = gv[gv["conjunto"] == "cal"].reset_index(drop=True), gv[gv["conjunto"] == "ev"].reset_index(drop=True)
            if len(ev2) == 0:
                continue
            fila = {"variante": nombre, "anio": int(Y), "h": int(h),
                    **probabilisticas(ev2["y"].to_numpy(int), ev2["probabilidad"].to_numpy(), float(cv["y"].mean()))}
            fila.update({f"regla_{k}": v for k, v in binarias(ev2["y"], reglas.umbral_referencia(cv, ev2, "m02")).items()
                         if k in ("sensibilidad", "mcc")})
            filas.append(fila)
    df = pd.DataFrame(filas)
    df.to_csv(SALIDA / "resumen_calibracion.csv", index=False)
    t = df[df["h"] == H_PRINCIPAL].set_index(["variante", "anio"])
    out = {}
    for v in df["variante"].unique():
        if v == "C0_isotonica":
            continue
        dev = float(np.mean([t.loc[(v, Y), "ece"] for Y in ANIOS_DESARROLLO]))
        dev0 = float(np.mean([t.loc[("C0_isotonica", Y), "ece"] for Y in ANIOS_DESARROLLO]))
        c1 = dev < dev0
        c2 = all(t.loc[(v, Y), "ece"] < t.loc[("C0_isotonica", Y), "ece"] for Y in ANIOS_VERIFICACION)
        c3 = all((t.loc[(v, Y), "pr_auc"] or 0) >= (t.loc[("C0_isotonica", Y), "pr_auc"] or 0) - 0.01 for Y in ANIOS)
        c5 = True
        if v in variantes:
            c5 = all((t.loc[(v, Y), "regla_sensibilidad"] or 0) >= (t.loc[("C0_isotonica", Y), "regla_sensibilidad"] or 0)
                     and t.loc[(v, Y), "regla_mcc"] >= t.loc[("C0_isotonica", Y), "regla_mcc"] for Y in ANIOS_VERIFICACION)
        out[v] = {"ece_desarrollo": _r(dev, 5), "ece_desarrollo_C0": _r(dev0, 5),
                  **{f"ece_{Y}": _r(t.loc[(v, Y), "ece"], 5) for Y in ANIOS_VERIFICACION},
                  **{f"ece_{Y}_C0": _r(t.loc[("C0_isotonica", Y), "ece"], 5) for Y in ANIOS_VERIFICACION},
                  "criterios": {"1_dev": bool(c1), "2_verificacion": bool(c2), "3_pr_auc": bool(c3), "4_regla": bool(c5)},
                  "pasa": bool(c1 and c2 and c3 and c5)}
    return {"tabla": df, "criterio": {"horizonte_dias": DIAS[H_PRINCIPAL], "variantes": out}}


# ---------------------------------------------------------------- E5 bandas

ALFA = 0.2
BINS_NIVEL = [-0.5, 0.5, 9.5, 49.5, np.inf]   # casos en las 4 semanas conocidas: 0, 1–9, 10–49, ≥ 50


def _bandas_conformal(cal: pd.DataFrame, ev: pd.DataFrame, por_nivel: bool) -> tuple[np.ndarray, np.ndarray]:
    r = np.log1p(cal["real"].to_numpy()) - np.log1p(cal["punto"].to_numpy())
    q_global = np.quantile(r, [ALFA / 2, 1 - ALFA / 2])
    q = np.tile(q_global, (len(ev), 1))
    if por_nivel:
        nc = np.digitize(4 * cal["nivel_reciente"].to_numpy(), BINS_NIVEL) - 1
        ne = np.digitize(4 * ev["nivel_reciente"].to_numpy(), BINS_NIVEL) - 1
        for b in range(len(BINS_NIVEL) - 1):
            if (nc == b).sum() >= 30:
                q[ne == b] = np.quantile(r[nc == b], [ALFA / 2, 1 - ALFA / 2])
    lp = np.log1p(ev["punto"].to_numpy())
    lo = np.floor(np.clip(np.expm1(lp + q[:, 0]), 0, None))
    hi = np.ceil(np.clip(np.expm1(lp + q[:, 1]), 0, None))
    return lo, hi


def metricas_banda(y, lo, hi) -> dict:
    y = np.asarray(y, float)
    ancho = hi - lo
    pi = ancho + (2 / ALFA) * (lo - y) * (y < lo) + (2 / ALFA) * (y - hi) * (y > hi)
    return {"n": int(len(y)), "cobertura": _r(np.mean((y >= lo) & (y <= hi))),
            "ancho_medio": _r(ancho.mean(), 2), "ancho_mediano": _r(np.median(ancho), 2),
            "puntuacion_intervalo": _r(pi.mean(), 3),
            "cobertura_con_casos": _r(np.mean(((y >= lo) & (y <= hi))[y > 0])) if (y > 0).any() else None}


def evaluar_bandas() -> dict:
    t = _cargar("casos")
    filas = []
    for (Y, h), g in t.groupby(["anio", "h"]):
        cal, ev = g[g["conjunto"] == "cal"], g[g["conjunto"] == "ev"]
        y = ev["real"].to_numpy()
        metodos = {"B1_conformal_global": _bandas_conformal(cal, ev, False),
                   "B2_conformal_por_nivel": _bandas_conformal(cal, ev, True),
                   "B3_binomial_negativa": (ev["nb_p10"].to_numpy(), ev["nb_p90"].to_numpy())}
        for nombre, (lo, hi) in metodos.items():
            filas.append({"metodo": nombre, "anio": int(Y), "h": int(h), **metricas_banda(y, lo, hi)})
            mer = (ev["municipio_id"] == config.MUNICIPIO_PILOTO).to_numpy()
            filas[-1]["cobertura_merida"] = _r(np.mean((y[mer] >= lo[mer]) & (y[mer] <= hi[mer]))) if mer.any() else None
    df = pd.DataFrame(filas)
    df.to_csv(SALIDA / "resumen_bandas.csv", index=False)
    elegibles = {}
    for m, g in df[df["anio"].isin(ANIOS_DESARROLLO)].groupby("metodo"):
        if g["cobertura"].between(0.72, 0.88).all():
            elegibles[m] = float(g["puntuacion_intervalo"].mean())
    elegido = min(elegibles, key=elegibles.get) if elegibles else None
    publica = False
    verif = {}
    if elegido:
        v = df[(df["metodo"] == elegido) & (df["h"] == H_PRINCIPAL) & df["anio"].isin(ANIOS_VERIFICACION)]
        verif = {str(r.anio): _r(r.cobertura) for r in v.itertuples()}
        publica = len(v) == len(ANIOS_VERIFICACION) and v["cobertura"].between(0.72, 0.88).all()
    return {"tabla": df, "decision": {"elegibles_puntuacion_dev": {k: _r(v, 3) for k, v in elegibles.items()},
                                      "elegido": elegido, "cobertura_14d_verificacion": verif, "publicar": bool(publica)}}


# ---------------------------------------------------------------- E6 curvas de decisión

PT = np.round(np.arange(0.01, 0.401, 0.01), 2)


def beneficio_neto(y: np.ndarray, alerta: np.ndarray, pt: float) -> float:
    n = len(y)
    tp = float(((alerta == 1) & (y == 1)).sum())
    fp = float(((alerta == 1) & (y == 0)).sum())
    return tp / n - fp / n * pt / (1 - pt)


def evaluar_dca(alertas: dict) -> dict:
    h = H_PRINCIPAL
    m2, m3 = _cargar("m02"), _cargar("m03")
    salida = {}
    conjuntos = {"desarrollo": ANIOS_DESARROLLO, "2025": (2025,), "2026": (2026,)}
    for nombre, anios in conjuntos.items():
        e2 = m2[(m2["conjunto"] == "ev") & (m2["h"] == h) & m2["anio"].isin(anios)].reset_index(drop=True)
        e3 = m3[(m3["conjunto"] == "ev") & (m3["h"] == h) & m3["anio"].isin(anios)].reset_index(drop=True)
        clave = lambda d: d["municipio_id"].astype(str) + "|" + d["semana"].astype(str)  # noqa: E731
        e3 = e3.set_index(clave(e3)).reindex(clave(e2)).reset_index(drop=True)
        y = e2["y"].to_numpy(int)
        regla02 = np.concatenate([alertas[("m02", "referencia", Y, h)][2] for Y in anios])
        pres5 = np.concatenate([alertas[("m02", "presupuesto_5", Y, h)][2] for Y in anios])
        prev = float(y.mean())
        curvas = {"M0.2 (probabilidad)": [], "M0.3 (probabilidad)": [], "Intervenir en todos": [],
                  "Canal endémico (Q3)": [], "Regla 0.2 (IRV ≥ 50)": [], "Presupuesto 5 %": []}
        p3 = e3["probabilidad"].to_numpy()
        ok3 = np.isfinite(p3)
        for pt in PT:
            curvas["M0.2 (probabilidad)"].append(beneficio_neto(y, (e2["probabilidad"].to_numpy() >= pt).astype(int), pt))
            curvas["M0.3 (probabilidad)"].append(beneficio_neto(y[ok3], (p3[ok3] >= pt).astype(int), pt) if ok3.all()
                                                 else beneficio_neto(y, np.where(ok3, p3 >= pt, 0).astype(int), pt))
            curvas["Intervenir en todos"].append(prev - (1 - prev) * pt / (1 - pt))
            curvas["Canal endémico (Q3)"].append(beneficio_neto(y, e2["canal"].to_numpy(int), pt))
            curvas["Regla 0.2 (IRV ≥ 50)"].append(beneficio_neto(y, regla02, pt))
            curvas["Presupuesto 5 %"].append(beneficio_neto(y, pres5, pt))
        salida[nombre] = {"n": int(len(y)), "brotes": int(y.sum()), "prevalencia": _r(prev),
                          "pt": PT.tolist(), "beneficio_neto": {k: [_r(v, 5) for v in vs] for k, vs in curvas.items()},
                          "en_rango_plausible": {str(pt): {k: _r(vs[list(PT).index(pt)], 5) for k, vs in curvas.items()}
                                                 for pt in (0.05, 0.10, 0.20)}}
    return {"horizonte_dias": DIAS[h], "rango_plausible_pt": [0.05, 0.20], "conjuntos": salida}


# ---------------------------------------------------------------- figuras

def _estilo():
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams.update({"font.size": 9, "axes.labelsize": 9, "axes.titlesize": 9, "legend.fontsize": 8,
                         "xtick.labelsize": 7, "ytick.labelsize": 7, "axes.spines.top": False,
                         "axes.spines.right": False, "legend.frameon": False, "axes.titlelocation": "left",
                         "savefig.dpi": 300, "savefig.bbox": "tight"})
    return plt


# Paleta apta para daltonismo (Okabe–Ito); un color fijo por estrategia en todas las figuras
COLORES = {"M0.2 (probabilidad)": "#0072B2", "M0.3 (probabilidad)": "#009E73", "Intervenir en todos": "#999999",
           "Canal endémico (Q3)": "#E69F00", "Regla 0.2 (IRV ≥ 50)": "#56B4E9", "Presupuesto 5 %": "#CC79A7"}


def figura_dca(dca: dict) -> str:
    plt = _estilo()
    fig, ejes = plt.subplots(1, 3, figsize=(7.2, 2.7), sharey=False)
    for ax, (nombre, d) in zip(ejes, dca["conjuntos"].items()):
        pt = np.array(d["pt"])
        ax.axvspan(0.05, 0.20, color="#000000", alpha=0.05, lw=0)
        ax.axhline(0, color="#444444", lw=0.8, label="No intervenir")
        for k, vs in d["beneficio_neto"].items():
            estilo = "--" if k in ("Canal endémico (Q3)", "Regla 0.2 (IRV ≥ 50)", "Presupuesto 5 %") else "-"
            ax.plot(pt, vs, estilo, color=COLORES[k], lw=1.4 if "probabilidad" in k else 1.0, label=k)
        tope = max(max(v for v in vs if v is not None) for vs in d["beneficio_neto"].values())
        ax.set_ylim(-0.25 * tope, tope * 1.15)
        ax.set_xlim(0, 0.4)
        ax.set_title(f"{'Desarrollo 2022–24' if nombre == 'desarrollo' else nombre}\nprevalencia {d['prevalencia']:.1%}")
        ax.set_xlabel("umbral de probabilidad pt")
    ejes[0].set_ylabel("beneficio neto (brotes netos por\nmunicipio-semana)")
    h, lab = ejes[0].get_legend_handles_labels()
    fig.legend(h, lab, loc="lower center", ncol=4, bbox_to_anchor=(0.5, -0.13))
    fig.tight_layout()
    ruta = SALIDA / "figuras" / "dca_14d.png"
    fig.savefig(ruta)
    plt.close(fig)
    return f"figuras/{ruta.name}"


def figura_reglas(df: pd.DataFrame) -> str:
    plt = _estilo()
    sel = ["referencia", "presupuesto_3", "presupuesto_5", "presupuesto_8", "precision_30", "confirmacion(referencia)",
           "confirmacion_o_alto(referencia)", "estrato_v020"]
    marcas = dict(zip(sel, "osDv^<>P"))
    fig, ejes = plt.subplots(1, 2, figsize=(7.2, 3.0), sharey=True)
    for ax, Y in zip(ejes, (2025, 2026)):
        t = df[(df["anio"] == Y) & (df["h"] == H_PRINCIPAL) & (df["estrato"] == "todos")]
        for modelo, color in (("m02", "#0072B2"), ("m03", "#009E73")):
            for r in sel:
                f = t[(t["modelo"] == modelo) & (t["regla"] == r)]
                if len(f):
                    ax.plot(f["alertas_por_100"], f["sensibilidad"], marcas[r], color=color, ms=5,
                            mfc="none" if modelo == "m03" else color)
        ax.set_title(f"{Y}{' (prospectivo parcial)' if Y == 2026 else ' (prueba reutilizada)'}")
        ax.set_xlabel("alertas por 100 municipio-semanas")
        ax.margins(0.08)
    ejes[0].set_ylabel("sensibilidad (+14 días)")
    from matplotlib.lines import Line2D
    nombres = {"referencia": "Referencia (0.2: IRV ≥ 50; 0.3: esc. A)", "presupuesto_3": "Presupuesto 3 %", "presupuesto_5": "Presupuesto 5 %",
               "presupuesto_8": "Presupuesto 8 %", "precision_30": "Precisión ≥ 30 %", "confirmacion(referencia)": "Confirmación",
               "confirmacion_o_alto(referencia)": "Confirmación o alto", "estrato_v020": "Umbral por estrato"}
    h = [Line2D([], [], ls="", marker=marcas[r], color="#444444", label=nombres[r]) for r in sel]
    h += [Line2D([], [], ls="", marker="o", color="#0072B2", label="M0.2 (relleno)"),
          Line2D([], [], ls="", marker="o", color="#009E73", mfc="none", label="M0.3 (hueco)")]
    fig.legend(handles=h, loc="lower center", ncol=5, bbox_to_anchor=(0.5, -0.2))
    fig.tight_layout()
    ruta = SALIDA / "figuras" / "reglas_14d.png"
    fig.savefig(ruta)
    plt.close(fig)
    return f"figuras/{ruta.name}"


ETIQ_CAL = {"C0_isotonica": "C0 isotónica (producción)", "C1_platt": "C1 Platt", "C2_beta": "C2 beta",
            "C3_isotonica_26s": "C3 isotónica 26 sem.", "C4_recencia": "C4 pesos por recencia", "C5_ventana3": "C5 últimos 3 años"}


def figura_calibracion(df: pd.DataFrame) -> str:
    plt = _estilo()
    t = df[df["h"] == H_PRINCIPAL]
    fig, ax = plt.subplots(figsize=(3.5, 2.6))
    orden = ["C0_isotonica", "C1_platt", "C2_beta", "C3_isotonica_26s", "C4_recencia", "C5_ventana3"]
    col = dict(zip(orden, ["#000000", "#0072B2", "#009E73", "#E69F00", "#CC79A7", "#56B4E9"]))
    for v in orden:
        f = t[t["variante"] == v].sort_values("anio")
        ax.plot(f["anio"], f["ece"], "o-", color=col[v], lw=1.6 if v == "C0_isotonica" else 1.0, ms=3, label=ETIQ_CAL[v])
    ax.set_xticks(list(ANIOS))
    ax.set_ylabel("ECE a +14 días (menor = mejor)")
    ax.set_title("Error de calibración por año")
    ax.legend(ncol=2, fontsize=7, loc="upper center", bbox_to_anchor=(0.5, -0.15))
    fig.tight_layout()
    ruta = SALIDA / "figuras" / "calibracion_14d.png"
    fig.savefig(ruta)
    plt.close(fig)
    return f"figuras/{ruta.name}"


def figura_bandas(df: pd.DataFrame) -> str:
    plt = _estilo()
    fig, ax = plt.subplots(figsize=(3.5, 2.6))
    col = {"B1_conformal_global": "#0072B2", "B2_conformal_por_nivel": "#009E73", "B3_binomial_negativa": "#E69F00"}
    ax.axhspan(0.72, 0.88, color="#000000", alpha=0.06, lw=0)
    ax.axhline(0.80, color="#444444", lw=0.8, ls=":")
    for m, c in col.items():
        f = df[(df["metodo"] == m) & (df["h"] == H_PRINCIPAL)].sort_values("anio")
        ax.plot(f["anio"], f["cobertura"], "o-", color=c, ms=3, lw=1.2, label={"B1_conformal_global": "B1 conformal global", "B2_conformal_por_nivel": "B2 conformal por nivel", "B3_binomial_negativa": "B3 binomial negativa"}[m])
    ax.set_xticks(list(ANIOS))
    ax.set_ylabel("cobertura del intervalo 80 %")
    ax.set_title("Cobertura de las bandas de casos (+14 días)")
    ax.legend(fontsize=7, loc="upper center", bbox_to_anchor=(0.5, -0.15), ncol=2)
    ax.margins(y=0.1)
    fig.tight_layout()
    ruta = SALIDA / "figuras" / "bandas_cobertura.png"
    fig.savefig(ruta)
    plt.close(fig)
    return f"figuras/{ruta.name}"


# ---------------------------------------------------------------- principal

def ejecutar() -> dict:
    (SALIDA / "figuras").mkdir(parents=True, exist_ok=True)
    meta = json.loads((CACHE / "meta.json").read_text())
    comun = {"version": VERSION, "fecha": dt.datetime.now().isoformat(timespec="seconds"),
             "commit_predicciones": meta["commit"], "huella_datos": meta["huella_datos"], "semilla": SEMILLA,
             "preregistro": "pipeline/reports/v040/PREREGISTRO.md"}
    R = evaluar_reglas()
    crit = criterio_reglas(R["tabla"], R["alertas"])
    (SALIDA / "reglas.json").write_text(json.dumps({**comun, "criterio_produccion": crit}, indent=1, ensure_ascii=False))
    C = evaluar_calibracion()
    (SALIDA / "calibracion.json").write_text(json.dumps({**comun, "criterio_produccion": C["criterio"]}, indent=1, ensure_ascii=False))
    Bd = evaluar_bandas()
    (SALIDA / "bandas.json").write_text(json.dumps({**comun, "decision": Bd["decision"]}, indent=1, ensure_ascii=False))
    D = evaluar_dca(R["alertas"])
    (SALIDA / "dca.json").write_text(json.dumps({**comun, **D}, indent=1, ensure_ascii=False))
    figs = [figura_dca(D), figura_reglas(R["tabla"]), figura_calibracion(C["tabla"]), figura_bandas(Bd["tabla"])]
    resumen = {**comun, "figuras": figs,
               "reglas_que_pasan": [k for k, v in crit["candidatas"].items() if v["pasa"]],
               "calibraciones_que_pasan": [k for k, v in C["criterio"]["variantes"].items() if v["pasa"]],
               "bandas": Bd["decision"]}
    (SALIDA / "resumen.json").write_text(json.dumps(resumen, indent=1, ensure_ascii=False))
    log.info("Resumen 0.4: %s", json.dumps(resumen, ensure_ascii=False))
    return resumen
