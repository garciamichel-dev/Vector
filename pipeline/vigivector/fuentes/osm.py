"""OpenStreetMap (Overpass API): escuelas, clínicas y nombres de colonias de la Península.

Producción (etapa «osm») descarga solo escuelas, clínicas y nombres de colonia (el mapa los usa). Los
hospedajes son una variable experimental que no entró al modelo: se descargan solo con la etapa
«osm_hospedaje» (plan 2.3).

Salidas: data/processed/infraestructura.csv (tipo, nombre, lat, lon)
         data/processed/colonias_osm.csv     (nombre, lat, lon)
         data/processed/hospedaje_osm.csv    (municipio_id, hospedajes): hoteles, hostales y casas de
             huéspedes registrados en OSM. Es un indicador fijo de actividad turística (población
             flotante); SECTUR/DataTur no permiten descargar la ocupación mensual de forma automática.
"""
from __future__ import annotations

import json
import logging
import time

import pandas as pd
from shapely.geometry import shape

from .. import config
from ..red import sesion

log = logging.getLogger("vigivector.osm")

SERVIDORES = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
              "https://overpass.private.coffee/api/interpreter"]
INTENTOS = 3                 # por servidor
ESPERA_S = (15, 45)          # espera entre intentos (s); Overpass limita y satura con frecuencia
SALIDAS = ("infraestructura.csv", "colonias_osm.csv")


def _bbox_agebs() -> str:
    agebs = json.loads((config.PROCESADOS / "agebs.geojson").read_text())["features"]
    xs, ys = [], []
    for f in agebs:
        minx, miny, maxx, maxy = shape(f["geometry"]).bounds
        xs += [minx, maxx]
        ys += [miny, maxy]
    return f"{min(ys):.4f},{min(xs):.4f},{max(ys):.4f},{max(xs):.4f}"


def _leer_elementos(r) -> list[dict]:
    """Valida la respuesta de Overpass; un error de servicio se reporta con claridad (no como fallo de JSON)."""
    r.raise_for_status()
    cuerpo = r.text.strip()
    if not cuerpo:
        raise ValueError("respuesta vacía")
    try:
        datos = r.json()
    except ValueError:
        # Overpass devuelve HTML/XML con el motivo cuando está saturado o la consulta expiró
        raise ValueError(f"respuesta que no es JSON (HTTP {r.status_code}): {' '.join(cuerpo.split())[:120]}") from None
    if "elements" not in datos:
        raise ValueError("JSON sin 'elements'")
    if datos.get("remark"):  # p. ej. «runtime error: Query timed out»: los resultados pueden ser parciales
        raise ValueError(f"Overpass avisa: {str(datos['remark'])[:120]}")
    return datos["elements"]


def _consulta(s, q: str, espera=ESPERA_S, servidores=None) -> list[dict]:
    """Prueba cada servidor INTENTOS veces con espera creciente; devuelve los elementos o lanza RuntimeError."""
    errores = []
    for url in servidores or SERVIDORES:
        for intento in range(INTENTOS):
            try:
                r = s.post(url, data={"data": q}, timeout=300)
                return _leer_elementos(r)
            except Exception as e:  # noqa: BLE001 — se reintenta y luego se prueba el siguiente servidor
                log.warning("Overpass %s (intento %d/%d) falló: %s", url, intento + 1, INTENTOS, e)
                errores.append(f"{url.split('/')[2]}: {e}")
                if intento < INTENTOS - 1:
                    time.sleep(espera[min(intento, len(espera) - 1)])
    raise RuntimeError("Overpass no respondió en ningún servidor; último error: " + errores[-1])


def _hay_copia_previa() -> bool:
    return all((config.PROCESADOS / f).exists() and (config.PROCESADOS / f).stat().st_size > 0 for f in SALIDAS)


def _punto(e: dict) -> tuple[float, float] | None:
    if "lat" in e:
        return e["lat"], e["lon"]
    if "center" in e:
        return e["center"]["lat"], e["center"]["lon"]
    return None


def ejecutar(hospedajes: bool = False) -> None:
    s = sesion()
    bb = _bbox_agebs()
    turismo = f'nwr["tourism"~"^(hotel|hostel|guest_house|motel|apartment|resort)$"]({bb});' if hospedajes else ""
    q = f"""[out:json][timeout:240];
(
  nwr["amenity"~"^(school|kindergarten|college|university)$"]({bb});
  nwr["amenity"~"^(hospital|clinic|doctors)$"]({bb});
  nwr["healthcare"~"^(hospital|clinic|centre|doctor)$"]({bb});
  node["place"~"^(neighbourhood|suburb|quarter)$"]({bb});
  {turismo}
);
out center tags;"""
    infra, colonias, hospedaje = [], [], []
    try:
        elementos = _consulta(s, q)
    except RuntimeError as e:
        # Escuelas, clínicas y nombres de colonia cambian despacio: con una copia previa válida la corrida sigue
        # (la etapa queda «omitida» y la vigilancia marca la fuente como atrasada si pasa demasiado tiempo).
        if _hay_copia_previa() and not hospedajes:
            raise config.EtapaOmitida(f"{e}. Se conserva la copia previa de {', '.join(SALIDAS)}") from e
        raise
    for e in elementos:
        pt = _punto(e)
        if not pt:
            continue
        t = e.get("tags", {})
        nombre = t.get("name", "")
        if t.get("tourism"):
            hospedaje.append((pt[1], pt[0]))
        elif t.get("place"):
            if nombre:
                colonias.append({"nombre": nombre, "lat": pt[0], "lon": pt[1]})
        elif t.get("amenity") in ("school", "kindergarten", "college", "university"):
            infra.append({"tipo": "escuela", "nombre": nombre, "lat": pt[0], "lon": pt[1]})
        else:
            infra.append({"tipo": "clinica", "nombre": nombre, "lat": pt[0], "lon": pt[1]})
    pd.DataFrame(infra).drop_duplicates().round(6).to_csv(config.PROCESADOS / "infraestructura.csv", index=False)
    pd.DataFrame(colonias).drop_duplicates("nombre").round(6).to_csv(config.PROCESADOS / "colonias_osm.csv", index=False)
    if not hospedajes:
        log.info("OSM: %d escuelas/clínicas, %d nombres de colonia", len(infra), len(colonias))
        return
    # Hospedajes por municipio (experimental)
    from shapely.geometry import Point
    from shapely.strtree import STRtree
    feats = json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]
    ids = [f["properties"]["id"] for f in feats]
    arbol = STRtree([shape(f["geometry"]) for f in feats])
    cuenta = dict.fromkeys(ids, 0)
    for lon, lat in hospedaje:
        hits = arbol.query(Point(lon, lat), predicate="intersects")
        if len(hits):
            cuenta[ids[int(hits[0])]] += 1
    pd.DataFrame(sorted(cuenta.items()), columns=["municipio_id", "hospedajes"]).to_csv(
        config.PROCESADOS / "hospedaje_osm.csv", index=False)
    log.info("OSM: %d escuelas/clínicas, %d nombres de colonia, %d hospedajes", len(infra), len(colonias),
             len(hospedaje))
