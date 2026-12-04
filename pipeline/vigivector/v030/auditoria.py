"""Auditoría del modelo 0.2: reproducción de métricas, falsas alarmas, retraso de notificación y variables.

Usa 2025 solo para DESCRIBIR el comportamiento del modelo vigente (no para ajustar nada).
Salidas en reports/v030/: auditoria.json, falsos_positivos_2025.csv, retraso_notificacion.csv.
"""
from __future__ import annotations

import json
import logging

import numpy as np
import pandas as pd

from .. import config, modelo, panel
from . import datos
from .experimentos import SALIDA

log = logging.getLogger("vigivector.v030.auditoria")

CAMPOS = ["filas", "semanas_brote", "sensibilidad", "precision", "especificidad", "auc", "mcc", "vp", "fp", "fn", "vn",
          "brier", "brier_skill"]


def reproducir() -> tuple[dict, pd.DataFrame, dict]:
    """Reentrena el modelo 0.2 exactamente como el pipeline y compara con reports/metricas.json."""
    panel.configurar(["tiempo_real"], "tiempo_real")
    p = datos.construir_panel()
    pe = panel.etiquetar(p, hasta_anio=config.ANIO_CALIBRACION)
    modelos = modelo.entrenar(pe, config.ANIO_CALIBRACION)
    r25 = modelo.evaluar(pe, modelos, 2025, ic=True)
    publicado = json.loads((config.REPORTES / "metricas.json").read_text())
    # 2026 en vivo: mismo corte que el pipeline (semanas con >= 7 semanas de antigüedad el día del reporte)
    vivo = pe[pe["semana"] <= pd.Timestamp(publicado["generado_en"]) - pd.Timedelta(weeks=7)]
    r26 = modelo.evaluar(vivo, modelos, 2026, ic=False)
    comp = {}
    for nombre, r, pub in (("2025", r25, publicado["prueba"]), ("2026", r26, publicado.get("en_vivo", {}))):
        comp[nombre] = {}
        for h, v in r["horizontes"].items():
            pv = pub.get("horizontes", {}).get(h, {})
            comp[nombre][h] = {c: {"reproducido": v.get(c), "publicado": pv.get(c)} for c in CAMPOS}
            comp[nombre][h]["coincide"] = all(v.get(c) == pv.get(c) for c in CAMPOS)
            comp[nombre][h]["ic95"] = v.get("ic95")
        comp[nombre]["brotes"] = {"reproducido": r["brotes"], "publicado": pub.get("brotes")}
    return comp, pe, modelos


def _tipo_municipio(p: pd.DataFrame) -> pd.Series:
    """urbano (>= 100 mil hab.), turístico (hospedajes por mil hab. en el cuartil superior), rural (< 15 mil), intermedio."""
    hosp = p.groupby("municipio_id")["log_hospedajes_1000hab"].first()
    q75 = hosp.quantile(0.75)
    pob = p.groupby("municipio_id")["poblacion"].first()
    tipo = pd.Series("intermedio", index=pob.index)
    tipo[pob < 15000] = "rural"
    tipo[hosp >= q75] = "turistico"
    tipo[pob >= 100000] = "urbano"
    return tipo


def falsos_positivos(pe: pd.DataFrame, modelos: dict, h: int = 2, anio: int = 2025) -> tuple[pd.DataFrame, dict]:
    """Clasifica cada falsa alarma de 2025 (horizonte h) por su causa más probable.

    Jerarquía (la primera que aplica):
      1 desfase_temporal     hubo brote, pero fuera de la ventana (±3 semanas alrededor)
      2 cola_de_brote        el municipio venía de un brote (t-4..t-1) que ya terminó
      3 casi_brote           los casos en la ventana llegaron a >= 60 % del umbral (umbral exigente)
      4 sobreestimacion_nowcast  los casos corregidos de t-1 superaron 1.5× (y +2) a los definitivos
      5 aumento_estacional   los casos subieron en la ventana respecto a las 4 semanas previas, sin llegar al umbral
      6 sin_actividad        menos de 2 casos en la ventana: falsa alarma "pura"
    """
    m = modelos[h]
    sel = pe[((pe["semana"] + pd.Timedelta(weeks=h)).dt.year == anio) & pe[f"y_h{h}"].notna() & pe["inc_l4"].notna()].copy()
    sel["irv"] = m.irv(sel)
    sel["alerta"] = sel["irv"] >= modelo.UMBRAL_ALERTA
    y = sel[f"y_h{h}"]
    g = pe.groupby("municipio_id", sort=False)
    ven = panel.VENTANAS[h]
    max_ventana = pd.concat([g["casos"].shift(-k) for k in ven], axis=1).max(axis=1)
    brote_cerca = pd.concat([g["brote"].shift(-k) for k in range(min(ven) - 3, max(ven) + 4) if k not in ven], axis=1).max(axis=1)
    brote_antes = pd.concat([g["brote"].shift(k) for k in (1, 2, 3, 4)], axis=1).max(axis=1)
    previo_4 = pd.concat([g["casos"].shift(k) for k in (1, 2, 3, 4)], axis=1).mean(axis=1)
    final_l1 = g["casos"].shift(1)
    for nombre, serie in (("max_casos_ventana", max_ventana), ("brote_cerca", brote_cerca), ("brote_antes", brote_antes),
                          ("casos_previos_4s", previo_4), ("final_l1", final_l1)):
        sel[nombre] = serie.reindex(sel.index)
    sel["tipo"] = sel["municipio_id"].map(_tipo_municipio(pe))
    sel["estado"] = sel["municipio_id"].str[:2].map(config.ENTIDADES)
    sel["semana_epi"] = ((sel["semana"] + pd.Timedelta(weeks=h)).dt.dayofyear - 1) // 7 + 1
    fp = sel[sel["alerta"] & (y == 0)].copy()

    def causa(r):
        if r["brote_cerca"] == 1:
            return "desfase_temporal"
        if r["brote_antes"] == 1:
            return "cola_de_brote"
        if r["max_casos_ventana"] >= 0.6 * r["umbral_brote"]:
            return "casi_brote"
        if pd.notna(r["nc_casos_l1"]) and pd.notna(r["final_l1"]) and r["nc_casos_l1"] > 1.5 * r["final_l1"] + 2:
            return "sobreestimacion_nowcast"
        if r["max_casos_ventana"] >= 2 and r["max_casos_ventana"] > r["casos_previos_4s"]:
            return "aumento_estacional"
        return "sin_actividad"

    fp["causa"] = fp.apply(causa, axis=1)
    tot = len(fp)
    por_mun = fp.groupby(["municipio_id", "nombre"]).size().sort_values(ascending=False)
    # Concentración: ¿cuántos municipios explican la mitad de las falsas alarmas?
    acum = por_mun.cumsum() / max(1, tot)
    alertas_mun = sel.groupby("municipio_id")["alerta"].sum()
    resumen = {
        "horizonte_dias": {0: 28, 1: 7, 2: 14, 3: 21}[h],
        "falsas_alarmas": tot, "alertas": int(sel["alerta"].sum()), "aciertos": int((sel["alerta"] & (y == 1)).sum()),
        "por_causa": fp["causa"].value_counts().to_dict(),
        "por_causa_pct": (fp["causa"].value_counts(normalize=True) * 100).round(1).to_dict(),
        "municipios_con_falsas": int(por_mun.size),
        "municipios_que_explican_50pct": int((acum < 0.5).sum() + 1),
        "top_municipios": [{"municipio_id": i[0], "nombre": i[1], "falsas": int(v),
                            "alertas": int(alertas_mun.get(i[0], 0)),
                            "brotes_2025": int(sel.loc[sel["municipio_id"] == i[0], f"y_h{h}"].sum())}
                           for i, v in por_mun.head(15).items()],
        "por_estado": fp["estado"].value_counts().to_dict(),
        "tasa_falsas_por_estado": (fp["estado"].value_counts() / sel["estado"].value_counts() * 100).round(2).to_dict(),
        "por_tipo": fp["tipo"].value_counts().to_dict(),
        "tasa_falsas_por_tipo": (fp["tipo"].value_counts() / sel["tipo"].value_counts() * 100).round(2).to_dict(),
        "precision_por_tipo": {t: round(float(((d["alerta"]) & (d[f"y_h{h}"] == 1)).sum() / max(1, d["alerta"].sum())), 3)
                               for t, d in sel.groupby("tipo")},
        "por_trimestre": fp["semana"].dt.quarter.value_counts().sort_index().to_dict(),
        "umbral_minimo_3": {"falsas": int((fp["umbral_brote"] <= 3).sum()),
                            "pct": round(100 * float((fp["umbral_brote"] <= 3).mean()), 1)},
        "sin_casos_recientes_conocidos": int((fp["casos_4s_log"] == 0).sum()),
        "mediana_irv_falsas": float(fp["irv"].median()), "mediana_irv_aciertos": float(sel.loc[sel["alerta"] & (y == 1), "irv"].median()),
        "falsas_rojas_irv70": int((fp["irv"] >= 70).sum()),
    }
    cols = ["municipio_id", "nombre", "estado", "tipo", "semana", "semana_epi", "irv", "umbral_brote", "max_casos_ventana",
            "casos_previos_4s", "nc_casos_l1", "final_l1", "brote_cerca", "brote_antes", "causa"]
    return fp[cols].sort_values(["municipio_id", "semana"]), resumen


def retraso_notificacion() -> tuple[pd.DataFrame, dict]:
    """Compara lo publicado d semanas después con lo definitivo (sin topar en 1): ¿se justifica el rezago de 2 semanas?"""
    c = pd.read_csv(config.PROCESADOS / "cortes_dge.csv.gz", dtype={"municipio_id": str}, parse_dates=["corte", "semana"])
    c["d"] = (c["corte"] - c["semana"]).dt.days // 7
    # Definitivo = base anual final de la DGE (la misma con la que se construyen las etiquetas)
    fin = pd.read_csv(config.PROCESADOS / "casos_semanales.csv", dtype={"municipio_id": str}, parse_dates=["semana"])
    fin = fin.set_index(["municipio_id", "semana"])["casos"].rename("final")
    c = c.groupby(["corte", "municipio_id", "semana", "d"])["casos"].max().reset_index()   # una fila por corte
    c = c.join(fin, on=["municipio_id", "semana"])
    c["final"] = c["final"].fillna(0)   # sin fila en la base definitiva = 0 casos
    c = c[c["semana"] <= fin.index.get_level_values("semana").max() - pd.Timedelta(weeks=12)]
    c["entidad"] = c["municipio_id"].str[:2]
    c["anio"] = c["semana"].dt.year
    agg = c[c["d"].between(0, 8)].groupby(["anio", "entidad", "d"]).agg(publicado=("casos", "sum"), definitivo=("final", "sum")).reset_index()
    agg["razon_publicado_definitivo"] = (agg["publicado"] / agg["definitivo"]).round(3)
    tot = c[c["d"].between(0, 8)].groupby("d").agg(publicado=("casos", "sum"), definitivo=("final", "sum"))
    tot["razon"] = (tot["publicado"] / tot["definitivo"]).round(3)
    # Error del nowcast por municipio-semana en el momento de decidir (k = 0, 1, 2)
    p = datos.construir_panel()
    S = datos._matriz_casos(p)
    g = p.groupby("municipio_id", sort=False)["casos"]
    err = {}
    for k in (0, 1, 2):
        real = g.shift(k).values
        est = S[:, k]
        ok = np.isfinite(real) & np.isfinite(est) & (p["semana"].dt.year >= 2024).values
        err[f"k{k}"] = {"n": int(ok.sum()), "error_absoluto_medio": round(float(np.mean(np.abs(est[ok] - real[ok]))), 3),
                        "sesgo_medio": round(float(np.mean(est[ok] - real[ok])), 3),
                        "correlacion": round(float(np.corrcoef(est[ok], real[ok])[0, 1]), 3),
                        "sobreestima_x1_5": round(float(np.mean(est[ok] > 1.5 * real[ok] + 2)), 4),
                        "subestima_x0_67": round(float(np.mean(est[ok] < 0.67 * real[ok] - 2)), 4)}
    return agg, {"razon_por_retraso": tot["razon"].to_dict(), "error_nowcast_2024_2026": err}


def importancia(modelos: dict, pe: pd.DataFrame) -> dict:
    out = {}
    for h, m in modelos.items():
        imp = m.clf.get_booster().get_score(importance_type="gain")
        tot = sum(imp.values()) or 1
        out[str(h)] = {k: round(100 * v / tot, 1) for k, v in sorted(imp.items(), key=lambda kv: -kv[1])}
    # Redundancia: pares de variables con |correlación de Spearman| >= 0.9 (filas de entrenamiento)
    X = pe.loc[pe["semana"].dt.year <= 2023, panel.VARIABLES]
    cor = X.rank().corr()
    pares = [(a, b, round(float(cor.loc[a, b]), 3)) for i, a in enumerate(cor.columns) for b in cor.columns[i + 1:]
             if abs(cor.loc[a, b]) >= 0.9]
    return {"ganancia_pct": out, "pares_redundantes": pares}


def ejecutar() -> dict:
    SALIDA.mkdir(parents=True, exist_ok=True)
    comp, pe, modelos = reproducir()
    fp_tab, fp_res = falsos_positivos(pe, modelos, h=2)
    fp_tab.to_csv(SALIDA / "falsos_positivos_2025_h14.csv", index=False)
    fp_otros = {str(h): falsos_positivos(pe, modelos, h=h)[1] for h in (0, 1, 3)}
    agg, ret = retraso_notificacion()
    agg.to_csv(SALIDA / "retraso_notificacion.csv", index=False)
    salida = {"reproduccion": comp, "falsos_positivos_h14": fp_res, "falsos_positivos_otros": fp_otros,
              "retraso": ret, "importancia": importancia(modelos, pe)}
    (SALIDA / "auditoria.json").write_text(json.dumps(salida, indent=1, ensure_ascii=False, default=str))
    return salida
