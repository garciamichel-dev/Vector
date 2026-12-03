"""Validación del riesgo por colonia (AGEB) con casos reales por colonia.

No hay casos públicos por colonia. Si los Servicios de Salud comparten un conteo (aunque sea
anonimizado), colóquelo en pipeline/data/manual/casos_colonia.csv con el formato de
PLANTILLA_casos_colonia.csv:

    ageb_id   clave de 13 caracteres del INEGI (entidad+municipio+localidad+AGEB), p. ej. 3105000010015
    semana    domingo de la semana epidemiológica (AAAA-MM-DD)
    casos     casos de esa semana con residencia en el AGEB

Este módulo compara, dentro de cada municipio, el IRV por AGEB que emitió el sistema (archivo
prospectivo de colonias; si no hay, el ajuste estructural vigente) con la incidencia observada:
  - correlación de Spearman entre el IRV medio del periodo y la incidencia acumulada por 1 000 hab.;
  - AUC: ¿el IRV ordena mejor a las AGEB del cuartil más alto de incidencia?
  - tasa de incidencia por quintil de IRV (gradiente esperado: sube con el IRV).

Salida: reports/validacion_colonias.json y public/data/v1/metodologia/validacion_colonias.json
"""
from __future__ import annotations

import json
import logging

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

from . import config

log = logging.getLogger("vigivector.validacion_colonias")

ENTRADA = config.RAIZ_PIPELINE / "data" / "manual" / "casos_colonia.csv"


def _spearman(a: pd.Series, b: pd.Series) -> float:
    return float(a.rank().corr(b.rank())) if len(a) > 3 else float("nan")


def ejecutar() -> dict | None:
    if not ENTRADA.exists():
        log.info("Sin %s: la validación por colonia queda pendiente de datos", ENTRADA.name)
        return None
    casos = pd.read_csv(ENTRADA, dtype={"ageb_id": str}, parse_dates=["semana"])
    casos["ageb_id"] = casos["ageb_id"].str.upper().str.zfill(13)
    censo = pd.read_csv(config.PROCESADOS / "censo_agebs.csv", dtype={"id": str}).drop_duplicates("id")
    pob = censo.set_index("id")["poblacion"]
    inicio, fin = casos["semana"].min(), casos["semana"].max()

    # IRV emitido por AGEB en ese periodo (registro prospectivo); si no existe, el ajuste vigente
    hist = config.RAIZ_PIPELINE / "historico" / "prospectivo" / "colonias"
    partes = []
    for a in sorted(hist.glob("*/*.csv.gz")):
        d = pd.read_csv(a, dtype={"ageb_id": str, "municipio_id": str}, parse_dates=["semana_referencia"])
        partes.append(d[(d["horizonte"] == 0) & d["semana_referencia"].between(inicio, fin)])
    if partes:
        irv = pd.concat(partes).groupby("ageb_id")["irv_ageb"].mean().rename("irv")
        fuente_irv = "prospectivo"
    else:
        aj = pd.read_csv(config.RAIZ_PIPELINE / "historico" / "colonias_ajustes.csv", dtype={"ageb_id": str})
        irv = aj.set_index("ageb_id")["ajuste_irv"].rename("irv")
        fuente_irv = "ajuste_estructural"

    tot = casos.groupby("ageb_id")["casos"].sum().rename("casos").to_frame()
    tot["poblacion"] = tot.index.map(pob)
    tot = tot.join(irv, how="inner").dropna(subset=["poblacion"])
    tot = tot[tot["poblacion"] > 0]
    tot["incidencia_1000"] = tot["casos"] / tot["poblacion"] * 1000
    tot["municipio_id"] = tot.index.str[:5]
    if len(tot) < 10:
        log.warning("Validación por colonia: solo %d AGEB con datos y población", len(tot))
        return None

    por_mun = {}
    for mid, g in tot.groupby("municipio_id"):
        if len(g) < 8:
            continue
        alto = (g["incidencia_1000"] >= g["incidencia_1000"].quantile(0.75)).astype(int)
        por_mun[mid] = {
            "agebs": int(len(g)),
            "spearman": round(_spearman(g["irv"], g["incidencia_1000"]), 3),
            "auc_cuartil_alto": round(float(roc_auc_score(alto, g["irv"])), 3) if 0 < alto.sum() < len(alto) else None,
        }
    tot["quintil_irv"] = tot.groupby("municipio_id")["irv"].transform(
        lambda x: pd.qcut(x.rank(method="first"), 5, labels=False) + 1 if len(x) >= 5 else np.nan)
    grad = tot.dropna(subset=["quintil_irv"]).groupby("quintil_irv").agg(
        casos=("casos", "sum"), poblacion=("poblacion", "sum"))
    grad["incidencia_1000"] = (grad["casos"] / grad["poblacion"] * 1000).round(3)
    res = {
        "periodo": [str(inicio.date()), str(fin.date())],
        "fuente_irv": fuente_irv,
        "agebs": int(len(tot)),
        "spearman_global_dentro_de_municipio": round(float(np.nanmean([v["spearman"] for v in por_mun.values()])), 3)
        if por_mun else None,
        "por_municipio": por_mun,
        "incidencia_por_quintil_irv": {str(int(k)): v for k, v in grad["incidencia_1000"].items()},
    }
    (config.REPORTES / "validacion_colonias.json").write_text(json.dumps(res, indent=2, ensure_ascii=False))
    destino = config.SALIDA_WEB / "metodologia" / "validacion_colonias.json"
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(json.dumps(res, ensure_ascii=False))
    log.info("Validación por colonia: %d AGEB, Spearman medio %s", len(tot), res["spearman_global_dentro_de_municipio"])
    return res
