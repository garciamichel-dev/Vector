"""Modelo XGBoost por horizonte + backtesting honesto.

Esquema de validación (sin fuga de información):
  entrenamiento: semanas objetivo de 2020 a ANIO_CALIBRACION-1
  calibración:   semanas objetivo de ANIO_CALIBRACION (isotónica sobre las probabilidades)
  prueba:        semanas objetivo de ANIO_PRUEBA (el modelo nunca las vio)
  2026:          validación en vivo (se reporta aparte; los datos más recientes están incompletos)

El IRV (0-100) es una escala de riesgo anclada a puntos de operación medidos en el año de
calibración (los brotes de ese año que el modelo habría detectado):
  IRV 25 (amarillo, vigilancia)  → umbral que detecta el 95 % de las semanas de brote
  IRV 50 (naranja, precaución)   → umbral que detecta el 80 %  ← "alerta" en el backtesting
  IRV 70 (rojo, alerta)          → umbral que detecta el 50 % (los casos más claros)
Así los colores significan lo mismo cada año, aunque cambie la proporción de brotes.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import r2_score, roc_auc_score

from . import config, estadistica
from .panel import GRUPOS, HORIZONTES, OPCIONES, VARIABLES, construir, etiquetar

log = logging.getLogger("vigivector.modelo")

PARAMS_CLF = dict(n_estimators=400, max_depth=4, learning_rate=0.04, subsample=0.8, colsample_bytree=0.8,
                  min_child_weight=5, reg_lambda=2.0, eval_metric="logloss", tree_method="hist", n_jobs=4)
# El pronóstico de casos predice el CAMBIO respecto al nivel reciente (media de las 4 semanas con datos
# completos), no el número absoluto: así no "recuerda" la magnitud de la epidemia de 2023.
PARAMS_REG = dict(n_estimators=300, max_depth=2, learning_rate=0.03, subsample=0.8, colsample_bytree=0.8,
                  min_child_weight=20, reg_lambda=5.0, objective="reg:squarederror", tree_method="hist", n_jobs=4)
SENSIBILIDAD_ANCLAS = {25: 0.95, 50: 0.80, 70: 0.50}
IRV_MAX_SIN_CASOS = 49  # amarillo
UMBRAL_ALERTA = 50  # IRV >= 50 (naranja o rojo) se considera alerta emitida


def nivel_reciente(X: pd.DataFrame) -> np.ndarray:
    """Casos semanales promedio de las 4 semanas con datos completos (rezago 2)."""
    return (np.expm1(X["casos_4s_log"]) / 4).fillna(0).values


@dataclass
class ModeloHorizonte:
    h: int
    clf: xgb.XGBClassifier
    anclas: np.ndarray   # probabilidades que corresponden a IRV 0, 25, 50, 70, 100
    reg: xgb.XGBRegressor
    # Opcional: anclas calibradas por entidad (cada estado con su propia proporción de brotes)
    anclas_ent: dict[str, np.ndarray] | None = None
    # Probabilidad calibrada (regresión isotónica en el año de calibración) y prevalencia de entrenamiento
    iso: IsotonicRegression | None = None
    prevalencia: float = float("nan")

    def probabilidad(self, X: pd.DataFrame) -> np.ndarray:
        """Probabilidad de brote calibrada (0-1); se usa para Brier y la curva de confiabilidad."""
        prob = self.clf.predict_proba(X[VARIABLES])[:, 1]
        return self.iso.predict(prob) if self.iso is not None else prob

    def irv(self, X: pd.DataFrame) -> np.ndarray:
        prob = self.clf.predict_proba(X[VARIABLES])[:, 1]
        if self.anclas_ent:
            ent = X["municipio_id"].str[:2].values
            irv = np.interp(prob, self.anclas, [0, 25, 50, 70, 100])
            for e, a in self.anclas_ent.items():
                sel = ent == e
                irv[sel] = np.interp(prob[sel], a, [0, 25, 50, 70, 100])
        else:
            irv = np.interp(prob, self.anclas, [0, 25, 50, 70, 100])
        # Sin casos en las 4 semanas con datos más recientes no se emite alerta: como máximo vigilancia
        sin_casos = (X["casos_4s_log"] == 0).values
        return np.where(sin_casos, np.minimum(irv, IRV_MAX_SIN_CASOS), irv)

    def casos(self, X: pd.DataFrame) -> np.ndarray:
        return np.clip(np.expm1(np.log1p(nivel_reciente(X)) + self.reg.predict(X[VARIABLES])), 0, None)

    def componentes(self, X: pd.DataFrame) -> pd.DataFrame:
        """Aporte de cada grupo (clima, casos, estructura) en escala 0-100 (50 = neutro)."""
        contrib = self.clf.get_booster().predict(xgb.DMatrix(X[VARIABLES]), pred_contribs=True)[:, :-1]
        out = {}
        for grupo, cols in GRUPOS.items():
            idx = [VARIABLES.index(c) for c in cols]
            out[grupo] = 100 / (1 + np.exp(-contrib[:, idx].sum(axis=1)))
        return pd.DataFrame(out, index=X.index).round(0)


def _ajustar(df: pd.DataFrame, h: int, calib: pd.DataFrame) -> ModeloHorizonte:
    y = df[f"y_h{h}"]
    pos = max(1.0, (y == 0).sum() / max(1, (y == 1).sum()))
    clf = xgb.XGBClassifier(**PARAMS_CLF, scale_pos_weight=min(pos, 20))
    clf.fit(df[VARIABLES], y)
    # Puntos de operación: percentiles de la probabilidad entre las semanas de brote del año de calibración
    p_pos = clf.predict_proba(calib.loc[calib[f"y_h{h}"] == 1, VARIABLES])[:, 1]
    if len(p_pos) < 5:  # sin brotes suficientes para calibrar: usar los de entrenamiento
        p_pos = clf.predict_proba(df.loc[y == 1, VARIABLES])[:, 1]
    anclas = _anclas(p_pos)
    anclas_ent = None
    if "anclas_entidad" in OPCIONES:
        anclas_ent = {}
        for e in sorted(set(calib["municipio_id"].str[:2])):
            pos = calib[(calib[f"y_h{h}"] == 1) & (calib["municipio_id"].str[:2] == e)]
            if len(pos) >= 15:  # con pocos brotes en el año de calibración se usan las anclas generales
                anclas_ent[e] = _anclas(clf.predict_proba(pos[VARIABLES])[:, 1])
    iso = None
    if 0 < calib[f"y_h{h}"].sum() < len(calib):
        iso = IsotonicRegression(y_min=0.0, y_max=1.0, out_of_bounds="clip")
        iso.fit(clf.predict_proba(calib[VARIABLES])[:, 1], calib[f"y_h{h}"].values)
    reg = xgb.XGBRegressor(**PARAMS_REG)
    con_casos = df[f"casos_h{h}"].notna() & df["casos_4s_log"].notna()
    d = df[con_casos]
    reg.fit(d[VARIABLES], np.log1p(d[f"casos_h{h}"]) - np.log1p(nivel_reciente(d)))
    return ModeloHorizonte(h, clf, anclas, reg, anclas_ent, iso, float(y.mean()))


def _anclas(p_pos: np.ndarray) -> np.ndarray:
    a = [np.quantile(p_pos, 1 - SENSIBILIDAD_ANCLAS[k]) for k in (25, 50, 70)]
    anclas = [0.0]
    for v in a:
        anclas.append(max(v, anclas[-1] + 1e-6))
    anclas.append(max(1.0, anclas[-1] + 1e-6))
    return np.array(anclas)


def _anio_objetivo(p: pd.DataFrame, h: int) -> pd.Series:
    return (p["semana"] + pd.Timedelta(weeks=h)).dt.year


def entrenar(p: pd.DataFrame, anio_calib: int, incluir_posteriores: bool = False) -> dict[int, ModeloHorizonte]:
    """Entrena con los años previos a anio_calib (y, para el modelo vigente, también los posteriores)."""
    modelos = {}
    for h in HORIZONTES:
        anio = _anio_objetivo(p, h)
        ok = p[f"y_h{h}"].notna() & p["inc_l4"].notna()
        en_entrenamiento = (anio != anio_calib) if incluir_posteriores else (anio < anio_calib)
        ent, cal = p[ok & en_entrenamiento], p[ok & (anio == anio_calib)]
        modelos[h] = _ajustar(ent, h, cal)
        log.info("h=%d: entrenamiento %d filas (%d brotes), calibración %d filas", h, len(ent),
                 int(ent[f"y_h{h}"].sum()), len(cal))
    return modelos


def _inicios_brote(df: pd.DataFrame) -> pd.DataFrame:
    """Semanas donde inicia un brote (brote ahora y no en las 2 semanas previas)."""
    df = df.sort_values(["municipio_id", "semana"])
    g = df.groupby("municipio_id")["brote"]
    previo = g.shift(1).fillna(0) + g.shift(2).fillna(0)
    return df[(df["brote"] == 1) & (previo == 0)][["municipio_id", "semana"]]


def _alerta_canal(sel: pd.DataFrame, canal: pd.DataFrame) -> np.ndarray:
    """Canal endémico: alerta si los casos conocidos de la semana t-2 superan el cuartil 3 histórico."""
    w = sel["semana"] - pd.Timedelta(weeks=2)
    clave = pd.DataFrame({"municipio_id": sel["grupo_casos"].values if "grupo_casos" in sel else sel["municipio_id"].values,
                          "anio": w.dt.year.values, "sem": ((w.dt.dayofyear - 1) // 7 + 1).clip(upper=52).values})
    q3 = clave.merge(canal, on=["municipio_id", "anio", "sem"], how="left")["q3"].values
    casos_l2 = sel["casos_rt_l2"].values if "casos_rt_l2" in sel else np.full(len(sel), np.nan)
    casos_l2 = np.where(np.isnan(casos_l2), (sel["inc_l2"] * sel["pob_inc"].clip(lower=100) / 1e5).values, casos_l2)
    return (casos_l2 > np.nan_to_num(q3, nan=np.inf)) & (casos_l2 >= 1)


def evaluar(p: pd.DataFrame, modelos: dict[int, ModeloHorizonte], anio: int, ic: bool = True) -> dict:
    res = {"anio": anio, "horizontes": {}}
    canal = estadistica.canal_endemico(p.loc[~p.get("es_combinado_nuevo", pd.Series(False, index=p.index)),
                                             ["municipio_id", "semana", "casos"]])
    for h, m in modelos.items():
        sel = p[(_anio_objetivo(p, h) == anio) & p[f"y_h{h}"].notna() & p["inc_l4"].notna()]
        y = sel[f"y_h{h}"].values
        real_casos = sel[f"casos_h{h}"]
        irv = m.irv(sel)
        prob = m.probabilidad(sel)
        alerta = irv >= UMBRAL_ALERTA
        # Línea base ingenua: "habrá brote si la última semana con datos completos (t-2) ya era brote"
        base = (sel["inc_l2"] * sel["pob_inc"].clip(lower=100) / 1e5 >= sel["umbral_brote"]).values
        tp, fn = int((alerta & (y == 1)).sum()), int((~alerta & (y == 1)).sum())
        fp, tn = int((alerta & (y == 0)).sum()), int((~alerta & (y == 0)).sum())
        btp, bfn = int((base & (y == 1)).sum()), int((~base & (y == 1)).sum())
        bfp, btn = int((base & (y == 0)).sum()), int((~base & (y == 0)).sum())
        pred = m.casos(sel)
        rojo = irv >= 70
        bin_m = estadistica.binarias(y, alerta)
        bin_c = estadistica.binarias(y, _alerta_canal(sel, canal))
        br = estadistica.brier(y, prob, referencia=m.prevalencia)
        res["horizontes"][str(h)] = {
            "dias": 7 * h,
            "rojo_sensibilidad": round(int((rojo & (y == 1)).sum()) / max(1, int(y.sum())), 3),
            "rojo_precision": round(int((rojo & (y == 1)).sum()) / max(1, int(rojo.sum())), 3),
            "filas": int(len(sel)),
            "semanas_brote": int(y.sum()),
            "auc": round(float(roc_auc_score(y, irv)), 3) if 0 < y.sum() < len(y) else None,
            "sensibilidad": round(tp / max(1, tp + fn), 3),
            "especificidad": round(tn / max(1, tn + fp), 3),
            "precision": round(tp / max(1, tp + fp), 3),
            "vpn": estadistica.redondear(bin_m)["vpn"],
            "f1": estadistica.redondear(bin_m)["f1"],
            "mcc": estadistica.redondear(bin_m)["mcc"],
            "vp": tp, "fp": fp, "fn": fn, "vn": tn,
            "brier": round(br["brier"], 4),
            "brier_referencia": round(br["brier_referencia"], 4),
            "brier_skill": round(br["brier_skill"], 3) if br["brier_skill"] == br["brier_skill"] else None,
            "confiabilidad": estadistica.confiabilidad(y, prob),
            "base_sensibilidad": round(btp / max(1, btp + bfn), 3),
            "base_especificidad": round(btn / max(1, btn + bfp), 3),
            "base_precision": round(btp / max(1, btp + bfp), 3),
            "canal_sensibilidad": estadistica.redondear(bin_c)["sensibilidad"],
            "canal_precision": estadistica.redondear(bin_c)["precision"],
            "canal_especificidad": estadistica.redondear(bin_c)["especificidad"],
            "canal_f1": estadistica.redondear(bin_c)["f1"],
            "canal_mcc": estadistica.redondear(bin_c)["mcc"],
            "r2_log_casos": round(float(r2_score(np.log1p(real_casos.fillna(0)), np.log1p(pred))), 3),
            "r2_casos_merida": None,
            "casos_en_tiempo_real": round(float(sel["casos_en_tiempo_real"].mean()), 3)
            if "casos_en_tiempo_real" in sel else 0.0,
        }
        if ic and 0 < y.sum() < len(y):
            def metr(a):
                b = estadistica.binarias(a["y"], a["irv"] >= UMBRAL_ALERTA)
                return {"sensibilidad": b["sensibilidad"], "precision": b["precision"],
                        "especificidad": b["especificidad"], "f1": b["f1"], "mcc": b["mcc"],
                        "auc": estadistica.auc(a["y"], a["irv"]),
                        "brier_skill": estadistica.brier(a["y"], a["p"], m.prevalencia)["brier_skill"]}
            res["horizontes"][str(h)]["ic95"] = estadistica.bootstrap(
                sel["municipio_id"].values, {"y": y, "irv": irv, "p": prob}, metr)
        mer = sel["municipio_id"] == config.MUNICIPIO_PILOTO
        if mer.sum() > 10:
            ok = mer & real_casos.notna()
            res["horizontes"][str(h)]["r2_casos_merida"] = round(float(r2_score(real_casos[ok], pred[ok.values])), 3)

    # Anticipación: ¿se alertó 14-21 días antes del inicio de cada brote?
    inicios = _inicios_brote(p[p["semana"].dt.year == anio])
    clave = p.set_index(["municipio_id", "semana"])
    anticipados, adelantos = 0, []
    for _, r in inicios.iterrows():
        mejor = None
        # (modelo, semanas antes del inicio): +21 d, próximo mes con 3 semanas, +14 d, próximo mes con 2 semanas
        for h, antes in ((3, 3), (0, 3), (2, 2), (0, 2)):
            t = r["semana"] - pd.Timedelta(weeks=antes)
            if (r["municipio_id"], t) in clave.index:
                fila = clave.loc[[(r["municipio_id"], t)]].reset_index()
                if fila["inc_l4"].notna().all() and modelos[h].irv(fila)[0] >= UMBRAL_ALERTA:
                    mejor = 7 * antes
                    break
        if mejor:
            anticipados += 1
            adelantos.append(mejor)
    res["brotes"] = {
        "inicios": int(len(inicios)),
        "anticipados_14_21_dias": anticipados,
        "porcentaje_anticipado": round(100 * anticipados / max(1, len(inicios)), 1),
        "adelanto_mediano_dias": float(np.median(adelantos)) if adelantos else None,
    }
    return res


def importancias(modelos: dict[int, ModeloHorizonte]) -> dict:
    out = {}
    for h, m in modelos.items():
        imp = m.clf.get_booster().get_score(importance_type="gain")
        tot = sum(imp.values()) or 1
        out[str(h)] = {g: round(100 * sum(imp.get(c, 0) for c in cols) / tot, 1) for g, cols in GRUPOS.items()}
    return out


def _graficas(p: pd.DataFrame, modelos: dict[int, ModeloHorizonte], anio: int) -> list[str]:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    archivos = []
    sel = p[(p["semana"].dt.year >= anio - 1) & p["inc_l4"].notna()].copy()
    h = 2
    sel["irv_h2"] = modelos[h].irv(sel)
    sel["pred_h2"] = modelos[h].casos(sel)
    sel["semana_obj"] = sel["semana"] + pd.Timedelta(weeks=h)
    for nombre, filtro in (("merida", sel["municipio_id"] == config.MUNICIPIO_PILOTO), ("peninsula", slice(None))):
        d = sel[filtro] if nombre == "merida" else sel
        s = d.groupby("semana_obj").agg(real=(f"casos_h{h}", lambda x: x.sum(min_count=1)),
                                        pred=("pred_h2", "sum"), irv=("irv_h2", "mean"))
        fig, ax = plt.subplots(figsize=(11, 4.2))
        ax.plot(s.index, s["real"], color="#D7263D", lw=2, label="Casos reales (DGE)")
        ax.plot(s.index, s["pred"], color="#0E5A6B", lw=2, ls="--", label="Pronóstico hecho 14 días antes")
        ax.axvspan(pd.Timestamp(f"{anio}-01-01"), pd.Timestamp(f"{anio}-12-31"), color="#F2C230", alpha=0.12,
                   label=f"{anio}: periodo de prueba (no visto en entrenamiento)")
        ax.set_title(f"VigiVector — backtesting {'Mérida' if nombre == 'merida' else 'Península de Yucatán'}")
        ax.set_ylabel("casos por semana")
        ax.legend(loc="upper left", fontsize=8)
        ax.grid(alpha=0.25)
        fig.tight_layout()
        ruta = config.REPORTES / f"backtesting_{nombre}.png"
        fig.savefig(ruta, dpi=130)
        plt.close(fig)
        archivos.append(ruta.name)
    return archivos


def _reporte_md(m: dict) -> str:
    t = m["prueba"]
    lineas = [
        f"# VigiVector — Backtesting {t['anio']}",
        "",
        f"Generado: {m['generado_en']}. Región de entrenamiento: Península de Yucatán ({m['municipios']} municipios).",
        f"Entrenamiento: semanas de {config.ANIO_INICIO} a {config.ANIO_CALIBRACION - 1}; calibración: {config.ANIO_CALIBRACION}; "
        f"prueba: {t['anio']} (datos que el modelo nunca vio).",
        "",
        "**Brote** = semana en que un municipio alcanza al menos max(3, percentil 90 de sus casos semanales históricos). "
        f"**Alerta** = IRV ≥ {UMBRAL_ALERTA} (naranja); **roja** = IRV ≥ 70. Sin casos en las 4 semanas con datos más recientes "
        "no se emite alerta (máximo amarillo). Las variables de casos usan rezago de 2 semanas para simular el retraso real de notificación.",
        "",
        "**Qué cuenta como acierto:** *hoy* = brote en algún momento del próximo mes (7 a 28 días); "
        "*+7, +14 y +21 días* = brote en esa semana con tolerancia de ±7 días.",
        "",
        "| Horizonte | Brotes detectados (naranja) | Alertas naranja que aciertan | Brotes detectados (roja) | Alertas rojas que aciertan | Especificidad | AUC | Línea base: detecta / acierta |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for h, r in t["horizontes"].items():
        lineas.append(f"| {'hoy (próximo mes)' if r['dias'] == 0 else '+' + str(r['dias']) + ' días'} | {r['sensibilidad']:.0%} | "
                      f"{r['precision']:.0%} | {r['rojo_sensibilidad']:.0%} | {r['rojo_precision']:.0%} | "
                      f"{r['especificidad']:.0%} | {r['auc']} | {r['base_sensibilidad']:.0%} / {r['base_precision']:.0%} |")
    b = t["brotes"]
    lineas += [
        "",
        f"**Anticipación:** de {b['inicios']} inicios de brote en {t['anio']}, el modelo emitió alerta 14–21 días antes en "
        f"{b['anticipados_14_21_dias']} ({b['porcentaje_anticipado']}%).",
        "",
        "**Pronóstico de casos:** R² de log(casos) a +14 días = "
        f"{t['horizontes']['2']['r2_log_casos']}; en Mérida, R² = {t['horizontes']['2']['r2_casos_merida']}. "
        "El modelo de casos pronostica el cambio respecto al nivel de las últimas 4 semanas con datos completos, "
        "para no repetir la magnitud de la epidemia de 2023.",
        "",
        "La *línea base* supone que habrá brote si la última semana con datos completos ya era de brote; "
        "sirve para medir cuánto aporta el modelo frente a una regla simple.",
        "",
        "**Peso de cada grupo de variables (ganancia, horizonte +14 días):** "
        + ", ".join(f"{g} {v}%" for g, v in m["importancia"]["2"].items()),
        "",
    ]
    if m.get("en_vivo"):
        v = m["en_vivo"]["horizontes"].get("2", {})
        lineas += [f"**{m['en_vivo']['anio']} en vivo (+14 días, preliminar):** sensibilidad {v.get('sensibilidad', 0):.0%}, "
                   f"precisión {v.get('precision', 0):.0%}, AUC {v.get('auc')}. Las últimas semanas aún pueden cambiar por notificación tardía.", ""]
    lineas += [f"![Mérida]({m['graficas'][0]})", "", f"![Península]({m['graficas'][1]})", ""]
    return "\n".join(lineas)


def entrenar_y_evaluar() -> dict:
    p = etiquetar(construir(), hasta_anio=config.ANIO_CALIBRACION)
    modelos = entrenar(p, config.ANIO_CALIBRACION)
    hoy = pd.Timestamp.today()
    metricas = {
        "generado_en": hoy.isoformat(timespec="seconds"),
        "municipios": int(p["municipio_id"].nunique()),
        "prueba": evaluar(p, modelos, config.ANIO_PRUEBA),
        "importancia": importancias(modelos),
    }
    # 2026 en vivo: solo semanas con al menos 4 semanas de antigüedad (notificación más completa)
    vivo = p[p["semana"] <= hoy - pd.Timedelta(weeks=7)]
    if (vivo["semana"].dt.year == hoy.year).any():
        try:
            metricas["en_vivo"] = evaluar(vivo, modelos, hoy.year)
        except Exception as e:  # pocos datos aún
            log.warning("Evaluación en vivo no disponible: %s", e)
    metricas["graficas"] = _graficas(p, modelos, config.ANIO_PRUEBA)
    (config.REPORTES / "metricas.json").write_text(json.dumps(metricas, indent=2, ensure_ascii=False))
    (config.REPORTES / "BACKTESTING.md").write_text(_reporte_md(metricas))
    log.info("Backtesting %s: %s", config.ANIO_PRUEBA, json.dumps(metricas["prueba"], ensure_ascii=False))
    return metricas
