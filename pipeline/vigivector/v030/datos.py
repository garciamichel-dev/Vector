"""Panel municipio × semana para los experimentos 0.3 (variables de 0.2 + variables nuevas).

Reglas de disponibilidad (sin información futura):
- Semana de referencia t (domingo); la decisión se toma al terminar la semana (t + 7 días).
- Casos: lo que publicaba la DGE en el último corte disponible el día de la decisión, corregido por la
  curva de retraso estimada solo con años anteriores (tiempo_real.py). Para 2020, sin cortes, se usan
  los casos definitivos con rezago >= 2 semanas (igual que la versión 0.2).
- Clima y satélite: hasta la semana t (llegan con 1–2 días de retraso).
- Comparaciones con lo "esperado" (canal, climatología): solo años anteriores al de t.
- Un valor ausente (NaN) significa "no se sabía"; un cero significa "se sabía y fue cero".

Las variables nuevas llevan el prefijo v3_.
"""
from __future__ import annotations

import hashlib
import json
import logging

import numpy as np
import pandas as pd

from .. import config, panel, tiempo_real

log = logging.getLogger("vigivector.v030.datos")

DIR = config.CACHE / "v030"
K = 12  # semanas reconstruidas hacia atrás (t-0 ... t-11)

# Grupos de variables para la ablación
GRUPOS_V020 = {g: list(v) for g, v in panel.GRUPOS_BASE.items()}
GRUPOS_V020["casos"] = GRUPOS_V020["casos"] + ["nc_inc_l1", "nc_razon_l1"]   # variante B_tiempo_real (producción)
GRUPOS_NUEVOS = {
    "epi_ventanas": ["v3_sum_2s", "v3_sum_3s", "v3_sum_4s", "v3_sum_6s", "v3_sum_8s", "v3_cambio_4s",
                     "v3_pendiente_6s", "v3_persist_8s", "v3_persist_umbral_8s", "v3_razon_umbral_2s"],
    "epi_historico": ["v3_desv_hist", "v3_semanas_desde_brote"],
    "epi_t0": ["v3_nc_l0"],
    "vecinos_estado": ["v3_vec_inc_2s", "v3_vec_cambio", "v3_ent_inc_2s", "v3_ent_cambio"],
    "clima_v3": ["v3_lluvia_1s", "v3_lluvia_4s", "v3_lluvia_l4_4s", "v3_lluvia_l8_4s", "v3_tmax_4s",
                 "v3_anom_lluvia_8s", "v3_anom_t_4s", "v3_seco_lluvia", "v3_persist_favorable_8s", "v3_lluvia_x_temp"],
    "entorno": ["ndvi", "lst_noche_4s", "log_hospedajes_1000hab"],
    "serotipo": ["pcr_positivos_8s_log", "serotipo_nuevo"],
}


def huella_datos() -> str:
    """SHA-256 de los archivos procesados que usa el modelo (versión del conjunto de datos)."""
    h = hashlib.sha256()
    for n in ("casos_semanales.csv", "clima_semanal.csv", "lluvia_semanal.csv", "modis_semanal.csv",
              "censo_municipios.csv", "cortes_dge.csv.gz", "retraso_dge.csv", "serotipos_semanales.csv",
              "dge_fuentes.json", "municipios.geojson", "hospedaje_osm.csv"):
        ruta = config.PROCESADOS / n
        if ruta.exists():
            h.update(n.encode())
            h.update(ruta.read_bytes())
    return h.hexdigest()[:16]


def _semana_epi(s: pd.Series) -> pd.Series:
    return ((s.dt.dayofyear - 1) // 7 + 1).clip(upper=52)


def _esperado_pasado(df: pd.DataFrame, col: str, clave: str, ancho: int = 2) -> pd.Series:
    """Media de `col` en la misma semana del año (±ancho) en los años ANTERIORES al de cada fila."""
    d = df[[clave, "semana", col]].dropna().copy()
    d["anio"] = d["semana"].dt.year
    d["sem"] = _semana_epi(d["semana"])
    ext = pd.concat([d.assign(sem=((d["sem"] - 1 + k) % 52) + 1) for k in range(-ancho, ancho + 1)])
    tab = ext.groupby([clave, "anio", "sem"])[col].agg(["sum", "count"]).reset_index()
    tab = tab.sort_values([clave, "sem", "anio"])
    g = tab.groupby([clave, "sem"])
    # Acumulado de años previos (se excluye el propio año con shift)
    tab["s"] = g["sum"].cumsum() - tab["sum"]
    tab["n"] = g["count"].cumsum() - tab["count"]
    tab["esperado"] = (tab["s"] / tab["n"]).where(tab["n"] > 0)
    q = pd.DataFrame({clave: df[clave].values, "anio": df["semana"].dt.year.values, "sem": _semana_epi(df["semana"]).values})
    out = q.merge(tab[[clave, "anio", "sem", "esperado"]], on=[clave, "anio", "sem"], how="left")["esperado"]
    return pd.Series(out.values, index=df.index)


def construir_panel(usar_cache: bool = True) -> pd.DataFrame:
    """Panel con variables 0.2 (modo tiempo real) + variables v3_. Se guarda en caché por huella de datos."""
    DIR.mkdir(parents=True, exist_ok=True)
    huella = huella_datos()
    ruta = DIR / f"panel_{huella}.pkl"
    if usar_cache and ruta.exists():
        return pd.read_pickle(ruta)
    casos = pd.read_csv(config.PROCESADOS / "casos_semanales.csv", dtype={"municipio_id": str}, parse_dates=["semana"])
    semana_max = casos["semana"].max() + pd.Timedelta(weeks=1)   # fija: el panel no depende de la fecha de hoy
    panel.configurar(["tiempo_real"], "tiempo_real")
    p = panel.construir(semana_max=semana_max, modo_casos="tiempo_real", extra=True)
    p = _agregar_v3(p)
    p.attrs["huella_datos"] = huella
    p.to_pickle(ruta)
    return p


def construir_panel_modo(modo: str = "tiempo_real") -> pd.DataFrame:
    """Panel según los datos de casos usados en las variables (experimento de nowcasting):

    tiempo_real     cortes de la DGE + corrección por retraso (producción 0.2; fracción topada en 1)
    tiempo_real_v3  cortes de la DGE + curva sin tope (corrige también el exceso de casos probables)
    asof         cortes de la DGE SIN corrección por retraso (lo publicado tal cual)
    final        base definitiva con rezago de 2 semanas (lo que se sabe meses después; optimista)
    """
    if modo == "tiempo_real":
        return construir_panel()
    DIR.mkdir(parents=True, exist_ok=True)
    huella = huella_datos()
    ruta = DIR / f"panel_{modo}_{huella}.pkl"
    if ruta.exists():
        return pd.read_pickle(ruta)
    casos = pd.read_csv(config.PROCESADOS / "casos_semanales.csv", dtype={"municipio_id": str}, parse_dates=["semana"])
    semana_max = casos["semana"].max() + pd.Timedelta(weeks=1)
    original = tiempo_real._leer
    try:
        if modo == "asof":
            def _sin_correccion():
                c, r = original()
                if r is not None:
                    r = r.assign(fraccion_registrada=1.0)
                return c, r
            tiempo_real._leer = _sin_correccion
            p = panel.construir(semana_max=semana_max, modo_casos="tiempo_real", extra=True)
        elif modo == "tiempo_real_v3":
            curva = curva_retraso_v3()
            def _curva_v3():
                c, _r = original()
                return c, curva
            tiempo_real._leer = _curva_v3
            p = panel.construir(semana_max=semana_max, modo_casos="tiempo_real", extra=True)
        elif modo == "final":
            p = panel.construir(semana_max=semana_max, modo_casos="final", extra=True)
            tiempo_real._leer = lambda: (None, None)   # las variables v3_ también con la base definitiva
        else:
            raise ValueError(modo)
        p = _agregar_v3(p)
    finally:
        tiempo_real._leer = original
    p.attrs["huella_datos"] = huella
    p.to_pickle(ruta)
    return p


def curva_retraso_v3() -> pd.DataFrame:
    """Curva de retraso SIN tope en 1: razón publicado/definitivo por entidad y semanas de retraso d.

    La curva de 0.2 topa la fracción en 1.0, así que no corrige el exceso de casos probables que la DGE
    publica a las 2 semanas y luego descarta (~+8–14 %). Aquí la razón puede ser > 1 (corrige hacia abajo).
    Para el año de uso Y se usan solo semanas de años < Y con al menos 12 semanas de seguimiento.
    """
    c = pd.read_csv(config.PROCESADOS / "cortes_dge.csv.gz", dtype={"municipio_id": str}, parse_dates=["corte", "semana"])
    c["d"] = (c["corte"] - c["semana"]).dt.days // 7
    c = c.groupby(["corte", "municipio_id", "semana", "d"])["casos"].max().reset_index()
    fin = pd.read_csv(config.PROCESADOS / "casos_semanales.csv", dtype={"municipio_id": str}, parse_dates=["semana"])
    fin = fin.set_index(["municipio_id", "semana"])["casos"].rename("final")
    c = c.join(fin, on=["municipio_id", "semana"])
    c["final"] = c["final"].fillna(0)
    c["entidad"] = c["municipio_id"].str[:2]
    c = c[c["d"].between(0, 11)]
    filas = []
    for anio_uso in range(2021, int(c["semana"].dt.year.max()) + 2):
        prev = c[(c["semana"].dt.year < anio_uso)]
        for ent in config.ENTIDADES:
            e = prev[prev["entidad"] == ent].groupby("d")[["casos", "final"]].sum()
            for d in range(12):
                frac = e.loc[d, "casos"] / e.loc[d, "final"] if d in e.index and e.loc[d, "final"] > 0 else np.nan
                filas.append((ent, anio_uso, d, frac, 0))
    return pd.DataFrame(filas, columns=["entidad", "anio_uso", "d", "fraccion_registrada", "semanas_usadas"])


def _matriz_casos(p: pd.DataFrame) -> np.ndarray:
    """S[i, k] = casos conocidos de la semana t-k en la fila i (corregidos por retraso si hay corte)."""
    semanas = pd.DatetimeIndex(sorted(p["semana"].unique()))
    A = tiempo_real.tabla(semanas, sorted(set(p["grupo_casos"])))
    S = np.full((len(p), K), np.nan)
    if A is not None:
        piv = A.pivot_table(index=["municipio_id", "semana"], columns="k", values="nc")
        piv.index = piv.index.set_names(["grupo_casos", "semana"])
        m = p[["grupo_casos", "semana"]].join(piv, on=["grupo_casos", "semana"])
        for k in range(K):
            if k in m:
                S[:, k] = m[k].values
    # Sin corte (2020): casos definitivos con rezago >= 2 (las semanas t y t-1 se desconocen)
    sin = np.isnan(S[:, 2])
    g = p.groupby("municipio_id", sort=False)["casos_var"]
    for k in range(2, K):
        S[sin, k] = g.shift(k).values[sin]
    return S


def _agregar_v3(p: pd.DataFrame) -> pd.DataFrame:
    p = p.sort_values(["municipio_id", "semana"]).reset_index(drop=True)
    S = _matriz_casos(p)
    pob = p["pob_inc"].clip(lower=100).values
    umbral_ref = np.maximum(3, p.groupby("municipio_id")["casos"].transform(
        lambda x: x.expanding().quantile(0.9).shift(1)).fillna(3).values)   # umbral pasado (sin futuro)

    def suma(a, b):  # semanas t-a ... t-b
        return np.nansum(S[:, a:b + 1], axis=1) if b < K else np.nan

    with np.errstate(invalid="ignore", divide="ignore"):
        conocido = ~np.isnan(S[:, 1]) | ~np.isnan(S[:, 2])
        for w in (2, 3, 4, 6, 8):
            v = np.log1p(suma(1, w))
            p[f"v3_sum_{w}s"] = np.where(conocido, v, np.nan)
        p["v3_cambio_4s"] = np.where(conocido, np.log1p(suma(1, 4)) - np.log1p(suma(5, 8)), np.nan)
        y = np.log1p(S[:, 1:7])
        x = -np.arange(1, 7, dtype=float)   # t-1 ... t-6
        ok = ~np.isnan(y)
        xm = np.where(ok, x, np.nan)
        num = np.nansum((xm - np.nanmean(xm, axis=1, keepdims=True)) * (y - np.nanmean(y, axis=1, keepdims=True)), axis=1)
        den = np.nansum((xm - np.nanmean(xm, axis=1, keepdims=True)) ** 2, axis=1)
        p["v3_pendiente_6s"] = np.where(ok.sum(axis=1) >= 3, num / den, np.nan)
        p["v3_persist_8s"] = np.where(conocido, (S[:, 1:9] >= 1).sum(axis=1), np.nan)
        p["v3_persist_umbral_8s"] = np.where(conocido, (S[:, 1:9] >= 0.5 * umbral_ref[:, None]).sum(axis=1), np.nan)
        p["v3_razon_umbral_2s"] = np.where(conocido, np.nanmean(S[:, 1:3], axis=1) / umbral_ref, np.nan)
        p["v3_nc_l0"] = np.log1p(S[:, 0])

    # Semanas desde el último brote conocido (umbral pasado) — persistencia/recuperación
    br = (S[:, 1:K] >= umbral_ref[:, None])
    ultima = np.where(br.any(axis=1), br.argmax(axis=1) + 1, K + 1).astype(float)
    p["v3_semanas_desde_brote"] = np.where(np.isnan(S[:, 2]), np.nan, ultima)

    # Desviación respecto a lo esperado para esta época del año (años anteriores, casos definitivos)
    esperado = _esperado_pasado(p, "casos", "municipio_id")
    p["v3_desv_hist"] = np.log1p(np.nanmean(S[:, 1:5], axis=1)) - np.log1p(esperado.values)

    # Vecinos (ponderados por población) y estado
    rec2 = suma(1, 2)
    prev2 = suma(3, 4)
    tmp = pd.DataFrame({"municipio_id": p["municipio_id"], "semana": p["semana"], "c2": np.where(conocido, rec2, np.nan),
                        "c2p": np.where(conocido, prev2, np.nan), "pob": p["pob_inc"].clip(lower=100) * p["fraccion_poblacion"]})
    vec = panel.vecinos()
    mapa = pd.DataFrame([(m, v) for m, vs in vec.items() for v in vs], columns=["municipio_id", "vecino"])
    t2 = tmp.merge(mapa, on="municipio_id").merge(
        tmp.rename(columns={"municipio_id": "vecino", "c2": "vc2", "c2p": "vc2p", "pob": "vpob"}), on=["vecino", "semana"])
    agg = t2.groupby(["municipio_id", "semana"])[["vc2", "vc2p", "vpob"]].sum(min_count=1).reset_index()
    p = p.merge(agg, on=["municipio_id", "semana"], how="left")
    p["v3_vec_inc_2s"] = p["vc2"] / p["vpob"] * 1e5
    p["v3_vec_cambio"] = np.log1p(p["vc2"]) - np.log1p(p["vc2p"])
    ent = tmp.assign(ent=tmp["municipio_id"].str[:2]).groupby(["ent", "semana"])[["c2", "c2p", "pob"]].sum(min_count=1).reset_index()
    p = p.assign(ent=p["municipio_id"].str[:2]).merge(ent.rename(columns={"c2": "ec2", "c2p": "ec2p", "pob": "epob"}),
                                                       on=["ent", "semana"], how="left")
    p["v3_ent_inc_2s"] = p["ec2"] / p["epob"] * 1e5
    p["v3_ent_cambio"] = np.log1p(p["ec2"]) - np.log1p(p["ec2p"])
    p = p.drop(columns=["vc2", "vc2p", "vpob", "ec2", "ec2p", "epob", "ent"])
    p = p.sort_values(["municipio_id", "semana"]).reset_index(drop=True)

    # Clima
    g = p.groupby("municipio_id", sort=False)

    def rsum(col, w, desde=0):
        return g[col].transform(lambda x: x.shift(desde).rolling(w, min_periods=max(1, w // 2)).sum())

    p["v3_lluvia_1s"] = p["lluvia"]
    p["v3_lluvia_4s"] = rsum("lluvia", 4)
    p["v3_lluvia_l4_4s"] = rsum("lluvia", 4, 4)
    p["v3_lluvia_l8_4s"] = rsum("lluvia", 4, 8)
    p["v3_tmax_4s"] = g["t_max"].transform(lambda x: x.rolling(4, min_periods=2).mean())
    lluvia_8s = rsum("lluvia", 8)
    p["_ll8"] = lluvia_8s
    p["v3_anom_lluvia_8s"] = lluvia_8s - _esperado_pasado(p, "_ll8", "municipio_id", ancho=1).values
    p["v3_anom_t_4s"] = p["t_media_4s"] - _esperado_pasado(p, "t_media_4s", "municipio_id", ancho=1).values
    p = p.drop(columns="_ll8")
    p["v3_seco_lluvia"] = np.log1p(p["lluvia_2s"].fillna(0)) - np.log1p(rsum("lluvia", 6, 2).fillna(0) / 3)
    fav = ((p["t_media"].between(24, 32)) & (p["hr_media"] >= 70) & (p["lluvia"] >= 10)).astype(float)
    fav[p["t_media"].isna() | p["lluvia"].isna()] = np.nan
    p["_fav"] = fav
    p["v3_persist_favorable_8s"] = p.groupby("municipio_id", sort=False)["_fav"].transform(lambda x: x.rolling(8, min_periods=4).sum())
    p = p.drop(columns="_fav")
    p["v3_lluvia_x_temp"] = np.log1p(p["lluvia_l2_4s"]) * (p["t_media_4s"] - 20).clip(lower=0)
    return p


def variables(grupos: list[str]) -> list[str]:
    """Lista de variables a partir de nombres de grupos (de 0.2 o nuevos)."""
    todas = {**GRUPOS_V020, **GRUPOS_NUEVOS}
    out: list[str] = []
    for gname in grupos:
        for c in todas[gname]:
            if c not in out:
                out.append(c)
    return out


def describir() -> dict:
    return {"grupos_v020": GRUPOS_V020, "grupos_nuevos": GRUPOS_NUEVOS}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    pp = construir_panel(usar_cache=False)
    print(pp.shape, json.dumps({c: float(pp[c].notna().mean()) for c in pp.columns if c.startswith("v3_")}, indent=1))
