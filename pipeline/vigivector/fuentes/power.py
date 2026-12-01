"""NASA POWER: temperatura, humedad y precipitación diarias por municipio (sin clave de API).

POWER entrega datos en una malla de ~0.5°, así que agrupamos municipios por celda y pedimos
una sola serie por celda. Salida: data/processed/clima_semanal.csv con agregados semanales
(semana domingo–sábado) por municipio.
"""
from __future__ import annotations

import datetime as dt
import json
import logging

import numpy as np
import pandas as pd

from .. import config
from ..red import sesion

log = logging.getLogger("vigivector.power")

URL = "https://power.larc.nasa.gov/api/temporal/daily/point"
PARAMS = "T2M,T2M_MAX,T2M_MIN,RH2M,PRECTOTCORR"


def _celda(lat: float, lon: float) -> tuple[float, float]:
    # Malla MERRA-2 de POWER: 0.5° lat × 0.625° lon
    return round(round(lat / 0.5) * 0.5, 3), round(round(lon / 0.625) * 0.625, 4)


def _serie_anual(s, lat: float, lon: float, anio: int, hoy: dt.date) -> pd.DataFrame:
    fin = min(dt.date(anio, 12, 31), hoy - dt.timedelta(days=1))
    cerrado = fin == dt.date(anio, 12, 31) and hoy.year > anio
    cache = config.CACHE / "power" / f"{lat}_{lon}_{anio}.json"
    if cerrado and cache.exists():
        datos = json.loads(cache.read_text())
    else:
        r = s.get(URL, params={
            "parameters": PARAMS, "community": "AG", "latitude": lat, "longitude": lon,
            "start": f"{anio}0101", "end": f"{fin:%Y%m%d}", "format": "JSON",
        }, timeout=180)
        r.raise_for_status()
        datos = r.json()["properties"]["parameter"]
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(datos))
    df = pd.DataFrame(datos)
    df.index = pd.to_datetime(df.index, format="%Y%m%d")
    return df.replace(-999.0, np.nan)


def ejecutar(hoy: dt.date | None = None) -> None:
    hoy = hoy or dt.date.today()
    munis = json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]
    celdas: dict[tuple, list[str]] = {}
    for f in munis:
        p = f["properties"]
        celdas.setdefault(_celda(p["lat"], p["lon"]), []).append(p["id"])
    log.info("POWER: %d municipios en %d celdas", len(munis), len(celdas))

    s = sesion()
    filas = []
    for (lat, lon), ids in celdas.items():
        diario = pd.concat([_serie_anual(s, lat, lon, a, hoy) for a in range(config.ANIO_INICIO, hoy.year + 1)])
        diario["optimo"] = diario["T2M"].between(25, 32).astype(float)   # rango térmico favorable a Aedes
        diario.loc[diario["T2M"].isna(), "optimo"] = np.nan
        dom = diario.index - pd.to_timedelta((diario.index.dayofweek + 1) % 7, unit="D")
        sem = diario.groupby(dom).agg(
            t_media=("T2M", "mean"), t_max=("T2M_MAX", "mean"), t_min=("T2M_MIN", "mean"),
            hr_media=("RH2M", "mean"), lluvia_power=("PRECTOTCORR", "sum"),
            dias_optimos=("optimo", "sum"), dias=("T2M", "count"),
        )
        sem.index.name = "semana"
        for mid in ids:
            filas.append(sem.reset_index().assign(municipio_id=mid))
    out = pd.concat(filas)
    out["semana"] = out["semana"].dt.date
    out.round(3).to_csv(config.PROCESADOS / "clima_semanal.csv", index=False)
    log.info("clima_semanal.csv: %d filas; último día %s", len(out), out["semana"].max())
