"""Cortes semanales de la DGE: lo que se sabía de cada semana en el momento de decidir.

La DGE publica cada semana una base completa (historicos/AAAA/datos_abiertos_dengue_DDMMAA.zip). Los
casos de una semana siguen llegando durante semanas después (retraso de notificación). Guardar lo que
decía cada corte permite:

1. Estimar la fracción de casos que ya está registrada d semanas después (curva de retraso) y
   corregir las semanas recientes (nowcasting).
2. Calcular las variables del modelo con los datos que realmente existían cada semana (evaluación en
   tiempo real, sin usar correcciones posteriores).
3. Seguir los serotipos (RESULTADO_PCR) con lo publicado en cada momento.

Salidas (data/processed/):
  cortes_dge.csv.gz      corte, carpeta, municipio_id, semana, casos, denv1..denv4
                         (solo semanas dentro de las 20 previas a cada corte)
  retraso_dge.csv        entidad, anio_uso, d (semanas), fraccion_registrada, semanas_usadas
  serotipos_semanales.csv entidad, semana, denv1..denv4 (base final de cada año)
"""
from __future__ import annotations

import datetime as dt
import io
import json
import logging
import os
import zipfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd

from .. import config
from ..red import descargar, sesion
from .dge import BASE, _columna, _fechas

log = logging.getLogger("vigivector.dge_cortes")

CARPETA = config.CACHE / "dge_cortes"
SEMANAS_GUARDADAS = 20
D_MAX = 12  # a partir de 12 semanas se considera completo
SEROTIPOS = {"1": "denv1", "2": "denv2", "3": "denv3", "4": "denv4"}  # catálogo DGE RESULTADO_PCR (5 = sin serotipo aislado)


def _listar(s, hoy: dt.date) -> list[tuple[dt.date, int]]:
    """Fechas de corte publicadas (se prueba cada día una sola vez; los años cerrados se recuerdan)."""
    ruta = CARPETA / "cortes.json"
    previo = json.loads(ruta.read_text()) if ruta.exists() else {"probados": {}, "cortes": []}
    probados = {int(k): dt.date.fromisoformat(v) for k, v in previo["probados"].items()}
    cortes = {(dt.date.fromisoformat(f), int(a)) for f, a in previo["cortes"]}
    pendientes = []
    for anio in range(config.ANIO_INICIO, hoy.year + 1):
        desde = probados.get(anio, dt.date(anio, 1, 1) - dt.timedelta(days=1)) + dt.timedelta(days=1)
        hasta = min(dt.date(anio, 12, 31), hoy)
        d = desde
        while d <= hasta:
            pendientes.append((d, anio))
            d += dt.timedelta(days=1)

    def probar(par):
        d, anio = par
        url = f"{BASE}/historicos/{anio}/datos_abiertos_dengue_{d:%d%m%y}.zip"
        try:
            r = s.head(url, timeout=30, allow_redirects=True)
            return par if r.status_code == 200 else None
        except Exception:  # noqa: BLE001
            return "error"

    errores = 0
    with ThreadPoolExecutor(8) as ex:
        for par, res in zip(pendientes, ex.map(probar, pendientes)):
            if res == "error":
                errores += 1
            elif res:
                cortes.add(res)
    # Días ya probados: hasta hoy - 3 (un corte puede aparecer con unos días de retraso)
    if errores == 0:
        for anio in range(config.ANIO_INICIO, hoy.year + 1):
            probados[anio] = min(dt.date(anio, 12, 31), hoy - dt.timedelta(days=3))
    CARPETA.mkdir(parents=True, exist_ok=True)
    ruta.write_text(json.dumps({"probados": {str(k): v.isoformat() for k, v in probados.items()},
                                "cortes": sorted([[f.isoformat(), a] for f, a in cortes])}))
    log.info("Cortes DGE publicados: %d (%d días probados ahora, %d errores)", len(cortes), len(pendientes), errores)
    return sorted(cortes)


def _resumen(zip_path) -> pd.DataFrame:
    """Casos (no descartados) y serotipos por municipio y semana de inicio de síntomas."""
    with zipfile.ZipFile(zip_path) as z:
        nombre = [n for n in z.namelist() if n.lower().endswith(".csv")][0]
        crudo = z.read(nombre)
    cab = pd.read_csv(io.BytesIO(crudo), nrows=0, encoding="latin-1").columns
    c_ent = _columna(cab, "ENTIDAD_RES")
    c_mun = _columna(cab, "MUNICIPIO_RES")
    c_fec = _columna(cab, "FECHA_SIGN_SINTOMAS", "FECHA_INICIO_SINTOMAS")
    c_est = _columna(cab, "ESTATUS_CASO")
    c_pcr = next((c for c in cab if c.upper().strip() == "RESULTADO_PCR"), None)
    usar = [c for c in (c_ent, c_mun, c_fec, c_est, c_pcr) if c]
    partes = []
    for t in pd.read_csv(io.BytesIO(crudo), usecols=usar, dtype=str, encoding="latin-1", chunksize=400_000):
        t[c_ent] = t[c_ent].str.strip().str.zfill(2)
        partes.append(t[t[c_ent].isin(config.ENTIDADES)])
    df = pd.concat(partes)
    df = df[df[c_est].str.strip() != "3"]
    df["fecha"] = _fechas(df[c_fec])
    df = df.dropna(subset=["fecha"])
    df["semana"] = (df["fecha"] - pd.to_timedelta((df["fecha"].dt.dayofweek + 1) % 7, unit="D")).dt.normalize()
    df["municipio_id"] = df[c_ent] + df[c_mun].str.strip().str.zfill(3)
    df["casos"] = 1
    for cod, col in SEROTIPOS.items():
        df[col] = (df[c_pcr].str.strip() == cod).astype(int) if c_pcr else 0
    return df.groupby(["municipio_id", "semana"])[["casos", *SEROTIPOS.values()]].sum().reset_index()


def _procesar_corte(s, fecha: dt.date, carpeta: int) -> pd.DataFrame | None:
    destino = CARPETA / f"{fecha}_{carpeta}.csv.gz"
    if destino.exists():
        return pd.read_csv(destino, dtype={"municipio_id": str}, parse_dates=["semana"])
    tmp = CARPETA / "tmp" / f"{fecha}_{carpeta}.zip"
    try:
        descargar(s, f"{BASE}/historicos/{carpeta}/datos_abiertos_dengue_{fecha:%d%m%y}.zip", tmp)
        r = _resumen(tmp)
    except Exception as e:  # noqa: BLE001
        log.warning("Corte %s (%d) no se pudo procesar: %s", fecha, carpeta, e)
        return None
    finally:
        tmp.unlink(missing_ok=True)
    r.to_csv(destino, index=False, compression="gzip")
    return r


def _curva_retraso(cortes: pd.DataFrame) -> pd.DataFrame:
    """Fracción de los casos finales que ya estaba registrada d semanas después de cada semana.

    "Final" = el último corte de la misma carpeta (año) publicado al menos D_MAX semanas después.
    Para usar la curva en el año Y solo se usan semanas de años anteriores (sin fuga de información).
    """
    c = cortes.copy()
    c["entidad"] = c["municipio_id"].str[:2]
    c["d"] = (c["corte"] - c["semana"]).dt.days // 7
    por_ent = c.groupby(["entidad", "carpeta", "corte", "semana", "d"])["casos"].sum().reset_index()
    ultimo = por_ent.groupby("carpeta")["corte"].max()
    por_ent["corte_final"] = por_ent["carpeta"].map(ultimo)
    final = (por_ent[por_ent["corte"] == por_ent["corte_final"]]
             .set_index(["entidad", "semana"])["casos"].rename("final"))
    por_ent = por_ent.join(final, on=["entidad", "semana"])
    ok = (por_ent["corte_final"] - por_ent["semana"]).dt.days >= 7 * D_MAX
    por_ent = por_ent[ok & (por_ent["d"] >= 0) & (por_ent["d"] < D_MAX) & (por_ent["final"] > 0)]
    filas = []
    anios = sorted(set(cortes["carpeta"])) + [max(cortes["carpeta"]) + 1]
    for anio_uso in anios:
        prev = por_ent[por_ent["semana"].dt.year < anio_uso]
        for ent in config.ENTIDADES:
            e = prev[prev["entidad"] == ent]
            for d in range(D_MAX):
                x = e[e["d"] == d]
                frac = x["casos"].sum() / x["final"].sum() if x["final"].sum() > 0 else np.nan
                filas.append((ent, anio_uso, d, round(float(min(frac, 1.0)), 4) if frac == frac else np.nan,
                              int(x["semana"].nunique())))
    return pd.DataFrame(filas, columns=["entidad", "anio_uso", "d", "fraccion_registrada", "semanas_usadas"])


def _serotipos_finales() -> None:
    """Serotipos por entidad y semana con la base final de cada año (la misma que usa dge.py)."""
    fuentes = json.loads((config.PROCESADOS / "dge_fuentes.json").read_text())
    partes = []
    for info in fuentes.values():
        zip_path = config.CACHE / "dge" / f"dengue_{info['corte'].replace('-', '')}.zip"
        if zip_path.exists():
            r = _resumen(zip_path)
            partes.append(r)
    if not partes:
        return
    df = pd.concat(partes)
    df["entidad"] = df["municipio_id"].str[:2]
    df = df.groupby(["entidad", "semana"])[list(SEROTIPOS.values())].max().reset_index()
    df.to_csv(config.PROCESADOS / "serotipos_semanales.csv", index=False)
    log.info("serotipos_semanales.csv: %d filas; PCR positivos por serotipo %s", len(df),
             df[list(SEROTIPOS.values())].sum().to_dict())


def ejecutar(hoy: dt.date | None = None, serotipos: bool | None = None) -> None:
    """serotipos: también regenera serotipos_semanales.csv (variable experimental, fuera de producción desde la 0.4)."""
    hoy = hoy or dt.date.today()
    s = sesion()
    cortes = _listar(s, hoy)
    tablas = []
    with ThreadPoolExecutor(4) as ex:
        for (fecha, carpeta), r in zip(cortes, ex.map(lambda fc: _procesar_corte(s, *fc), cortes)):
            if r is None or r.empty:
                continue
            r["corte"] = pd.Timestamp(fecha)
            r["carpeta"] = carpeta
            tablas.append(r)
    todo = pd.concat(tablas, ignore_index=True)
    todo["semana"] = pd.to_datetime(todo["semana"])
    # Solo las semanas recientes respecto a cada corte (las que sirven para decidir)
    reciente = (todo["corte"] - todo["semana"]).dt.days < 7 * SEMANAS_GUARDADAS
    guardar = todo[reciente & (todo["semana"] <= todo["corte"])]
    cols = ["corte", "carpeta", "municipio_id", "semana", "casos", *SEROTIPOS.values()]
    guardar[cols].sort_values(["corte", "municipio_id", "semana"]).to_csv(
        config.PROCESADOS / "cortes_dge.csv.gz", index=False, compression="gzip",
        date_format="%Y-%m-%d")
    curva = _curva_retraso(todo)
    curva.to_csv(config.PROCESADOS / "retraso_dge.csv", index=False)
    ult = curva[curva["anio_uso"] == curva["anio_uso"].max()]
    log.info("cortes_dge.csv.gz: %d filas de %d cortes. Fracción registrada (año %d): %s", len(guardar),
             len(tablas), int(curva["anio_uso"].max()),
             {e: ult[ult["entidad"] == e].set_index("d")["fraccion_registrada"].round(2).tolist()[:6]
              for e in config.ENTIDADES})
    if serotipos if serotipos is not None else os.environ.get("VV_EXPERIMENTAL") == "1":
        _serotipos_finales()
    _diccionario(s)


def _diccionario(s) -> None:
    """Intenta leer el catálogo oficial de RESULTADO_PCR (solo para documentar; no es indispensable)."""
    for nombre in ("diccionario_datos_dengue.zip", "diccionario_de_datos_dengue.zip"):
        destino = config.CACHE / "dge" / nombre
        try:
            descargar(s, f"{BASE}/{nombre}", destino)
        except Exception:  # noqa: BLE001
            continue
        try:
            with zipfile.ZipFile(destino) as z:
                for n in z.namelist():
                    if n.lower().endswith((".xlsx", ".xls")):
                        hojas = pd.read_excel(io.BytesIO(z.read(n)), sheet_name=None, header=None)
                        for hoja, t in hojas.items():
                            txt = t.astype(str).agg(" ".join, axis=1)
                            sel = txt[txt.str.contains("PCR|DENV|SEROTIPO", case=False, regex=True)]
                            if len(sel):
                                log.info("Diccionario DGE (%s / %s): %s", n, hoja, sel.head(12).tolist())
        except Exception as e:  # noqa: BLE001
            log.info("No se pudo leer el diccionario DGE: %s", e)
        return
    log.info("Diccionario DGE no encontrado en %s", BASE)
