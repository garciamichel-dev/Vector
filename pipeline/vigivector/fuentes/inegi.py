"""INEGI: cartografía (Marco Geoestadístico vía servicio GeoJSON) y Censo 2020.

Salidas en data/processed/:
  municipios.geojson   polígonos simplificados de los municipios de la Península
  agebs.geojson        AGEB urbanas de la zona metropolitana de Mérida
  censo_municipios.csv indicadores del Censo 2020 por municipio
  censo_agebs.csv      indicadores del Censo 2020 por AGEB urbana
"""
from __future__ import annotations

import io
import json
import logging
import zipfile

import numpy as np
import pandas as pd
from shapely.geometry import mapping, shape
from shapely.ops import transform
from pyproj import Transformer

from .. import config
from ..red import descargar, sesion

log = logging.getLogger("vigivector.inegi")

WSCATGEO = "https://gaia.inegi.org.mx/wscatgeo/v2/geo"
CENSO = "https://www.inegi.org.mx/contenidos/programas/ccpv/2020/datosabiertos"
_A_METROS = Transformer.from_crs("EPSG:4326", "EPSG:6372", always_xy=True).transform  # LCC México


def _props_minusculas(p: dict) -> dict:
    return {str(k).lower(): v for k, v in (p or {}).items()}


def _features(datos) -> list[dict]:
    if isinstance(datos, dict):
        if "features" in datos:
            return datos["features"]
        for v in datos.values():  # algunas respuestas envuelven la colección
            if isinstance(v, dict) and "features" in v:
                return v["features"]
    raise ValueError(f"Respuesta GeoJSON inesperada: {str(datos)[:300]}")


def _poligono_principal(geom):
    """El frontend espera Polygon: de un MultiPolygon conservamos la parte más grande."""
    if geom.geom_type == "MultiPolygon":
        return max(geom.geoms, key=lambda g: g.area)
    return geom


def _redondear(geom_dict: dict, dec: int = 5) -> dict:
    def r(c):
        if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
            return [round(c[0], dec), round(c[1], dec)]
        return [r(x) for x in c]
    return {"type": geom_dict["type"], "coordinates": r(geom_dict["coordinates"])}


def _get_geojson(s, url: str) -> list[dict]:
    r = s.get(url, timeout=180)
    r.raise_for_status()
    feats = _features(r.json())
    log.info("INEGI %s → %d polígonos", url, len(feats))
    if feats:
        log.info("  campos: %s", sorted(_props_minusculas(feats[0].get("properties")).keys()))
    return feats


def descargar_municipios() -> None:
    s = sesion()
    salida = []
    for ent in config.ENTIDADES:
        for f in _get_geojson(s, f"{WSCATGEO}/mgem/{ent}"):
            p = _props_minusculas(f.get("properties"))
            cvegeo = str(p.get("cvegeo") or f"{p.get('cve_ent', ent)}{p.get('cve_mun', '')}").zfill(5)
            geom = _poligono_principal(shape(f["geometry"]))
            area_km2 = transform(_A_METROS, geom).area / 1e6
            simpl = geom.simplify(0.002, preserve_topology=True)
            c = geom.representative_point()
            salida.append({
                "type": "Feature",
                "properties": {
                    "id": cvegeo,
                    "nombre": p.get("nomgeo") or p.get("nom_mun") or cvegeo,
                    "entidad": cvegeo[:2],
                    "lat": round(c.y, 5),
                    "lon": round(c.x, 5),
                    "area_km2": round(area_km2, 2),
                },
                "geometry": _redondear(mapping(simpl)),
            })
    fc = {"type": "FeatureCollection", "features": sorted(salida, key=lambda f: f["properties"]["id"])}
    (config.PROCESADOS / "municipios.geojson").write_text(json.dumps(fc, ensure_ascii=False))
    log.info("municipios.geojson: %d municipios", len(salida))


def descargar_agebs() -> None:
    s = sesion()
    salida = []
    for cve in config.MUNICIPIOS_COLONIAS:
        for f in _get_geojson(s, f"{WSCATGEO}/agebu/{cve[:2]}/{cve[2:]}"):
            p = _props_minusculas(f.get("properties"))
            cvegeo = str(p.get("cvegeo"))
            geom = _poligono_principal(shape(f["geometry"]))
            area_km2 = transform(_A_METROS, geom).area / 1e6
            c = geom.representative_point()
            salida.append({
                "type": "Feature",
                "properties": {
                    "id": cvegeo,
                    "municipio_id": cve,
                    "ageb": p.get("cve_ageb") or cvegeo[-4:],
                    "lat": round(c.y, 5),
                    "lon": round(c.x, 5),
                    "area_km2": round(area_km2, 3),
                },
                "geometry": _redondear(mapping(geom.simplify(0.0002, preserve_topology=True)), 6),
            })
    fc = {"type": "FeatureCollection", "features": salida}
    (config.PROCESADOS / "agebs.geojson").write_text(json.dumps(fc, ensure_ascii=False))
    log.info("agebs.geojson: %d AGEB urbanas", len(salida))


# ---------------------------------------------------------------- Censo 2020

def _leer_csv_de_zip(ruta, patron: str) -> pd.DataFrame:
    with zipfile.ZipFile(ruta) as z:
        csvs = [i for i in z.infolist() if i.filename.lower().endswith(".csv")]
        datos_ = [i for i in csvs if "conjunto_de_datos" in i.filename.lower()] or csvs
        nombres = [max(datos_, key=lambda i: i.file_size).filename]  # el archivo de datos (no los catálogos)
        log.info("  %s → %s", ruta.name, nombres[0])
        datos = z.read(nombres[0])
    for cod in ("utf-8-sig", "latin-1"):
        try:
            return pd.read_csv(io.BytesIO(datos), dtype=str, encoding=cod, low_memory=False)
        except UnicodeDecodeError:
            continue
    raise ValueError(f"No se pudo leer {ruta}")


_VARIABLES = [
    "POBTOT", "VIVTOT", "TVIVPARHAB", "VIVPAR_HAB", "VPH_AGUADV", "VPH_AGUAFV", "VPH_AEASP",
    "VPH_TINACO", "VPH_CISTER", "VPH_DRENAJ", "VPH_NODREN", "VPH_PISOTI", "VPH_C_SERV",
    "GRAPROES", "PSINDER", "P_60YMAS", "P_0A2",
]


def _numerico(df: pd.DataFrame) -> pd.DataFrame:
    for c in _VARIABLES:
        if c in df.columns:
            df[c] = pd.to_numeric(df[c].replace({"*": np.nan, "N/D": np.nan}), errors="coerce")
    return df


def _indicadores(df: pd.DataFrame) -> pd.DataFrame:
    viv = df.get("VIVPAR_HAB", df.get("TVIVPARHAB")).astype(float)
    def frac(col):
        return (df[col] / viv).clip(0, 1) if col in df.columns else np.nan
    out = pd.DataFrame(index=df.index)
    out["poblacion"] = df["POBTOT"]
    out["viviendas"] = viv
    out["pct_sin_agua_dentro"] = 1 - frac("VPH_AGUADV")       # almacenan agua → criaderos
    out["pct_tinaco"] = frac("VPH_TINACO")
    out["pct_cisterna"] = frac("VPH_CISTER")
    out["pct_sin_drenaje"] = frac("VPH_NODREN")
    out["pct_piso_tierra"] = frac("VPH_PISOTI")
    out["escolaridad"] = df["GRAPROES"] if "GRAPROES" in df.columns else np.nan
    out["pct_sin_servicios_salud"] = (df["PSINDER"] / df["POBTOT"]).clip(0, 1) if "PSINDER" in df.columns else np.nan
    return out


def descargar_censo() -> None:
    s = sesion()
    munis, agebs = [], []
    for ent in config.ENTIDADES:
        # Municipal: ITER (resultados por localidad); la fila LOC=0000 es el total municipal
        z = descargar(s, f"{CENSO}/iter/iter_{ent}_cpv2020_csv.zip", config.CACHE / "inegi" / f"iter_{ent}.zip")
        df = _numerico(_leer_csv_de_zip(z, "iter"))
        df = df[(df["LOC"] == "0000") & (df["MUN"] != "000")].copy()
        ind = _indicadores(df)
        ind.insert(0, "id", df["ENTIDAD"].str.zfill(2) + df["MUN"].str.zfill(3))
        munis.append(ind)
        # AGEB urbana (filas MZA=000 son totales por AGEB), solo municipios con colonias
        mun_col = [m[2:] for m in config.MUNICIPIOS_COLONIAS if m[:2] == ent]
        if mun_col:
            z = descargar(s, f"{CENSO}/ageb_manzana/ageb_mza_urbana_{ent}_cpv2020_csv.zip",
                          config.CACHE / "inegi" / f"ageb_{ent}.zip")
            df = _numerico(_leer_csv_de_zip(z, "ageb"))
            df = df[(df["MZA"] == "000") & (df["AGEB"] != "0000") & (df["MUN"].isin(mun_col))].copy()
            ind = _indicadores(df)
            ind.insert(0, "id", df["ENTIDAD"].str.zfill(2) + df["MUN"].str.zfill(3)
                       + df["LOC"].str.zfill(4) + df["AGEB"].str.upper())
            agebs.append(ind)
    pd.concat(munis).to_csv(config.PROCESADOS / "censo_municipios.csv", index=False)
    if agebs:
        pd.concat(agebs).to_csv(config.PROCESADOS / "censo_agebs.csv", index=False)
    log.info("Censo: %d municipios, %d AGEB", sum(map(len, munis)), sum(map(len, agebs)))


def ejecutar() -> None:
    descargar_municipios()
    descargar_agebs()
    descargar_censo()
