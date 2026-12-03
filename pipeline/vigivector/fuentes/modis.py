"""MODIS (NASA): vegetación (NDVI, MOD13Q1, 250 m, cada 16 días) y temperatura nocturna de la
superficie (LST noche, MOD11A2, 1 km, cada 8 días), vía el servicio REST del ORNL DAAC (sin clave).

Para no saturar el servicio se usan las mismas celdas que NASA POWER (~0.5°): se promedia una ventana
de 11 × 11 km centrada en la cabecera más poblada de cada celda. La descarga es incremental y tiene un
tiempo máximo por corrida; lo que falte se completa en las siguientes.

Salida: data/processed/modis_semanal.csv  (municipio_id, semana, ndvi, lst_noche_c)
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd

from .. import config
from ..red import sesion
from .power import _celda

log = logging.getLogger("vigivector.modis")

API = "https://modis.ornl.gov/rst/api/v1"
PRODUCTOS = {
    "ndvi": ("MOD13Q1", "250m_16_days_NDVI", 0.0001, (-2000, 10000)),
    "lst_noche": ("MOD11A2", "LST_Night_1km", 0.02, (7500, 65535)),
}
KM = 5                 # ventana de ±5 km
FECHAS_POR_PETICION = 10
TIEMPO_MAXIMO_S = 25 * 60


def _fechas_producto(s, prod: str, lat: float, lon: float) -> list[str]:
    r = s.get(f"{API}/{prod}/dates", params={"latitude": lat, "longitude": lon}, timeout=120,
              headers={"Accept": "application/json"})
    r.raise_for_status()
    return [d["modis_date"] for d in r.json()["dates"]]


def _bloque(s, prod: str, banda: str, lat: float, lon: float, fechas: list[str]) -> dict[str, list[int]]:
    r = s.get(f"{API}/{prod}/subset", timeout=300, headers={"Accept": "application/json"}, params={
        "latitude": lat, "longitude": lon, "band": banda, "startDate": fechas[0], "endDate": fechas[-1],
        "kmAboveBelow": KM, "kmLeftRight": KM,
    })
    r.raise_for_status()
    return {x["calendar_date"]: x["data"] for x in r.json().get("subset", [])}


def ejecutar(hoy: dt.date | None = None) -> None:
    hoy = hoy or dt.date.today()
    t0 = time.time()
    munis = json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]
    censo = pd.read_csv(config.PROCESADOS / "censo_municipios.csv", dtype={"id": str}).set_index("id")["poblacion"]
    celdas: dict[tuple, list[dict]] = {}
    for f in munis:
        p = f["properties"]
        celdas.setdefault(_celda(p["lat"], p["lon"]), []).append(p)
    # Punto representativo de cada celda: el municipio más poblado
    puntos = {c: max(ps, key=lambda p: censo.get(p["id"], 0) or 0) for c, ps in celdas.items()}
    cache = config.CACHE / "modis"
    cache.mkdir(parents=True, exist_ok=True)
    s = sesion()
    inicio = f"A{config.ANIO_INICIO}001"
    tareas = []
    for var, (prod, banda, _esc, _rango) in PRODUCTOS.items():
        ref = next(iter(puntos.values()))
        try:
            todas = [d for d in _fechas_producto(s, prod, ref["lat"], ref["lon"]) if d >= inicio]
        except Exception as e:  # noqa: BLE001
            log.warning("MODIS %s: no se pudo obtener el calendario: %s", prod, e)
            continue
        for c, p in puntos.items():
            ruta = cache / f"{var}_{c[0]}_{c[1]}.json"
            datos = json.loads(ruta.read_text()) if ruta.exists() else {}
            faltan = [d for d in todas if d not in datos.get("_modis", [])]
            for i in range(0, len(faltan), FECHAS_POR_PETICION):
                tareas.append((var, prod, banda, c, p, faltan[i:i + FECHAS_POR_PETICION]))
    log.info("MODIS: %d peticiones pendientes (%d celdas)", len(tareas), len(puntos))

    resultados: dict[tuple, dict] = {}

    def correr(t):
        var, prod, banda, c, p, fechas = t
        if time.time() - t0 > TIEMPO_MAXIMO_S:
            return t, None
        try:
            return t, _bloque(s, prod, banda, p["lat"], p["lon"], fechas)
        except Exception as e:  # noqa: BLE001
            log.info("MODIS %s %s: %s", prod, fechas[0], str(e)[:120])
            return t, None

    with ThreadPoolExecutor(4) as ex:
        for t, res in ex.map(correr, tareas):
            if res is None:
                continue
            var, prod, banda, c, p, fechas = t
            ruta = cache / f"{var}_{c[0]}_{c[1]}.json"
            datos = resultados.setdefault(ruta.name, json.loads(ruta.read_text()) if ruta.exists() else {"_modis": []})
            _esc, (lo, hi) = PRODUCTOS[var][2], PRODUCTOS[var][3]
            for fecha, valores in res.items():
                v = np.array(valores, dtype=float)
                v = v[(v >= lo) & (v <= hi)]
                datos[fecha] = round(float(v.mean() * _esc), 4) if len(v) else None
            datos["_modis"] = sorted(set(datos["_modis"]) | set(fechas))
    for nombre, datos in resultados.items():
        (cache / nombre).write_text(json.dumps(datos))
    if time.time() - t0 > TIEMPO_MAXIMO_S:
        log.warning("MODIS: tiempo máximo alcanzado; se completará en la próxima corrida")

    # Serie semanal por municipio: el último compuesto disponible en cada semana
    filas = []
    for c, ps in celdas.items():
        series = {}
        for var in PRODUCTOS:
            ruta = cache / f"{var}_{c[0]}_{c[1]}.json"
            if not ruta.exists():
                continue
            d = {k: v for k, v in json.loads(ruta.read_text()).items() if not k.startswith("_") and v is not None}
            if d:
                series[var] = pd.Series(list(d.values()), index=pd.to_datetime(list(d.keys())), dtype=float).sort_index()
        if not series:
            continue
        semanas = pd.date_range(f"{config.ANIO_INICIO}-01-05", hoy, freq="7D")
        df = pd.DataFrame(index=semanas)
        for var, serie in series.items():
            # El compuesto cubre 8 o 16 días desde su fecha: se considera disponible al terminar
            dias = 16 if var == "ndvi" else 8
            disponible = serie.copy()
            disponible.index = disponible.index + pd.Timedelta(days=dias)
            # Se arrastra el último compuesto como máximo 4 semanas (si el servicio deja de publicar, queda vacío)
            df[var] = disponible.reindex(df.index.union(disponible.index)).sort_index().ffill(limit=4).reindex(df.index)
        if "lst_noche" in df:
            df["lst_noche_c"] = df.pop("lst_noche") - 273.15
        for p in ps:
            x = df.copy()
            x["municipio_id"] = p["id"]
            filas.append(x.rename_axis("semana").reset_index())
    if filas:
        out = pd.concat(filas, ignore_index=True)
        cols = [c for c in ("ndvi", "lst_noche_c") if c in out]
        out = out[["municipio_id", "semana"] + cols]
        out[cols] = out[cols].round(4)
        out.to_csv(config.PROCESADOS / "modis_semanal.csv", index=False)
        log.info("modis_semanal.csv: %d filas; cobertura %s", len(out),
                 {c: round(float(out[c].notna().mean()), 3) for c in ("ndvi", "lst_noche_c") if c in out})
