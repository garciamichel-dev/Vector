"""Evaluación final única en 2025 (configuración congelada en desarrollo) y prospectiva 2026.

Compara, con las mismas filas, el modelo 0.2 re-entrenado con las particiones 0.3 (baseline_v020) contra
la configuración congelada (v030_final) y las configuraciones intermedias de cada fase. Diferencias con IC 95 %
por bootstrap pareado de conglomerados (municipios) y, como sensibilidad, de bloques de 4 semanas.
"""
from __future__ import annotations

import json
import logging

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, precision_recall_curve, roc_auc_score

from .. import config
from . import experimentos
from .evaluacion import DIAS, HORIZONTES, bootstrap, redondear
from .experimentos import SALIDA, Configuracion, correr

log = logging.getLogger("vigivector.v030.final")


def _cfg(d: dict, **cambios) -> Configuracion:
    return Configuracion(**{**d, **cambios})


def _pred(id_: str) -> pd.DataFrame:
    return pd.read_pickle(config.CACHE / "v030" / "predicciones" / f"{id_}.pkl")


def _binarias(y, a):
    tp = int(((a == 1) & (y == 1)).sum())
    fp = int(((a == 1) & (y == 0)).sum())
    fn = int(((a == 0) & (y == 1)).sum())
    tn = int(((a == 0) & (y == 0)).sum())
    sens = tp / (tp + fn) if tp + fn else np.nan
    prec = tp / (tp + fp) if tp + fp else np.nan
    den = np.sqrt(float(tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
    return {"sensibilidad": sens, "precision": prec, "mcc": (tp * tn - fp * fn) / den if den else 0.0,
            "falsas": fp, "aciertos": tp, "especificidad": tn / (tn + fp) if tn + fp else np.nan}


def comparacion_pareada(base: pd.DataFrame, nueva: pd.DataFrame, h: int, prevalencia: float) -> dict:
    """Diferencias nueva − base en las mismas filas, con IC por municipios y por bloques de 4 semanas."""
    b = base[base["h"] == h].set_index(["municipio_id", "semana"])
    n = nueva[nueva["h"] == h].set_index(["municipio_id", "semana"])
    comun = b.index.intersection(n.index)
    b, n = b.loc[comun], n.loc[comun]
    y = b["y"].values.astype(int)
    pb, pn = b["probabilidad"].values, n["probabilidad"].values
    ab, an = b["alerta"].values, n["alerta"].values

    def dif(idx):
        yy = y[idx]
        if yy.sum() == 0 or yy.sum() == len(yy):
            return {k: np.nan for k in ("d_precision", "d_sensibilidad", "d_mcc", "d_pr_auc", "d_auc", "d_brier", "d_falsas_por_100")}
        mb, mn = _binarias(yy, ab[idx]), _binarias(yy, an[idx])
        return {
            "d_precision": mn["precision"] - mb["precision"], "d_sensibilidad": mn["sensibilidad"] - mb["sensibilidad"],
            "d_mcc": mn["mcc"] - mb["mcc"],
            "d_pr_auc": average_precision_score(yy, pn[idx]) - average_precision_score(yy, pb[idx]),
            "d_auc": roc_auc_score(yy, pn[idx]) - roc_auc_score(yy, pb[idx]),
            "d_brier": float(np.mean((pn[idx] - yy) ** 2) - np.mean((pb[idx] - yy) ** 2)),
            "d_falsas_por_100": 100 * (mn["falsas"] - mb["falsas"]) / len(idx),
        }

    todo = np.arange(len(y))
    punto = dif(todo)
    mun = comun.get_level_values("municipio_id")
    bloques = (pd.DatetimeIndex(comun.get_level_values("semana")).dayofyear // 28).astype(int)
    return {
        "filas": int(len(y)), "brotes": int(y.sum()),
        "base": redondear(_binarias(y, ab)), "nueva": redondear(_binarias(y, an)),
        "diferencias": redondear(punto),
        "ic95_municipios": bootstrap(mun, dif),
        "ic95_bloques_4_semanas": bootstrap(bloques, dif),
    }


def desgloses(pred: pd.DataFrame, panel_meta: pd.DataFrame) -> dict:
    """Desempeño por estado, tipo de municipio y temporada (h = +14 días); n pequeño se marca."""
    d = pred[pred["h"] == 2].merge(panel_meta, on="municipio_id", how="left")
    d["temporada"] = np.where(pd.DatetimeIndex(d["semana"]).month.isin([6, 7, 8, 9, 10, 11]), "lluvias (jun–nov)", "secas (dic–may)")
    out = {}
    for col in ("estado", "tipo", "temporada"):
        out[col] = {}
        for k, g in d.groupby(col):
            m = _binarias(g["y"].values.astype(int), g["alerta"].values)
            m["n"] = int(len(g))
            m["brotes"] = int(g["y"].sum())
            m["pr_auc"] = float(average_precision_score(g["y"], g["probabilidad"])) if 0 < g["y"].sum() < len(g) else np.nan
            m["poco_fiable"] = bool(g["y"].sum() < 15)
            out[col][str(k)] = redondear(m)
    # Municipios con más falsas alarmas
    fa = d[(d["alerta"] == 1) & (d["y"] == 0)].groupby(["municipio_id", "nombre"]).size().sort_values(ascending=False)
    out["top_falsas"] = [{"municipio_id": i[0], "nombre": i[1], "falsas": int(v)} for i, v in fa.head(12).items()]
    return out


def curvas(pred: pd.DataFrame) -> dict:
    out = {}
    for h in HORIZONTES:
        d = pred[pred["h"] == h]
        y, p = d["y"].values.astype(int), d["probabilidad"].values
        if not 0 < y.sum() < len(y):
            continue
        pr, rc, _ = precision_recall_curve(y, p)
        paso = max(1, len(pr) // 60)
        orden = np.argsort(p)
        partes = np.array_split(orden, 10)
        out[str(h)] = {
            "pr": [[round(float(r), 4), round(float(q), 4)] for r, q in zip(rc[::paso], pr[::paso])],
            "confiabilidad": [{"p_media": round(float(p[i].mean()), 4), "observado": round(float(y[i].mean()), 4), "n": int(len(i))}
                              for i in partes if len(i)],
        }
    return out


def _figuras(curv: dict[str, dict]) -> list[str]:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    (SALIDA / "figuras").mkdir(parents=True, exist_ok=True)
    archivos = []
    for tipo in ("pr", "confiabilidad"):
        fig, ejes = plt.subplots(1, 4, figsize=(16, 4), sharey=(tipo == "pr"))
        for i, h in enumerate(HORIZONTES):
            ax = ejes[i]
            for nombre, c in curv.items():
                if str(h) not in c:
                    continue
                if tipo == "pr":
                    xy = np.array(c[str(h)]["pr"])
                    ax.plot(xy[:, 0], xy[:, 1], label=nombre)
                    ax.set_xlabel("sensibilidad (recall)")
                else:
                    pts = c[str(h)]["confiabilidad"]
                    ax.plot([q["p_media"] for q in pts], [q["observado"] for q in pts], "o-", label=nombre)
                    ax.plot([0, 1], [0, 1], color="#999", lw=0.8, ls="--")
                    tope = max(max(q["p_media"], q["observado"]) for cc in curv.values() if str(h) in cc
                               for q in cc[str(h)]["confiabilidad"]) * 1.15
                    ax.set_xlim(0, tope)
                    ax.set_ylim(0, tope)
                    ax.set_xlabel("probabilidad pronosticada (deciles)")
            ax.set_title(f"{'próximo mes' if h == 0 else '+' + str(DIAS[h]) + ' días'}")
            ax.grid(alpha=0.25)
        ejes[0].set_ylabel("precisión" if tipo == "pr" else "frecuencia observada")
        ejes[0].legend(fontsize=7)
        fig.suptitle(f"VigiVector 2025 — {'curvas precisión-sensibilidad' if tipo == 'pr' else 'curvas de calibración'}")
        fig.tight_layout()
        ruta = SALIDA / "figuras" / f"{tipo}_2025.png"
        fig.savefig(ruta, dpi=120)
        plt.close(fig)
        archivos.append(f"figuras/{ruta.name}")
    return archivos


def _meta_municipios() -> pd.DataFrame:
    from .auditoria import _tipo_municipio
    p = experimentos.panel_modo("tiempo_real")
    meta = p.groupby("municipio_id").agg(nombre=("nombre", "first")).reset_index()
    meta["estado"] = meta["municipio_id"].str[:2].map(config.ENTIDADES)
    meta["tipo"] = meta["municipio_id"].map(_tipo_municipio(p))
    return meta


def ejecutar() -> dict:
    sel = json.loads((SALIDA / "seleccion.json").read_text())
    cong = sel["congelada"]
    # Configuraciones por fase (todas fijadas antes de mirar 2025)
    base = Configuracion(id="final_baseline_v020", escenario="v020")
    fases = {
        "baseline_v020": base,
        "mejor_definicion": Configuracion(id="final_definicion", definicion=sel["definiciones"]["eleccion"], escenario="A"),
        "mejores_variables": Configuracion(id="final_variables", definicion=cong["definicion"], grupos=sel["variables"]["grupos"], escenario="A"),
        "nowcasting": Configuracion(id="final_nowcasting", definicion=cong["definicion"], grupos=sel["variables"]["grupos"],
                                    casos_modo=sel["nowcasting"]["eleccion"], escenario="A"),
        "v030_final": _cfg(cong, id="final_v030"),
    }
    # Mejor algoritmo individual y mejor ensamble según desarrollo (pueden coincidir con la final)
    pr = sel["modelos"]["pr_auc"]
    mejor_ind = max((k for k in pr if not k.startswith("ensamble")), key=lambda k: pr[k])
    mejor_ens = max((k for k in pr if k.startswith("ensamble")), key=lambda k: pr[k])
    reg_ind = json.loads((SALIDA / "experimentos" / f"v030_model_{mejor_ind}.json").read_text())["configuracion"] \
        if not mejor_ind.startswith("xgb_v3") else json.loads((SALIDA / "experimentos" / f"v030_model_{mejor_ind}.json").read_text())["configuracion"]
    reg_ens = json.loads((SALIDA / "experimentos" / f"v030_ensemble_{mejor_ens.split('_')[1]}.json").read_text())["configuracion"]
    fases["mejor_algoritmo"] = _cfg(reg_ind, id="final_algoritmo", calibracion=cong["calibracion"])
    fases["mejor_ensamble"] = _cfg(reg_ens, id="final_ensamble", calibracion=cong["calibracion"])
    regs = {k: correr(c, anios=(2025,), guardar_pred=k in ("baseline_v020", "v030_final")) for k, c in fases.items()}
    experimentos.tabla(list(regs.values()), "final_2025")

    pb, pf = _pred("final_baseline_v020"), _pred("final_v030")
    prev = {h: float(regs["baseline_v020"]["resultados"]["2025"][str(h)]["prevalencia"]) for h in HORIZONTES}
    comp = {str(h): comparacion_pareada(pb, pf, h, prev[h]) for h in HORIZONTES}
    meta = _meta_municipios()
    curv = {"0.2 (baseline)": curvas(pb), "0.3": curvas(pf)}
    salida = {
        "tabla": {k: {"configuracion": r["configuracion"], "resultados": r["resultados"]["2025"]} for k, r in regs.items()},
        "comparacion_pareada": comp,
        "desgloses": {"baseline_v020": desgloses(pb, meta), "v030_final": desgloses(pf, meta)},
        "curvas": curv, "figuras": _figuras(curv),
    }
    # Prospectivo 2026: entrenamiento <= 2024, calibración 2025; solo ventanas con >= 7 semanas de antigüedad
    pro = {}
    for k in ("baseline_v020", "v030_final"):
        c = fases[k]
        pro[k] = correr(_cfg({**c.__dict__}, id=f"prospectivo_2026_{k}"), anios=(2026,))["resultados"].get("2026")
    salida["prospectivo_2026"] = pro
    (SALIDA / "final_2025.json").write_text(json.dumps(salida, indent=1, ensure_ascii=False, default=str))
    return salida
