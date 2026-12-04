"""Secretaría de Salud (DGE/SINAVE): datos abiertos de dengue por caso.

La DGE publica cada semana una base nacional (un renglón por caso). Para cada año tomamos
la última base publicada de ese año (la más completa) y para el año en curso la más reciente.
Filtramos la Península, descartamos casos "descartados" y contamos casos por municipio de
residencia y semana epidemiológica (domingo a sábado) según fecha de inicio de síntomas.

Salida: data/processed/casos_semanales.csv  (municipio_id, semana, casos)
        data/processed/dge_fuentes.json     (qué archivo se usó por año y su fecha de corte)
"""
from __future__ import annotations

import datetime as dt
import io
import json
import logging
import zipfile

import pandas as pd

from .. import config
from ..red import descargar, existe, sesion

log = logging.getLogger("vigivector.dge")

BASE = "https://datosabiertos.salud.gob.mx/gobmx/salud/datos_abiertos/etv"
ACTUAL = [f"{BASE}/datos_abiertos_dengue.zip", f"{BASE}/datos_abiertos_dengue.csv.zip"]


def _url_historico(fecha: dt.date) -> str:
    return f"{BASE}/historicos/{fecha.year}/datos_abiertos_dengue_{fecha:%d%m%y}.zip"


def _buscar_ultima(s, anio: int, hasta: dt.date) -> tuple[str, dt.date] | None:
    """Recorre hacia atrás desde 'hasta' buscando la última base publicada del año."""
    d = hasta
    while d.year == anio and (hasta - d).days <= 70:
        url = _url_historico(d)
        if existe(s, url):
            return url, d
        d -= dt.timedelta(days=1)
    return None


def _columna(cols, *candidatas):
    mapa = {c.upper().strip(): c for c in cols}
    for c in candidatas:
        if c in mapa:
            return mapa[c]
    raise KeyError(f"Ninguna de {candidatas} en columnas {list(cols)[:40]}")


def _fechas(col: pd.Series) -> pd.Series:
    """Cada base trae su propio formato de fecha: elegimos el que interpreta más valores."""
    muestra = col.dropna().astype(str).str.strip().head(2000)
    mejor, aciertos = None, -1
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%Y/%m/%d", "%d-%m-%Y", "%m/%d/%Y"):
        n = pd.to_datetime(muestra, format=fmt, errors="coerce").notna().sum()
        if n > aciertos:
            mejor, aciertos = fmt, n
    return pd.to_datetime(col.astype(str).str.strip().str[:10], format=mejor, errors="coerce")


def _leer(zip_path) -> pd.DataFrame:
    with zipfile.ZipFile(zip_path) as z:
        nombre = [n for n in z.namelist() if n.lower().endswith(".csv")][0]
        crudo = z.read(nombre)
    for cod in ("utf-8-sig", "latin-1"):
        try:
            cab = pd.read_csv(io.BytesIO(crudo), nrows=0, encoding=cod).columns
            break
        except UnicodeDecodeError:
            continue
    c_ent = _columna(cab, "ENTIDAD_RES")
    c_mun = _columna(cab, "MUNICIPIO_RES")
    c_fec = _columna(cab, "FECHA_SIGN_SINTOMAS", "FECHA_INICIO_SINTOMAS")
    c_est = _columna(cab, "ESTATUS_CASO")
    c_id = next((c for c in cab if c.upper() == "ID_REGISTRO"), None)
    usar = [c for c in (c_id, c_ent, c_mun, c_fec, c_est) if c]
    log.info("  %s: columnas usadas %s", zip_path.name, usar)
    partes = []
    for trozo in pd.read_csv(io.BytesIO(crudo), usecols=usar, dtype=str, encoding=cod, chunksize=500_000):
        trozo[c_ent] = trozo[c_ent].str.strip().str.zfill(2)
        partes.append(trozo[trozo[c_ent].isin(config.ENTIDADES)])
    df = pd.concat(partes).rename(columns={c_ent: "ent", c_mun: "mun", c_fec: "fecha", c_est: "estatus"})
    if c_id:
        df = df.rename(columns={c_id: "id_registro"})
    df["fecha"] = _fechas(df["fecha"])
    log.info("  fechas: %s a %s (%d sin fecha válida)", df["fecha"].min(), df["fecha"].max(), int(df["fecha"].isna().sum()))
    log.info("  valores ESTATUS_CASO: %s", df["estatus"].value_counts().to_dict())
    return df


ESTATUS_VALIDOS = {"1", "2", "3"}
TOLERANCIA_INVALIDOS = 0.05


def validar(df: pd.DataFrame, nombre: str = "") -> None:
    """Detiene la etapa si la DGE cambió la codificación (plan 2.4): estatus fuera del catálogo 1/2/3,
    fechas que no se pueden leer o claves de municipio no numéricas en más del 5 % de los registros."""
    if df.empty:
        raise ValueError(f"{nombre}: la base no trae registros de la Península")
    est = df["estatus"].astype(str).str.strip()
    raros = float((~est.isin(ESTATUS_VALIDOS)).mean())
    if raros > TOLERANCIA_INVALIDOS:
        raise ValueError(f"{nombre}: {raros:.0%} de ESTATUS_CASO fuera del catálogo 1/2/3 "
                         f"(valores: {est.value_counts().head(5).to_dict()}); ¿cambió la codificación?")
    sin_fecha = float(df["fecha"].isna().mean())
    if sin_fecha > TOLERANCIA_INVALIDOS:
        raise ValueError(f"{nombre}: {sin_fecha:.0%} de fechas de inicio de síntomas ilegibles; ¿cambió el formato?")
    mun = df["mun"].astype(str).str.strip()
    no_num = float((~mun.str.fullmatch(r"\d{1,3}")).mean())
    if no_num > TOLERANCIA_INVALIDOS:
        raise ValueError(f"{nombre}: {no_num:.0%} de MUNICIPIO_RES no son claves numéricas; ¿cambió la codificación?")


def ejecutar(hoy: dt.date | None = None) -> None:
    s = sesion()
    hoy = hoy or dt.date.today()
    fuentes, tablas = {}, []
    for anio in range(config.ANIO_INICIO, hoy.year + 1):
        hasta = min(dt.date(anio, 12, 31), hoy)
        hallado = _buscar_ultima(s, anio, hasta)
        if hallado is None and anio == hoy.year:
            for url in ACTUAL:
                if existe(s, url):
                    hallado = (url, hoy)
                    break
        if hallado is None:
            log.warning("Sin base de dengue para %s", anio)
            continue
        url, corte = hallado
        # Años cerrados se cachean para siempre; el año en curso se renueva con cada corte
        destino = config.CACHE / "dge" / f"dengue_{corte:%Y%m%d}.zip"
        descargar(s, url, destino)
        df = _leer(destino)
        validar(df, destino.name)
        df["anio_base"] = anio
        tablas.append(df)
        fuentes[str(anio)] = {"url": url, "corte": corte.isoformat(), "casos_peninsula": int(len(df))}

    todo = pd.concat(tablas, ignore_index=True)
    if "id_registro" in todo:  # una base puede traer casos del año anterior: se quitan duplicados exactos
        todo = todo.sort_values("anio_base").drop_duplicates(["id_registro", "fecha", "ent", "mun"], keep="last")
    todo["estatus"] = todo["estatus"].str.strip()
    # Catálogo DGE: 1 = probable, 2 = confirmado, 3 = descartado; se excluyen descartados
    todo = todo[todo["estatus"] != "3"]
    todo = todo.dropna(subset=["fecha"])
    # Semana epidemiológica: domingo a sábado; la etiquetamos con su domingo de inicio
    todo["semana"] = (todo["fecha"] - pd.to_timedelta((todo["fecha"].dt.dayofweek + 1) % 7, unit="D")).dt.date
    todo["municipio_id"] = todo["ent"] + todo["mun"].str.strip().str.zfill(3)
    semanal = todo.groupby(["municipio_id", "semana"]).size().rename("casos").reset_index()
    semanal = semanal[semanal["semana"] >= dt.date(config.ANIO_INICIO, 1, 1)]
    semanal.to_csv(config.PROCESADOS / "casos_semanales.csv", index=False)
    (config.PROCESADOS / "dge_fuentes.json").write_text(json.dumps(fuentes, indent=2, ensure_ascii=False))
    log.info("casos_semanales.csv: %d filas, %d casos", len(semanal), int(semanal["casos"].sum()))
