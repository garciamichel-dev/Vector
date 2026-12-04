"""Construcción del panel semanal municipio × semana con variables y objetivos.

Convenciones
- Semana epidemiológica de domingo a sábado, etiquetada con su domingo.
- Semana de referencia t = semana en la que se toma la decisión.
- Retraso de notificación: los casos de las semanas t y t-1 aún no están completos cuando se
  decide, así que las variables de casos usan rezagos >= 2 semanas (como en la operación real).
- El clima satelital llega con 1-2 días de retraso: se usa hasta la semana t.
- Objetivos:
    "hoy" (h=0): ¿habrá brote en el próximo mes? (alguna semana entre t+1 y t+4, 7 a 28 días)
    +7/+14/+21 días (h=1..3): ¿habrá brote alrededor de t+h? (semanas t+h-1 a t+h+1, tolerancia ±7 días)
- Brote en un municipio: casos semanales >= max(3, percentil 90 de sus casos semanales en el
  periodo de entrenamiento). Es un umbral relativo a cada municipio (canal endémico simplificado).
"""
from __future__ import annotations

import json
import logging

import numpy as np
import pandas as pd
from shapely.geometry import shape
from shapely.strtree import STRtree

from . import config

log = logging.getLogger("vigivector.panel")

REZAGO_CASOS = 2
HORIZONTES = (0, 1, 2, 3)

GRUPOS_BASE = {
    "casos": ["inc_l2", "inc_l3", "inc_l4", "inc_4s", "inc_tend", "vec_inc_l2", "vec_inc_4s", "casos_4s_log",
              "razon_umbral_l2", "razon_umbral_4s", "log_umbral"],
    "clima": ["lluvia_2s", "lluvia_l2_4s", "lluvia_l6_4s", "dias_lluvia_4s", "t_media_4s", "t_min_4s",
              "dias_optimos_4s", "hr_media_4s", "lluvia_max_4s", "sen_sem", "cos_sem"],
    "estructura": ["log_poblacion", "log_densidad", "pct_sin_agua_dentro", "pct_tinaco", "pct_sin_drenaje",
                   "pct_piso_tierra", "escolaridad"],
}
# Variables opcionales; cuáles se usan lo decide la selección pre-registrada de experimentos.py
# (guardada en pipeline/modelo_config.json).
OPCIONALES = {
    "tiempo_real": {"casos": ["nc_inc_l1", "nc_razon_l1"]},
    "serotipo": {"virus": ["pcr_positivos_8s_log", "serotipo_nuevo"]},
    "entorno": {"clima": ["ndvi", "lst_noche_4s"], "estructura": ["log_hospedajes_1000hab"]},
    "entidad": {"estructura": ["ent_campeche", "ent_quintana_roo"]},
    "anclas_entidad": {},   # no agrega variables: calibra los colores del IRV por estado (modelo.py)
}
CONFIG_MODELO = config.RAIZ_PIPELINE / "modelo_config.json"

GRUPOS: dict[str, list[str]] = {}
VARIABLES: list[str] = []
OPCIONES: list[str] = []
MODO_CASOS = ["final"]   # "final" (base definitiva) o "tiempo_real" (cortes de cada semana + nowcasting)


def configurar(opciones: list[str] | None = None, modo_casos: str | None = None) -> None:
    """Define las variables del modelo (modifica GRUPOS y VARIABLES en su lugar)."""
    if opciones is None or modo_casos is None:
        guardado = json.loads(CONFIG_MODELO.read_text()) if CONFIG_MODELO.exists() else {}
        opciones = guardado.get("opciones", []) if opciones is None else opciones
        modo_casos = guardado.get("modo_casos", "final") if modo_casos is None else modo_casos
    grupos = {g: list(v) for g, v in GRUPOS_BASE.items()}
    for o in opciones:
        for g, cols in OPCIONALES[o].items():
            grupos.setdefault(g, [])
            grupos[g] += [c for c in cols if c not in grupos[g]]
    GRUPOS.clear()
    GRUPOS.update(grupos)
    VARIABLES[:] = [v for g in GRUPOS.values() for v in g]
    OPCIONES[:] = list(opciones)
    MODO_CASOS[0] = modo_casos


configurar()


def _leer(nombre: str, **kw) -> pd.DataFrame:
    df = pd.read_csv(config.PROCESADOS / nombre, dtype={"municipio_id": str, "id": str}, **kw)
    if "semana" in df:
        df["semana"] = pd.to_datetime(df["semana"])
    return df


def vecinos() -> dict[str, list[str]]:
    feats = json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]
    ids = [f["properties"]["id"] for f in feats]
    geoms = [shape(f["geometry"]).buffer(0.01) for f in feats]  # ~1 km: tolera la simplificación
    arbol = STRtree(geoms)
    return {ids[i]: [ids[j] for j in arbol.query(g, predicate="intersects") if j != i] for i, g in enumerate(geoms)}


def combinados_activos(casos: pd.DataFrame) -> dict[str, str]:
    """{municipio nuevo: municipio de origen} para los que la DGE aún no registra casos propios."""
    con_casos = set(casos.loc[casos["casos"] > 0, "municipio_id"])
    return {h: o for h, o in config.MUNICIPIOS_COMBINADOS.items() if h not in con_casos}


def umbral_brote(casos: pd.DataFrame, hasta_anio: int) -> pd.Series:
    """Umbral por municipio a partir de los años <= hasta_anio."""
    ent = casos[casos["semana"].dt.year <= hasta_anio]
    q90 = ent.groupby("municipio_id")["casos"].quantile(0.90)
    return np.maximum(3, np.ceil(q90))


# Opciones que necesitan las fuentes experimentales (serotipos, MODIS, hospedajes de OSM, entidad)
OPCIONES_EXTRA = ("serotipo", "entorno", "entidad")
COLUMNAS_EXTRA = ("ent_campeche", "ent_quintana_roo", "pcr_positivos_8s_log", "serotipo_nuevo", "ndvi",
                  "lst_noche_4s", "log_hospedajes_1000hab")


def construir(semana_max: pd.Timestamp | None = None, modo_casos: str | None = None,
              extra: bool | None = None) -> pd.DataFrame:
    """Panel municipio × semana.

    extra: agrega las variables de fuentes experimentales (serotipos, MODIS, hospedajes, entidad). Por omisión
    solo si el modelo vigente las usa (modelo_config.json); producción no las usa desde la 0.4 (plan 2.3).
    """
    modo_casos = modo_casos or MODO_CASOS[0]
    if extra is None:
        extra = any(o in OPCIONES for o in OPCIONES_EXTRA)
    munis = json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]
    base = pd.DataFrame([f["properties"] for f in munis]).rename(columns={"id": "municipio_id"})
    censo = _leer("censo_municipios.csv").rename(columns={"id": "municipio_id"})
    base = base.merge(censo, on="municipio_id", how="left")

    casos = _leer("casos_semanales.csv")
    clima = _leer("clima_semanal.csv")
    lluvia = _leer("lluvia_semanal.csv") if (config.PROCESADOS / "lluvia_semanal.csv").exists() else None

    hoy = pd.Timestamp.today().normalize()
    dom_actual = hoy - pd.Timedelta(days=(hoy.dayofweek + 1) % 7)
    # Semana vigente = última semana completa (la actual aún no termina y su clima está incompleto)
    semana_max = semana_max or (dom_actual - pd.Timedelta(weeks=1))
    semanas = pd.date_range(f"{config.ANIO_INICIO}-01-05", semana_max, freq="7D")  # 5-ene-2020 fue domingo
    idx = pd.MultiIndex.from_product([base["municipio_id"], semanas], names=["municipio_id", "semana"])
    p = pd.DataFrame(index=idx).reset_index().merge(base, on="municipio_id", how="left")

    p = p.merge(casos, on=["municipio_id", "semana"], how="left")
    # Semanas sin datos completos: las últimas 2 semanas antes de cada corte anual de la DGE
    # (los casos de fin de año llegan después y no aparecen en la base de ese año).
    p["casos"] = p["casos"].fillna(0)
    cortes = json.loads((config.PROCESADOS / "dge_fuentes.json").read_text())
    for anio, info in cortes.items():
        limite = pd.Timestamp(info["corte"]) - pd.Timedelta(days=14)
        incompletas = (p["semana"].dt.year == int(anio)) & (p["semana"] > limite)
        p.loc[incompletas, "casos"] = np.nan
    p.loc[p["semana"] > casos["semana"].max(), "casos"] = np.nan
    # Municipios combinados: el nuevo usa los casos de su municipio de origen (que los incluye) y la
    # incidencia se calcula sobre la población sumada de ambos
    comb = combinados_activos(casos)
    p["grupo_casos"] = p["municipio_id"].map(lambda m: comb.get(m, m))
    p["es_combinado_nuevo"] = p["municipio_id"].isin(list(comb))
    casos_grupo = p.loc[~p["es_combinado_nuevo"]].set_index(["municipio_id", "semana"])["casos"]
    p["casos"] = casos_grupo.reindex(pd.MultiIndex.from_arrays([p["grupo_casos"], p["semana"]])).values
    pob_grupo = base.assign(g=base["municipio_id"].map(lambda m: comb.get(m, m))).groupby("g")["poblacion"].sum()
    p["pob_inc"] = p["grupo_casos"].map(pob_grupo).where(lambda x: x > 0, p["poblacion"])
    en_par = p["municipio_id"].isin(list(comb)) | p["municipio_id"].isin(list(comb.values()))
    p["fraccion_poblacion"] = np.where(en_par, p["poblacion"] / p["pob_inc"], 1.0)
    if comb:
        log.info("Municipios combinados con su origen (sin casos propios en la DGE): %s", comb)
    p = p.merge(clima, on=["municipio_id", "semana"], how="left")
    if lluvia is not None:
        p = p.merge(lluvia[["municipio_id", "semana", "lluvia_mm", "lluvia_max_dia", "dias_lluvia"]],
                    on=["municipio_id", "semana"], how="left")
        p["lluvia"] = p["lluvia_mm"].fillna(p["lluvia_power"])   # IMERG; si falta, POWER
    else:
        p["lluvia"], p["lluvia_max_dia"], p["dias_lluvia"] = p["lluvia_power"], np.nan, np.nan
    p = p.sort_values(["municipio_id", "semana"]).reset_index(drop=True)

    g = p.groupby("municipio_id", sort=False)
    pob = p["pob_inc"].clip(lower=100)
    # Para las variables, los huecos de fin de año se rellenan con la última semana conocida
    # (los objetivos sí quedan vacíos). Después de la última semana publicada no se rellena.
    ultima = casos["semana"].max()
    p["casos_var"] = g["casos"].ffill(limit=3).where(p["semana"] <= ultima)
    p["inc"] = p["casos_var"] / pob * 1e5

    def rez(col, k):
        return g[col].shift(k)

    def suma(col, ventana, desde=0):
        return g[col].transform(lambda x: x.shift(desde).rolling(ventana, min_periods=max(1, ventana // 2)).sum())

    def media(col, ventana, desde=0):
        return g[col].transform(lambda x: x.shift(desde).rolling(ventana, min_periods=max(1, ventana // 2)).mean())

    for k in (2, 3, 4, 5):
        p[f"inc_l{k}"] = rez("inc", k)
    p["inc_4s"] = suma("inc", 4, REZAGO_CASOS)
    p["inc_tend"] = p["inc_l2"] - p["inc_l5"]
    p["casos_4s_log"] = np.log1p(suma("casos_var", 4, REZAGO_CASOS))
    # Máximo semanal reciente (para acotar el pronóstico de casos a un crecimiento plausible)
    p["casos_max8"] = g["casos_var"].transform(lambda x: x.shift(REZAGO_CASOS).rolling(8, min_periods=1).max())

    p["casos_rt_l2"], p["casos_rt_4s"], p["nc_inc_l1"], p["nc_casos_l1"] = np.nan, np.nan, np.nan, np.nan
    p["casos_en_tiempo_real"] = 0
    if modo_casos == "tiempo_real":
        p = _aplicar_tiempo_real(p, pob)
        g = p.groupby("municipio_id", sort=False)

    # Rezago espacial: incidencia media de municipios vecinos
    vec = vecinos()
    inc_l2 = p.set_index(["municipio_id", "semana"])["inc_l2"]
    inc_4s = p.set_index(["municipio_id", "semana"])["inc_4s"]
    filas_vec = [(m, v) for m, vs in vec.items() for v in vs]
    mapa = pd.DataFrame(filas_vec, columns=["municipio_id", "vecino"])
    tmp = p[["municipio_id", "semana"]].merge(mapa, on="municipio_id", how="left")
    tmp["vec_inc_l2"] = inc_l2.reindex(pd.MultiIndex.from_arrays([tmp["vecino"], tmp["semana"]])).values
    tmp["vec_inc_4s"] = inc_4s.reindex(pd.MultiIndex.from_arrays([tmp["vecino"], tmp["semana"]])).values
    agg = tmp.groupby(["municipio_id", "semana"])[["vec_inc_l2", "vec_inc_4s"]].mean().reset_index()
    p = p.merge(agg, on=["municipio_id", "semana"], how="left")
    g = p.groupby("municipio_id", sort=False)

    # Clima (hasta la semana t)
    p["lluvia_2s"] = suma("lluvia", 2)
    p["lluvia_l2_4s"] = suma("lluvia", 4, 2)
    p["lluvia_l6_4s"] = suma("lluvia", 4, 6)
    p["dias_lluvia_4s"] = suma("dias_lluvia", 4)
    p["lluvia_max_4s"] = g["lluvia_max_dia"].transform(lambda x: x.rolling(4, min_periods=1).max())
    p["t_media_4s"] = media("t_media", 4)
    p["t_min_4s"] = media("t_min", 4)
    p["dias_optimos_4s"] = suma("dias_optimos", 4)
    p["hr_media_4s"] = media("hr_media", 4)
    sem_anio = p["semana"].dt.isocalendar().week.astype(float)
    p["sen_sem"] = np.sin(2 * np.pi * sem_anio / 52.18)
    p["cos_sem"] = np.cos(2 * np.pi * sem_anio / 52.18)

    # Estructura (Censo 2020)
    p["log_poblacion"] = np.log10(p["poblacion"].clip(lower=1))
    p["log_densidad"] = np.log10((p["poblacion"] / p["area_km2"].clip(lower=0.1)).clip(lower=0.01))

    if extra:
        p = _variables_extra(p)
    else:
        for c in COLUMNAS_EXTRA:
            p[c] = np.nan
    p = p.sort_values(["municipio_id", "semana"]).reset_index(drop=True)
    g = p.groupby("municipio_id", sort=False)   # el orden de filas pudo cambiar al unir tablas

    # Objetivos
    for h in HORIZONTES:
        p[f"casos_h{h}"] = g["casos"].shift(-h)
        # El municipio nuevo de un par combinado comparte los casos de su origen: no se usa como
        # objetivo (contaría dos veces el mismo dato)
        p.loc[p["es_combinado_nuevo"], f"casos_h{h}"] = np.nan
    return p


# Semanas futuras (respecto a t) que cuentan como acierto para cada horizonte
VENTANAS = {0: (1, 2, 3, 4), 1: (0, 1, 2), 2: (1, 2, 3), 3: (2, 3, 4)}


def etiquetar(p: pd.DataFrame, hasta_anio: int) -> pd.DataFrame:
    """Agrega y_h según VENTANAS, con umbrales de brote calculados con años <= hasta_anio."""
    casos = p[["municipio_id", "semana", "casos"]].dropna()
    umbral = umbral_brote(casos, hasta_anio)
    p = p.copy()
    p["umbral_brote"] = p["municipio_id"].map(umbral).fillna(3)
    p["brote"] = (p["casos"] >= p["umbral_brote"]).astype(float).where(p["casos"].notna())
    gb = p.groupby("municipio_id", sort=False)["brote"]
    nuevo = p["es_combinado_nuevo"] if "es_combinado_nuevo" in p else pd.Series(False, index=p.index)
    for h, semanas in VENTANAS.items():
        fut = pd.concat([gb.shift(-k) for k in semanas], axis=1)
        p[f"y_h{h}"] = fut.max(axis=1).where(fut.notna().all(axis=1))
        p.loc[nuevo, f"y_h{h}"] = np.nan
    p.loc[nuevo, "brote"] = np.nan   # sus brotes ya cuentan en el municipio de origen
    # Casos recientes relativos al umbral propio del municipio (¿qué tan cerca está de un brote?)
    g = p.groupby("municipio_id", sort=False)["casos_var"]
    p["razon_umbral_l2"] = g.shift(2) / p["umbral_brote"]
    p["razon_umbral_4s"] = g.transform(lambda x: x.shift(2).rolling(4, min_periods=2).mean()) / p["umbral_brote"]
    if "casos_rt_l2" in p:   # con datos en tiempo real, lo que se sabía entonces (corregido por retraso)
        rt = p["casos_en_tiempo_real"] == 1
        p.loc[rt, "razon_umbral_l2"] = p.loc[rt, "casos_rt_l2"] / p.loc[rt, "umbral_brote"]
        p.loc[rt, "razon_umbral_4s"] = p.loc[rt, "casos_rt_4s"] / p.loc[rt, "umbral_brote"]
    p["nc_razon_l1"] = p["nc_casos_l1"] / p["umbral_brote"] if "nc_casos_l1" in p else np.nan
    p["log_umbral"] = np.log1p(p["umbral_brote"])
    return p


def _aplicar_tiempo_real(p: pd.DataFrame, pob: pd.Series) -> pd.DataFrame:
    """Reemplaza las variables de casos por lo que se sabía en cada semana (ver tiempo_real.py)."""
    from . import tiempo_real
    semanas = pd.DatetimeIndex(sorted(p["semana"].unique()))
    ids = sorted(set(p["grupo_casos"]))
    A = tiempo_real.tabla(semanas, ids)
    if A is None:
        log.warning("Sin cortes de la DGE: se usan los casos de la base final")
        return p
    nc = A.pivot_table(index=["municipio_id", "semana"], columns="k", values="nc").add_prefix("nc_")
    nc.index = nc.index.set_names(["grupo_casos", "semana"])
    p = p.join(nc, on=["grupo_casos", "semana"])
    pob = p["pob_inc"].clip(lower=100)
    rt = p["nc_2"].notna()
    for k in (2, 3, 4, 5):
        p.loc[rt, f"inc_l{k}"] = p.loc[rt, f"nc_{k}"] / pob[rt] * 1e5
    suma4 = p[[f"nc_{k}" for k in (2, 3, 4, 5)]].sum(axis=1)
    p.loc[rt, "inc_4s"] = suma4[rt] / pob[rt] * 1e5
    p.loc[rt, "inc_tend"] = p.loc[rt, "inc_l2"] - p.loc[rt, "inc_l5"]
    p.loc[rt, "casos_4s_log"] = np.log1p(suma4[rt])
    p.loc[rt, "casos_max8"] = p.loc[rt, [f"nc_{k}" for k in range(2, 10)]].max(axis=1)
    p.loc[rt, "casos_rt_l2"] = p.loc[rt, "nc_2"]
    p.loc[rt, "casos_rt_4s"] = suma4[rt] / 4
    p.loc[rt, "nc_casos_l1"] = p.loc[rt, "nc_1"]
    p.loc[rt, "nc_inc_l1"] = p.loc[rt, "nc_1"] / pob[rt] * 1e5
    p.loc[rt, "casos_en_tiempo_real"] = 1
    log.info("Variables de casos en tiempo real en %d de %d filas", int(rt.sum()), len(p))
    return p.drop(columns=[c for c in p.columns if c.startswith("nc_") and c[3:].isdigit()])


def _variables_extra(p: pd.DataFrame) -> pd.DataFrame:
    """Serotipo, MODIS (vegetación y temperatura nocturna), hospedajes y entidad."""
    from . import tiempo_real
    ent = p["municipio_id"].str[:2]
    p["ent_campeche"] = (ent == "04").astype(float)
    p["ent_quintana_roo"] = (ent == "23").astype(float)
    sero = tiempo_real.serotipos(pd.DatetimeIndex(sorted(p["semana"].unique())))
    if sero is not None and not sero.empty:
        p = p.assign(entidad=ent).merge(sero, on=["entidad", "semana"], how="left").drop(columns="entidad")
    else:
        p["pcr_positivos_8s_log"], p["serotipo_nuevo"] = np.nan, np.nan
    ruta = config.PROCESADOS / "modis_semanal.csv"
    if ruta.exists():
        m = _leer("modis_semanal.csv")
        p = p.merge(m, on=["municipio_id", "semana"], how="left")
        p = p.sort_values(["municipio_id", "semana"]).reset_index(drop=True)
        p["lst_noche_4s"] = p.groupby("municipio_id")["lst_noche_c"].transform(
            lambda x: x.rolling(4, min_periods=1).mean()) if "lst_noche_c" in p else np.nan
    for c in ("ndvi", "lst_noche_4s"):
        if c not in p:
            p[c] = np.nan
    ruta = config.PROCESADOS / "hospedaje_osm.csv"
    if ruta.exists():
        h = _leer("hospedaje_osm.csv").set_index("municipio_id")["hospedajes"]
        p["log_hospedajes_1000hab"] = np.log1p(p["municipio_id"].map(h).fillna(0)
                                               / p["poblacion"].clip(lower=100) * 1000)
    else:
        p["log_hospedajes_1000hab"] = np.nan
    return p
