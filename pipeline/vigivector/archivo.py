"""Archivo fuera de Git (plan 5): lo pesado que no hace falta para que el sitio funcione se publica en GitHub
Releases en lugar de versionarse en cada corrida.

  - Mapas por colonia de semanas antiguas: el sitio solo muestra las últimas SEMANAS_COLONIAS semanas en la
    línea de tiempo. Las anteriores se guardan como Parquet (una fila por colonia) en la release
    «archivo-colonias» y se borran de public/data/v1/riesgo/<fecha>/colonias/. El IRV municipal de cada semana
    (riesgo/<fecha>/municipios.json, pequeño) sigue en Git.
  - Descargas completas del histórico (pronósticos vs. casos reales por año y último corte de casos): cambian en
    cada corrida y son archivos comprimidos que Git no puede comprimir por diferencias. Van a la release
    «descargas-historico» (se reemplazan en cada corrida).

Los archivos quedan en pipeline/.archivo/ (no se sube a Git); el workflow datos.yml los sube con `gh release
upload --clobber`. Si la subida falla, la corrida no falla: los datos siguen en el historial de Git.
"""
from __future__ import annotations

import json
import logging
import os
import shutil
from pathlib import Path

import pandas as pd

from . import config

log = logging.getLogger("vigivector.archivo")

CARPETA = Path(os.environ.get("VV_ARCHIVO", config.RAIZ_PIPELINE / ".archivo"))
REPO = "garciamichel-dev/Vector"
RELEASE_COLONIAS = "archivo-colonias"
RELEASE_DESCARGAS = "descargas-historico"
URL_DESCARGAS = f"https://github.com/{REPO}/releases/download/{RELEASE_DESCARGAS}"
SEMANAS_COLONIAS = 9   # vigente + las 8 semanas de la línea de tiempo del mapa (exportar.SEMANAS_HISTORIA_MAPA)


def tabla_colonias(carpeta: Path, fecha: str) -> pd.DataFrame:
    """Une los JSON por municipio de una semana en una tabla plana (una fila por colonia)."""
    filas = []
    for archivo in sorted(carpeta.glob("*.json")):
        for ageb, p in json.loads(archivo.read_text()).items():
            fila = {"semana": fecha, "municipio_id": archivo.stem, "ageb_id": ageb}
            for k, v in p.items():
                if k in ("id",):
                    continue
                if isinstance(v, dict):
                    fila.update({f"{k}_{kk}": vv for kk, vv in v.items()})
                elif isinstance(v, list):
                    fila.update({f"{k}_{x.get('horizonte_dias')}d": x.get("irv") for x in v if isinstance(x, dict)})
                else:
                    fila[k] = v
            filas.append(fila)
    return pd.DataFrame(filas)


def archivar_colonias(salida: Path | None = None, conservar: int = SEMANAS_COLONIAS) -> list[str]:
    """Pasa a Parquet los mapas por colonia de las semanas fuera de la línea de tiempo y los borra del sitio.

    Devuelve las semanas archivadas. Solo borra una semana si su Parquet se escribió y se pudo releer."""
    riesgo = (salida or config.SALIDA_WEB) / "riesgo"
    if not riesgo.exists():
        return []
    semanas = sorted(d.name for d in riesgo.iterdir() if (d / "colonias").is_dir())
    viejas = semanas[:-conservar] if len(semanas) > conservar else []
    destino = CARPETA / "colonias"
    archivadas = []
    for fecha in viejas:
        tabla = tabla_colonias(riesgo / fecha / "colonias", fecha)
        ruta = destino / f"colonias_{fecha}.parquet"
        destino.mkdir(parents=True, exist_ok=True)
        tabla.to_parquet(ruta, index=False, compression="zstd")
        if len(pd.read_parquet(ruta)) != len(tabla):
            log.warning("Parquet de %s incompleto: no se borra la carpeta", fecha)
            continue
        shutil.rmtree(riesgo / fecha / "colonias")
        archivadas.append(fecha)
        log.info("Colonias %s archivadas (%d filas) → %s", fecha, len(tabla), ruta.name)
    return archivadas


def semanas_con_colonias(salida: Path | None = None) -> list[str]:
    riesgo = (salida or config.SALIDA_WEB) / "riesgo"
    return sorted(d.name for d in riesgo.iterdir() if (d / "colonias").is_dir()) if riesgo.exists() else []
