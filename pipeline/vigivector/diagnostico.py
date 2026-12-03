"""Diagnóstico de fuentes (solo imprime en el registro; no escribe datos).

Uso: python -m vigivector diagnostico
"""
from __future__ import annotations

import datetime as dt
import io
import logging
import zipfile

import pandas as pd

from . import config
from .fuentes.dge import BASE, _url_historico
from .red import sesion

log = logging.getLogger("vigivector.diagnostico")


def _tamano(s, url: str) -> str:
    try:
        r = s.head(url, timeout=30, allow_redirects=True)
        return f"{r.status_code} {int(r.headers.get('content-length', 0)) / 1e6:.1f} MB"
    except Exception as e:  # noqa: BLE001
        return f"error {e}"


def ejecutar() -> None:
    s = sesion()
    # 1) Columnas y valores de la base vigente de dengue
    archivos = sorted((config.CACHE / "dge").glob("dengue_2026*.zip"))
    if archivos:
        with zipfile.ZipFile(archivos[-1]) as z:
            nombre = [n for n in z.namelist() if n.lower().endswith(".csv")][0]
            df = pd.read_csv(io.BytesIO(z.read(nombre)), dtype=str, encoding="latin-1", nrows=200_000)
        log.info("DGE columnas (%s): %s", archivos[-1].name, list(df.columns))
        for c in df.columns:
            vc = df[c].value_counts(dropna=False)
            if len(vc) <= 25:
                log.info("  %s: %s", c, vc.to_dict())
            else:
                log.info("  %s: %d valores distintos; ejemplos %s", c, len(vc), list(vc.index[:6]))
    # 2) Cortes semanales publicados (tamaño) para estimar el costo de descargarlos
    for anio in (2022, 2023, 2024, 2025, 2026):
        encontrados = []
        d = dt.date(anio, 12, 31) if anio < 2026 else dt.date.today()
        inicio = dt.date(anio, 1, 1)
        while d >= inicio and len(encontrados) < 60:
            url = _url_historico(d)
            r = s.head(url, timeout=20, allow_redirects=True)
            if r.status_code == 200:
                encontrados.append((d.isoformat(), round(int(r.headers.get("content-length", 0)) / 1e6, 1)))
            d -= dt.timedelta(days=1)
        log.info("Cortes %d: %d encontrados; %s", anio, len(encontrados), encontrados)
    # 3) MODIS (ORNL DAAC, sin clave) en Mérida
    for prod, banda in (("MOD13Q1", "250m_16_days_NDVI"), ("MOD11A2", "LST_Night_1km")):
        url = (f"https://modis.ornl.gov/rst/api/v1/{prod}/subset?latitude=20.97&longitude=-89.62"
               f"&band={banda}&startDate=A2025001&endDate=A2025060&kmAboveBelow=1&kmLeftRight=1")
        try:
            r = s.get(url, timeout=120, headers={"Accept": "application/json"})
            js = r.json() if r.ok else {}
            sub = js.get("subset", [])
            log.info("MODIS %s: HTTP %s, %d fechas; escala %s; ejemplo %s", prod, r.status_code, len(sub),
                     js.get("scale"), [(x.get("calendar_date"), x.get("data", [])[:5]) for x in sub[:2]])
        except Exception as e:  # noqa: BLE001
            log.info("MODIS %s falló: %s", prod, e)
    # 4) Turismo: búsqueda en datos.gob.mx (CKAN) y DataTur
    for q in ("ocupacion hotelera", "datatur", "actividad hotelera"):
        try:
            r = s.get("https://www.datos.gob.mx/api/3/action/package_search", params={"q": q, "rows": 8}, timeout=60)
            res = r.json().get("result", {}).get("results", []) if r.ok else []
            log.info("datos.gob.mx '%s': HTTP %s; %s", q, r.status_code,
                     [(x.get("name"), x.get("metadata_modified", "")[:10],
                       [(rs.get("format"), rs.get("url")) for rs in x.get("resources", [])[:3]]) for x in res])
        except Exception as e:  # noqa: BLE001
            log.info("datos.gob.mx '%s' falló: %s", q, e)
    for url in ("https://datatur.sectur.gob.mx/SitePages/Actividad%20Hotelera.aspx",
                "https://www.datatur.sectur.gob.mx/RAH/index.aspx",
                "https://datatur.sectur.gob.mx/RAH/Reportes/Base_de_datos_RAH.zip"):
        log.info("DataTur %s → %s", url, _tamano(s, url))
    log.info("Base DGE: %s", BASE)
