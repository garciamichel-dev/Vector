"""OpenStreetMap (Overpass API): escuelas, clínicas y nombres de colonias en la zona de Mérida.

Salidas: data/processed/infraestructura.csv (tipo, nombre, lat, lon)
         data/processed/colonias_osm.csv     (nombre, lat, lon)
"""
from __future__ import annotations

import json
import logging

import pandas as pd
from shapely.geometry import shape

from .. import config
from ..red import sesion

log = logging.getLogger("vigivector.osm")

SERVIDORES = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]


def _bbox_agebs() -> str:
    agebs = json.loads((config.PROCESADOS / "agebs.geojson").read_text())["features"]
    xs, ys = [], []
    for f in agebs:
        minx, miny, maxx, maxy = shape(f["geometry"]).bounds
        xs += [minx, maxx]
        ys += [miny, maxy]
    return f"{min(ys):.4f},{min(xs):.4f},{max(ys):.4f},{max(xs):.4f}"


def _consulta(s, q: str) -> list[dict]:
    ultimo = None
    for url in SERVIDORES:
        try:
            r = s.post(url, data={"data": q}, timeout=300)
            r.raise_for_status()
            return r.json()["elements"]
        except Exception as e:  # probamos el siguiente servidor
            ultimo = e
            log.warning("Overpass %s falló: %s", url, e)
    raise RuntimeError(f"Overpass no respondió: {ultimo}")


def _punto(e: dict) -> tuple[float, float] | None:
    if "lat" in e:
        return e["lat"], e["lon"]
    if "center" in e:
        return e["center"]["lat"], e["center"]["lon"]
    return None


def ejecutar() -> None:
    s = sesion()
    bb = _bbox_agebs()
    q = f"""[out:json][timeout:240];
(
  nwr["amenity"~"^(school|kindergarten|college|university)$"]({bb});
  nwr["amenity"~"^(hospital|clinic|doctors)$"]({bb});
  nwr["healthcare"~"^(hospital|clinic|centre|doctor)$"]({bb});
  node["place"~"^(neighbourhood|suburb|quarter)$"]({bb});
);
out center tags;"""
    infra, colonias = [], []
    for e in _consulta(s, q):
        pt = _punto(e)
        if not pt:
            continue
        t = e.get("tags", {})
        nombre = t.get("name", "")
        if t.get("place"):
            if nombre:
                colonias.append({"nombre": nombre, "lat": pt[0], "lon": pt[1]})
        elif t.get("amenity") in ("school", "kindergarten", "college", "university"):
            infra.append({"tipo": "escuela", "nombre": nombre, "lat": pt[0], "lon": pt[1]})
        else:
            infra.append({"tipo": "clinica", "nombre": nombre, "lat": pt[0], "lon": pt[1]})
    pd.DataFrame(infra).drop_duplicates().round(6).to_csv(config.PROCESADOS / "infraestructura.csv", index=False)
    pd.DataFrame(colonias).drop_duplicates("nombre").round(6).to_csv(config.PROCESADOS / "colonias_osm.csv", index=False)
    log.info("OSM: %d escuelas/clínicas, %d nombres de colonia", len(infra), len(colonias))
