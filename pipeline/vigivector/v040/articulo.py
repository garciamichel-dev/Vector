"""Tablas y figuras reproducibles del borrador del artículo (plan 3.1).

    python -m vigivector.v040.articulo

Lee los reportes ya generados (metricas.json, reports/v040/*.json) y corre el análisis adicional de
nowcasting pre-registrado (addendum de PREREGISTRO.md). Salidas en pipeline/reports/v040/articulo/:
  tabla1_datos.csv          periodo, municipios, filas y brotes por año (+14 días)
  tabla2_nowcasting.csv     PR-AUC y MCC por forma de construir los casos, con diferencias frente a «asof»
  tabla3_desempeno.csv      2025 y 2026 a +14 días: regla 0.2, naranja confirmado, M0.3, canal endémico
  tabla4_desglose.csv       por estado y tamaño de municipio (producción, 2025, +14 días)
  nowcasting.json           detalle con IC 95 %
  figuras/fig2_nowcasting.png
(la figura 1 del artículo es reports/v040/figuras/dca_14d.png y la 3, reportes/v040/figuras/reglas_14d.png)
"""
from __future__ import annotations

import json
import logging

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score

from .. import config
from ..v030 import experimentos
from ..v030.experimentos import Configuracion
from . import ANIOS, ANIOS_DESARROLLO, ANIOS_VERIFICACION, H_PRINCIPAL, SEMILLA
from .evaluar import _r, binarias

log = logging.getLogger("vigivector.v040.articulo")

SALIDA = config.REPORTES / "v040" / "articulo"
MODOS = ("asof", "tiempo_real", "tiempo_real_v3", "final")
NOMBRES = {"asof": "Publicado sin corregir (as-of)", "tiempo_real": "Corrección de retraso (producción)",
           "tiempo_real_v3": "Corrección sin tope (0.3)", "final": "Base definitiva (irreal)"}
B = 1000


def _mcc(tp, fp, fn, tn):
    den = np.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(den > 0, (tp * tn - fp * fn) / np.where(den > 0, den, 1), 0.0)


def _diferencias(base: pd.DataFrame, otra: pd.DataFrame) -> dict:
    """ΔPR-AUC y ΔMCC (otra − base) en las mismas filas; IC 95 % remuestreando municipios."""
    k = ["anio", "municipio_id", "semana"]
    d = base[k + ["y", "puntuacion", "alerta"]].merge(otra[k + ["puntuacion", "alerta"]], on=k, suffixes=("_b", "_o"))
    y = d["y"].to_numpy(int)
    mun = d["municipio_id"].to_numpy()
    ids, inv = np.unique(mun, return_inverse=True)
    grupos = [np.flatnonzero(inv == i) for i in range(len(ids))]
    rng = np.random.default_rng(SEMILLA)

    anio = d["anio"].to_numpy()

    def med(idx):
        # ΔPR-AUC: media de las diferencias de cada año (una PR-AUC sobre años juntos mezcla modelos de distintos
        # pliegues con escalas de puntuación distintas). ΔMCC: sobre las alertas de todos los años juntos.
        yy = y[idx]
        dps = []
        for a in np.unique(anio[idx]):
            j = idx[anio[idx] == a]
            if 0 < y[j].sum() < len(j):
                dps.append(average_precision_score(y[j], d["puntuacion_o"].to_numpy()[j])
                           - average_precision_score(y[j], d["puntuacion_b"].to_numpy()[j]))
        dp = float(np.mean(dps)) if dps else np.nan
        cb = [((d["alerta_b"].to_numpy()[idx] == a) & (yy == v)).sum() for a, v in ((1, 1), (1, 0), (0, 1), (0, 0))]
        co = [((d["alerta_o"].to_numpy()[idx] == a) & (yy == v)).sum() for a, v in ((1, 1), (1, 0), (0, 1), (0, 0))]
        return dp, float(_mcc(*map(float, co)) - _mcc(*map(float, cb)))

    punto = med(np.arange(len(y)))
    reps = np.array([med(np.concatenate([grupos[i] for i in rng.integers(0, len(ids), len(ids))])) for _ in range(B)])
    ic = lambda c: [_r(np.nanpercentile(reps[:, c], 2.5)), _r(np.nanpercentile(reps[:, c], 97.5))]  # noqa: E731
    return {"filas": int(len(y)), "brotes": int(y.sum()), "d_pr_auc": _r(punto[0]), "ic95_d_pr_auc": ic(0),
            "d_mcc": _r(punto[1]), "ic95_d_mcc": ic(1)}


def nowcasting() -> dict:
    """Análisis pre-registrado (addendum): M0.2 + regla 0.2 con cuatro formas de construir los casos."""
    experimentos.SALIDA = SALIDA / "experimentos_v030"   # no mezclar con los reportes de la 0.3
    preds = {}
    for modo in MODOS:
        cfg = Configuracion(id=f"articulo_nowcast_{modo}", escenario="v020", casos_modo=modo)
        experimentos.correr(cfg, anios=ANIOS)
        p = pd.read_pickle(config.CACHE / "v030" / "predicciones" / f"{cfg.id}.pkl")
        preds[modo] = p[p["h"] == H_PRINCIPAL]
    filas, detalle = [], {"horizonte_dias": 14, "modos": NOMBRES, "por_anio": {}, "agrupado": {}}
    for modo, p in preds.items():
        for Y, g in p.groupby("anio"):
            m = binarias(g["y"], g["alerta"])
            pr = _r(average_precision_score(g["y"], g["puntuacion"])) if 0 < g["y"].sum() < len(g) else None
            detalle["por_anio"].setdefault(str(Y), {})[modo] = {"pr_auc": pr, **{k: m[k] for k in ("mcc", "sensibilidad", "precision", "brotes", "n")}}
            filas.append({"modo": modo, "descripcion": NOMBRES[modo], "anio": int(Y), "pr_auc": pr, **m})
    for nombre, anios in (("desarrollo_2022_2024", ANIOS_DESARROLLO), ("verificacion_2025_2026", ANIOS_VERIFICACION)):
        base = preds["asof"][preds["asof"]["anio"].isin(anios)]
        detalle["agrupado"][nombre] = {modo: _diferencias(base, p[p["anio"].isin(anios)])
                                       for modo, p in preds.items() if modo != "asof"}
    df = pd.DataFrame(filas)
    t = df.pivot_table(index=["modo", "descripcion"], columns="anio", values=["pr_auc", "mcc"]).round(3)
    t.columns = [f"{a}_{b}" for a, b in t.columns]
    t = t.reset_index()
    for nombre in detalle["agrupado"]:
        for modo, v in detalle["agrupado"][nombre].items():
            for met in ("pr_auc", "mcc"):
                t.loc[t["modo"] == modo, f"d_{met}_{nombre}"] = f"{v[f'd_{met}']:+.3f} ({v[f'ic95_d_{met}'][0]:+.3f} a {v[f'ic95_d_{met}'][1]:+.3f})"
    t.to_csv(SALIDA / "tabla2_nowcasting.csv", index=False)
    (SALIDA / "nowcasting.json").write_text(json.dumps(detalle, indent=1, ensure_ascii=False))
    return {"tabla": df, "detalle": detalle}


def figura_nowcasting(df: pd.DataFrame) -> str:
    from .evaluar import _estilo
    plt = _estilo()
    colores = {"asof": "#999999", "tiempo_real": "#0072B2", "tiempo_real_v3": "#009E73", "final": "#E69F00"}
    fig, ejes = plt.subplots(1, 2, figsize=(7.2, 2.8))
    for ax, met, eti in zip(ejes, ("pr_auc", "mcc"), ("PR-AUC (+14 días)", "MCC de la regla vigente (+14 días)")):
        for modo in MODOS:
            f = df[df["modo"] == modo].sort_values("anio")
            ax.plot(f["anio"], f[met], marker="o", color=colores[modo], ms=3.5, lw=1.4 if modo == "tiempo_real" else 1.0,
                    ls="--" if modo == "final" else "-", label=NOMBRES[modo])
        ax.set_xticks(list(ANIOS))
        ax.set_ylabel(eti)
        ax.margins(0.06)
    ejes[0].set_title("Ordenamiento del riesgo")
    ejes[1].set_title("Alertas emitidas")
    h, lab = ejes[0].get_legend_handles_labels()
    fig.legend(h, lab, loc="lower center", ncol=2, bbox_to_anchor=(0.5, -0.14))
    fig.tight_layout()
    (SALIDA / "figuras").mkdir(parents=True, exist_ok=True)
    ruta = SALIDA / "figuras" / "fig2_nowcasting.png"
    fig.savefig(ruta)
    plt.close(fig)
    return str(ruta.relative_to(config.REPORTES))


def tablas_descriptivas() -> None:
    m02 = pd.read_pickle(config.CACHE / "v040" / "m02.pkl")
    ev = m02[(m02["conjunto"] == "ev") & (m02["h"] == H_PRINCIPAL)]
    t1 = ev.groupby("anio").agg(municipios=("municipio_id", "nunique"), filas=("y", "size"), brotes=("y", "sum"),
                                prevalencia=("y", "mean")).reset_index()
    t1["prevalencia"] = t1["prevalencia"].round(4)
    t1.to_csv(SALIDA / "tabla1_datos.csv", index=False)

    reg = pd.read_csv(config.REPORTES / "v040" / "resumen_reglas.csv")
    reg = reg[(reg["h"] == H_PRINCIPAL) & (reg["estrato"] == "todos") & reg["anio"].isin(ANIOS_VERIFICACION)]
    sel = {("m02", "referencia"): "M0.2, regla 0.2 (IRV ≥ 50)",
           ("m02", "confirmacion_o_alto(referencia)"): "M0.2, naranja confirmado (producción 0.4)",
           ("m03", "referencia"): "M0.3, umbral pre-registrado", ("m02", "presupuesto_5"): "M0.2, presupuesto 5 %"}
    filas = []
    for (mod, r), nombre in sel.items():
        for _, f in reg[(reg["modelo"] == mod) & (reg["regla"] == r)].iterrows():
            filas.append({"estrategia": nombre, "anio": int(f["anio"]), "sensibilidad": f["sensibilidad"],
                          "precision": f["precision"], "mcc": f["mcc"], "alertas_por_100": f["alertas_por_100"],
                          "falsas_por_acierto": f["falsas_por_acierto"]})
    for Y in ANIOS_VERIFICACION:
        g = ev[ev["anio"] == Y]
        m = binarias(g["y"], g["canal"])
        filas.append({"estrategia": "Canal endémico (cuartil 3)", "anio": Y, **{k: m[k] for k in
                      ("sensibilidad", "precision", "mcc", "alertas_por_100", "falsas_por_acierto")}})
    pd.DataFrame(filas).sort_values(["anio", "estrategia"]).to_csv(SALIDA / "tabla3_desempeno.csv", index=False)

    met = json.loads((config.REPORTES / "metricas.json").read_text())
    d = met["prueba"]["horizontes"]["2"]["desglose"]
    filas = [{"tipo": t, "grupo": k, **v} for t in ("estado", "estrato") for k, v in d[t].items()]
    pd.DataFrame(filas).to_csv(SALIDA / "tabla4_desglose.csv", index=False)


def ejecutar() -> dict:
    SALIDA.mkdir(parents=True, exist_ok=True)
    tablas_descriptivas()
    nw = nowcasting()
    fig = figura_nowcasting(nw["tabla"])
    log.info("Artículo: tablas en %s; figura %s", SALIDA, fig)
    return nw["detalle"]


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    ejecutar()
