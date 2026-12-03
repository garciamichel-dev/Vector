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
import re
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
    """AGEB urbanas (colonias) y rurales de toda la Península. Urbanas + rurales cubren todo el territorio."""
    s = sesion()
    salida = []
    for ent in config.ENTIDADES:
        for tipo, ruta, tolerancia in (("urbana", "agebu", 0.0002), ("rural", "agebr", 0.001)):
            for f in _get_geojson(s, f"{WSCATGEO}/{ruta}/{ent}"):
                p = _props_minusculas(f.get("properties"))
                cvegeo = str(p.get("cvegeo"))
                geom = _poligono_principal(shape(f["geometry"]))
                if geom.is_empty:
                    continue
                area_km2 = transform(_A_METROS, geom).area / 1e6
                c = geom.representative_point()
                salida.append({
                    "type": "Feature",
                    "properties": {
                        "id": cvegeo,
                        "municipio_id": cvegeo[:5],
                        "tipo_ageb": tipo,
                        "ageb": str(p.get("cve_ageb") or cvegeo[-4:]),
                        "lat": round(c.y, 5),
                        "lon": round(c.x, 5),
                        "area_km2": round(area_km2, 3),
                    },
                    "geometry": _redondear(mapping(geom.simplify(tolerancia, preserve_topology=True)), 6),
                })
    fc = {"type": "FeatureCollection", "features": sorted(salida, key=lambda f: f["properties"]["id"])}
    (config.PROCESADOS / "agebs.geojson").write_text(json.dumps(fc, ensure_ascii=False))
    n_u = sum(f["properties"]["tipo_ageb"] == "urbana" for f in salida)
    log.info("agebs.geojson: %d AGEB (%d urbanas, %d rurales)", len(salida), n_u, len(salida) - n_u)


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


def _dms(valor) -> float:
    """Convierte coordenadas del ITER (p. ej. 89°37'26.208" W) a grados decimales."""
    if valor is None or (isinstance(valor, float) and np.isnan(valor)):
        return np.nan
    txt = str(valor).strip()
    try:
        return float(txt)
    except ValueError:
        pass
    nums = [float(x) for x in re.findall(r"[\d.]+", txt)]
    if not nums:
        return np.nan
    dec = nums[0] + (nums[1] if len(nums) > 1 else 0) / 60 + (nums[2] if len(nums) > 2 else 0) / 3600
    return -dec if re.search(r"[WSOwso]", txt) else dec


def _rurales_desde_localidades(iter_df: pd.DataFrame) -> pd.DataFrame:
    """Indicadores de cada AGEB rural sumando las localidades del ITER que caen dentro de ella."""
    from shapely.geometry import Point
    from shapely.strtree import STRtree

    feats = [f for f in json.loads((config.PROCESADOS / "agebs.geojson").read_text())["features"]
             if f["properties"]["tipo_ageb"] == "rural"]
    if not feats:
        return pd.DataFrame()
    geoms = [shape(f["geometry"]) for f in feats]
    ids = [f["properties"]["id"] for f in feats]
    arbol = STRtree(geoms)
    loc = iter_df[(iter_df["LOC"] != "0000") & (iter_df["LOC"] != "9998") & (iter_df["LOC"] != "9999")].copy()
    loc["lon"] = loc["LONGITUD"].map(_dms)
    loc["lat"] = loc["LATITUD"].map(_dms)
    loc = loc.dropna(subset=["lon", "lat"])
    asignada = []
    for lon, lat, mun in zip(loc["lon"], loc["lat"], loc["ENTIDAD"].str.zfill(2) + loc["MUN"].str.zfill(3)):
        pt = Point(lon, lat)
        cand = [ids[i] for i in arbol.query(pt, predicate="intersects") if ids[i][:5] == mun]
        asignada.append(cand[0] if cand else None)
    loc["ageb_id"] = asignada
    loc = loc.dropna(subset=["ageb_id"])
    cols = [c for c in _VARIABLES if c in loc.columns and c != "GRAPROES"]
    suma = loc.groupby("ageb_id")[cols].sum(min_count=1)
    # Escolaridad: promedio ponderado por población
    if "GRAPROES" in loc.columns:
        pond = (loc["GRAPROES"] * loc["POBTOT"]).groupby(loc["ageb_id"]).sum(min_count=1)
        suma["GRAPROES"] = pond / loc.groupby("ageb_id")["POBTOT"].sum().replace(0, np.nan)
    principal = loc.sort_values("POBTOT", ascending=False).groupby("ageb_id")["NOM_LOC"].first()
    ind = _indicadores(suma.reset_index())
    ind.insert(0, "id", suma.index.values)
    ind["localidad"] = principal.reindex(suma.index).values
    log.info("  AGEB rurales con localidades asignadas: %d de %d (%d localidades)", len(ind), len(ids), len(loc))
    return ind


def _municipios_nuevos(totales: pd.DataFrame, iters: list[pd.DataFrame]) -> pd.DataFrame:
    """Municipios creados después del Censo 2020 (p. ej. Dzitbalché, 04013): sus conteos se obtienen
    sumando las localidades del ITER cuyas coordenadas caen dentro de su polígono actual, y se restan
    del municipio al que pertenecían en 2020. Recibe y devuelve conteos (no porcentajes)."""
    from shapely.geometry import Point

    feats = json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]
    faltan = [f for f in feats if f["properties"]["id"] not in set(totales["id"])]
    if not faltan:
        return totales
    loc = pd.concat(iters, ignore_index=True)
    loc = loc[~loc["LOC"].isin(["0000", "9998", "9999"])].copy()
    loc["lon"] = loc["LONGITUD"].map(_dms)
    loc["lat"] = loc["LATITUD"].map(_dms)
    loc = loc.dropna(subset=["lon", "lat"])
    loc["mun_2020"] = loc["ENTIDAD"].str.zfill(2) + loc["MUN"].str.zfill(3)
    cols = [c for c in _VARIABLES if c in totales.columns and c != "GRAPROES"]
    tot = totales.set_index("id").copy()
    # Escolaridad (promedio): se trabaja como suma ponderada por población
    tot["_grap_pob"] = tot["GRAPROES"] * tot["POBTOT"]
    nuevos = []
    for f in faltan:
        nid = f["properties"]["id"]
        g = shape(f["geometry"])
        dentro = loc[[g.contains(Point(x, y)) for x, y in zip(loc["lon"], loc["lat"])]]
        if dentro.empty:
            log.warning("Municipio %s sin Censo 2020 ni localidades dentro", nid)
            continue
        suma = dentro[cols].sum(min_count=1)
        pesos = dentro["POBTOT"].where(dentro["GRAPROES"].notna())
        grap_pob = float((dentro["GRAPROES"] * pesos).sum())
        fila = suma.to_dict()
        fila["GRAPROES"] = grap_pob / (pesos.sum() or np.nan)
        fila["_grap_pob"] = grap_pob
        nuevos.append(pd.Series(fila, name=nid))
        # Restar del municipio de origen lo que ahora pertenece al nuevo
        for origen, d in dentro.groupby("mun_2020"):
            if origen in tot.index:
                tot.loc[origen, cols] = tot.loc[origen, cols] - d[cols].sum(min_count=1).fillna(0)
                tot.loc[origen, "_grap_pob"] -= float((d["GRAPROES"] * d["POBTOT"]).sum())
                log.info("  %s: se restan %d hab. que hoy pertenecen a %s", origen, int(d["POBTOT"].sum()), nid)
        log.info("  %s (%s): Censo 2020 reconstruido con %d localidades, %d hab.", nid,
                 f["properties"].get("nombre"), len(dentro), int(fila["POBTOT"]))
    tot = pd.concat([tot, pd.DataFrame(nuevos)])
    tot["GRAPROES"] = tot["_grap_pob"] / tot["POBTOT"].replace(0, np.nan)
    return tot.drop(columns="_grap_pob").rename_axis("id").reset_index()


def descargar_censo() -> None:
    s = sesion()
    munis, agebs, iters = [], [], []
    for ent in config.ENTIDADES:
        # Municipal: ITER (resultados por localidad); la fila LOC=0000 es el total municipal
        z = descargar(s, f"{CENSO}/iter/iter_{ent}_cpv2020_csv.zip", config.CACHE / "inegi" / f"iter_{ent}.zip")
        iter_df = _numerico(_leer_csv_de_zip(z, "iter"))
        iters.append(iter_df)
        df = iter_df[(iter_df["LOC"] == "0000") & (iter_df["MUN"] != "000")].copy()
        df.insert(0, "id", df["ENTIDAD"].str.zfill(2) + df["MUN"].str.zfill(3))
        munis.append(df[["id"] + [c for c in _VARIABLES if c in df.columns]])
        # AGEB urbanas: filas MZA=000 son totales por AGEB
        z = descargar(s, f"{CENSO}/ageb_manzana/ageb_mza_urbana_{ent}_cpv2020_csv.zip",
                      config.CACHE / "inegi" / f"ageb_{ent}.zip")
        todo = _numerico(_leer_csv_de_zip(z, "ageb"))
        # El archivo por AGEB dice "Total AGEB urbana" en NOM_LOC: el nombre real de la localidad viene del ITER
        clave_loc = todo["ENTIDAD"].str.zfill(2) + todo["MUN"].str.zfill(3) + todo["LOC"].str.zfill(4)
        clave_iter = iter_df["ENTIDAD"].str.zfill(2) + iter_df["MUN"].str.zfill(3) + iter_df["LOC"].str.zfill(4)
        nombres_loc = dict(zip(clave_iter, iter_df["NOM_LOC"]))
        df = todo[(todo["MZA"] == "000") & (todo["AGEB"] != "0000") & (todo["MUN"] != "000")].copy()
        ind = _indicadores(df)
        ind.insert(0, "id", df["ENTIDAD"].str.zfill(2) + df["MUN"].str.zfill(3)
                   + df["LOC"].str.zfill(4) + df["AGEB"].str.upper())
        ind["localidad"] = clave_loc[df.index].map(nombres_loc).values
        agebs.append(ind)
        # AGEB rurales: a partir de las localidades del ITER
        try:
            agebs.append(_rurales_desde_localidades(iter_df))
        except Exception as e:  # sin coordenadas legibles: las rurales usarán el valor municipal
            log.warning("No se pudieron asignar localidades a AGEB rurales de %s: %s", ent, e)
    totales = pd.concat(munis, ignore_index=True)
    try:
        totales = _municipios_nuevos(totales, iters)
    except Exception as e:
        log.warning("No se pudieron reconstruir municipios posteriores al Censo 2020: %s", e)
    ind = _indicadores(totales)
    ind.insert(0, "id", totales["id"].values)
    ind.to_csv(config.PROCESADOS / "censo_municipios.csv", index=False)
    pd.concat(agebs).to_csv(config.PROCESADOS / "censo_agebs.csv", index=False)
    log.info("Censo: %d municipios, %d AGEB", len(ind), sum(map(len, agebs)))


def ejecutar() -> None:
    descargar_municipios()
    descargar_agebs()
    descargar_censo()
