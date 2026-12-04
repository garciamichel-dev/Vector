"""Análisis descriptivo POST HOC de 2025 (no se usa para elegir nada; la configuración ya estaba congelada).

Compara la capacidad de ordenar riesgos de 0.2 y 0.3 en los mismos puntos de operación:
  - precisión cuando ambos detectan el mismo porcentaje de brotes (sensibilidad 0.5, 0.6 y 0.7)
  - sensibilidad con el mismo número de alertas (presupuesto de 2, 5 y 9 alertas por 100 municipio-semana)
Así se separa el efecto del umbral (dónde se corta) del efecto del modelo (qué tan bien ordena).
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

from .. import config
from .experimentos import SALIDA


def _prec_a_sens(y, p, s_obj):
    orden = np.argsort(-p)
    yy = y[orden]
    tp = np.cumsum(yy)
    k = int(np.searchsorted(tp, np.ceil(s_obj * yy.sum())) + 1)
    return float(tp[k - 1] / k)


def _sens_a_presupuesto(y, p, por100):
    k = max(1, int(round(len(y) * por100 / 100)))
    orden = np.argsort(-p)
    return float(y[orden][:k].sum() / max(1, y.sum())), float(y[orden][:k].mean())


def ejecutar(anio_ids=(("2025", "final_baseline_v020", "final_v030"),
                      ("2026", "prospectivo_2026_baseline_v020", "prospectivo_2026_v030_final"))) -> dict:
    out = {}
    for anio, ib, iv in anio_ids:
        pb = pd.read_pickle(config.CACHE / "v030" / "predicciones" / f"{ib}.pkl")
        pv = pd.read_pickle(config.CACHE / "v030" / "predicciones" / f"{iv}.pkl")
        out[anio] = {}
        for h in sorted(pb["h"].unique()):
            b = pb[pb["h"] == h].set_index(["municipio_id", "semana"])
            v = pv[pv["h"] == h].set_index(["municipio_id", "semana"]).loc[b.index]
            y = b["y"].values.astype(int)
            fila = {}
            for s in (0.5, 0.6, 0.7):
                fila[f"precision_a_sens_{s}"] = {"0.2": round(_prec_a_sens(y, b["probabilidad"].values, s), 3),
                                                 "0.3": round(_prec_a_sens(y, v["probabilidad"].values, s), 3)}
            for a in (2, 5, 9):
                sb, qb = _sens_a_presupuesto(y, b["probabilidad"].values, a)
                sv, qv = _sens_a_presupuesto(y, v["probabilidad"].values, a)
                fila[f"con_{a}_alertas_por_100"] = {"sensibilidad_0.2": round(sb, 3), "sensibilidad_0.3": round(sv, 3),
                                                     "precision_0.2": round(qb, 3), "precision_0.3": round(qv, 3)}
            out[anio][str(int(h))] = fila
    (SALIDA / "posthoc_puntos_operacion.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
    return out


def causas_falsas(id_pred: str, h: int = 2) -> dict:
    """Clasifica las falsas alarmas de un experimento con las mismas reglas de la auditoría de 0.2."""
    from .. import panel
    from . import experimentos
    pe = experimentos.etiquetado("tiempo_real", "A", 2024)
    pred = pd.read_pickle(config.CACHE / "v030" / "predicciones" / f"{id_pred}.pkl")
    pred = pred[(pred["h"] == h) & (pred["alerta"] == 1) & (pred["y"] == 0)]
    g = pe.groupby("municipio_id", sort=False)
    ven = panel.VENTANAS[h]
    d = pe[["municipio_id", "semana", "umbral_brote", "nc_casos_l1"]].copy()
    d["max_ventana"] = pd.concat([g["casos"].shift(-k) for k in ven], axis=1).max(axis=1)
    d["brote_cerca"] = pd.concat([g["brote"].shift(-k) for k in range(min(ven) - 3, max(ven) + 4) if k not in ven], axis=1).max(axis=1)
    d["brote_antes"] = pd.concat([g["brote"].shift(k) for k in (1, 2, 3, 4)], axis=1).max(axis=1)
    d["previo_4"] = pd.concat([g["casos"].shift(k) for k in (1, 2, 3, 4)], axis=1).mean(axis=1)
    d["final_l1"] = g["casos"].shift(1)
    f = pred.merge(d, on=["municipio_id", "semana"], how="left")

    def causa(r):
        if r["brote_cerca"] == 1:
            return "desfase_temporal"
        if r["brote_antes"] == 1:
            return "cola_de_brote"
        if r["max_ventana"] >= 0.6 * r["umbral_brote"]:
            return "casi_brote"
        if pd.notna(r["nc_casos_l1"]) and pd.notna(r["final_l1"]) and r["nc_casos_l1"] > 1.5 * r["final_l1"] + 2:
            return "sobreestimacion_nowcast"
        if r["max_ventana"] >= 2 and r["max_ventana"] > r["previo_4"]:
            return "aumento_estacional"
        return "sin_actividad"

    f["causa"] = f.apply(causa, axis=1) if len(f) else []
    return {"falsas": int(len(f)), "por_causa": f["causa"].value_counts().to_dict() if len(f) else {},
            "por_municipio": f["municipio_id"].value_counts().head(10).to_dict() if len(f) else {}}


NOMBRES_FASE = {
    "baseline_v020": "Modelo original 0.2 (re-entrenado, mismas particiones)",
    "mejor_definicion": "Mejor definición de brote (A) + umbral escenario A",
    "mejores_variables": "Mejores variables (sin clima 0.2; + desviación histórica y t-0)",
    "nowcasting": "Nowcasting elegido (tiempo real 0.2; igual a la fila anterior)",
    "mejor_algoritmo": "Mejor algoritmo individual (binomial negativa)",
    "mejor_ensamble": "Mejor ensamble (BN + logística + GAM)",
    "v030_final": "0.3 final: ensamble + calibración Platt + umbral escenario A",
}


def tabla_comparativa() -> pd.DataFrame:
    f = json.loads((SALIDA / "final_2025.json").read_text())
    filas = []
    for k, t in f["tabla"].items():
        for h in ("1", "2", "3", "0"):
            r = t["resultados"][h]
            filas.append({"configuracion": NOMBRES_FASE.get(k, k), "clave": k,
                          "horizonte": {"0": "28 días (próximo mes)", "1": "+7 días", "2": "+14 días", "3": "+21 días"}[h],
                          **{c: r[c] for c in ("n", "positivos", "sensibilidad", "precision", "especificidad", "f1", "mcc", "auc",
                                               "pr_auc", "brier", "brier_skill", "ece", "vp", "fp", "fn", "vn",
                                               "alertas_por_100", "falsas_por_acierto", "umbral")}})
    df = pd.DataFrame(filas)
    df.to_csv(SALIDA / "tabla_comparativa_2025.csv", index=False)
    return df
