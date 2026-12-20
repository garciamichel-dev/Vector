"""NASA GPM IMERG: lluvia diaria satelital (~10 km) recortada a la Península vía OPeNDAP.

Requiere cuenta NASA Earthdata (variables EARTHDATA_USERNAME / EARTHDATA_PASSWORD) y la
aplicación "NASA GESDISC DATA ARCHIVE" autorizada en el perfil de Earthdata.

- Historia: producto Final (GPM_3IMERGDF, latencia ~3.5 meses, mejor calidad, ajustado con pluviómetros).
- Resto: producto Late (GPM_3IMERGDL, latencia ~14 h).

NASA terminó el registro Final V07 el 30-sep-2025 (sus insumos pasaron a V08) y el Final V08 aún no
se publica. Por eso desde el 1-oct-2025 se usa Late V07. En cada corrida se prueba una sola vez si
ya existe el Final V08; cuando aparezca, se usa automáticamente para los meses que cubra.

Salida: data/processed/lluvia_semanal.csv (municipio_id, semana, lluvia_mm, lluvia_max_dia, dias_lluvia, producto)
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd
from shapely.geometry import Point, shape

from .. import config

log = logging.getLogger("vigivector.imerg")

OPENDAP = "https://gpm1.gesdisc.eosdis.nasa.gov/opendap/GPM_L3"
PRODUCTOS = {
    "final": ("GPM_3IMERGDF.07", "3B-DAY.MS.MRG.3IMERG.{d:%Y%m%d}-S000000-E235959.{v}.nc4"),
    "final08": ("GPM_3IMERGDF.08", "3B-DAY.MS.MRG.3IMERG.{d:%Y%m%d}-S000000-E235959.{v}.nc4"),
    "late": ("GPM_3IMERGDL.07", "3B-DAY-L.MS.MRG.3IMERG.{d:%Y%m%d}-S000000-E235959.{v}.nc4"),
}
VERSIONES = {"final": ("V07B", "V07C", "V07A"), "final08": ("V08A", "V08B", "V08C"),
             "late": ("V07B", "V07C", "V07A")}
LATENCIA_FINAL_DIAS = 110
FIN_FINAL_V07 = dt.date(2025, 9, 30)  # último día del registro Final V07
# Semanas con menos días válidos se descartan (se usa la lluvia de NASA POWER en su lugar)
MIN_DIAS_SEMANA = 5

# Índices de la malla global 0.1°: centro de celda = -179.95 + 0.1·i (lon), -89.95 + 0.1·j (lat)
I0 = int(round((config.BBOX["lon_min"] + 179.95) / 0.1))
I1 = int(round((config.BBOX["lon_max"] + 179.95) / 0.1))
J0 = int(round((config.BBOX["lat_min"] + 89.95) / 0.1))
J1 = int(round((config.BBOX["lat_max"] + 89.95) / 0.1))
LONS = -179.95 + 0.1 * np.arange(I0, I1 + 1)
LATS = -89.95 + 0.1 * np.arange(J0, J1 + 1)

_FILA = re.compile(r"^(?:[\w.]*)?((?:\[\d+\])+),\s*(.*)$")


class _Cliente:
    def __init__(self):
        self._nueva_sesion()
        self._candado = threading.Lock()
        self.version: dict[str, str] = {}
        self.orden_lon_lat: bool | None = None
        self.fallidos = 0

    def _nueva_sesion(self) -> None:
        import earthaccess
        # urs.earthdata.nasa.gov a veces tarda más que el tiempo de espera de earthaccess (10 s): se reintenta
        ultimo = None
        for intento in range(4):
            try:
                earthaccess.login(strategy="environment")
                ultimo = None
                break
            except Exception as e:  # noqa: BLE001
                ultimo = e
                log.warning("Earthdata: inicio de sesión falló (intento %d/4): %s", intento + 1, str(e)[:160])
                if intento < 3:
                    time.sleep(10 * (intento + 1))
        if ultimo is not None:
            raise RuntimeError(f"Earthdata no respondió al iniciar sesión: {str(ultimo)[:160]}") from ultimo
        self.s = earthaccess.get_requests_https_session()
        from requests.adapters import HTTPAdapter
        from urllib3.util.retry import Retry
        reintento = Retry(total=6, backoff_factor=2, status_forcelist=(429, 500, 502, 503, 504), allowed_methods=("GET",))
        self.s.mount("https://", HTTPAdapter(max_retries=reintento, pool_maxsize=8))

    def _url(self, producto: str, d: dt.date, version: str) -> str:
        carpeta, archivo = PRODUCTOS[producto]
        return f"{OPENDAP}/{carpeta}/{d:%Y}/{d:%m}/{archivo.format(d=d, v=version)}"

    def _detectar(self, producto: str, d: dt.date) -> None:
        """Encuentra la versión publicada y el orden de dimensiones (lee el .dds una vez)."""
        with self._candado:
            if producto not in self.version:
                self._detectar_sin_candado(producto, d)

    def _detectar_sin_candado(self, producto: str, d: dt.date) -> None:
        for v in VERSIONES[producto]:
            r = self.s.get(self._url(producto, d, v) + ".dds", timeout=120)
            if r.status_code == 200:
                self.version[producto] = v
                m = re.search(r"precipitation\[(\w+) = \d+\]\[(\w+) = \d+\]\[(\w+) = \d+\]", r.text)
                if m:
                    self.orden_lon_lat = m.group(2) == "lon"
                log.info("IMERG %s versión %s; dims %s", producto, v, m.groups() if m else r.text[:200])
                return
            log.info("IMERG %s %s → HTTP %s", producto, v, r.status_code)
        raise RuntimeError(f"No se encontró IMERG {producto} para {d}. ¿Autorizaste GES DISC en Earthdata?")

    def disponible(self, producto: str, d: dt.date) -> bool:
        """True si el producto existe para ese día (una sola consulta; no cuenta como fallo)."""
        try:
            self._detectar(producto, d)
            return True
        except Exception as e:
            log.info("IMERG %s aún no disponible (%s)", producto, str(e)[:120])
            return False

    def dia(self, producto: str, d: dt.date) -> np.ndarray | None:
        """Como _dia, pero un día que falla no detiene la descarga: se reintenta en la próxima corrida."""
        for intento in range(2):
            try:
                return self._dia(producto, d)
            except Exception as e:
                if "401" in str(e) and intento == 0:
                    with self._candado:
                        log.info("IMERG: sesión de Earthdata expirada, renovando")
                        self._nueva_sesion()
                    continue
                self.fallidos += 1
                log.warning("IMERG %s %s falló: %s", producto, d, str(e)[:200])
                return None
        return None

    def _dia(self, producto: str, d: dt.date) -> np.ndarray | None:
        """Matriz [lat, lon] de lluvia (mm/día) para la caja de la Península."""
        self._detectar(producto, d)
        if self.orden_lon_lat is False:
            sub = f"[0:0][{J0}:{J1}][{I0}:{I1}]"
        else:
            sub = f"[0:0][{I0}:{I1}][{J0}:{J1}]"
        # NASA cambia la versión del archivo sin aviso (p. ej. Late V07B → V07C en mar-2026):
        # si el día no existe con la versión detectada, se prueban las demás.
        actual = self.version[producto]
        for v in (actual,) + tuple(x for x in VERSIONES[producto] if x != actual):
            url = self._url(producto, d, v) + ".ascii?precipitation" + sub
            r = self.s.get(url, timeout=120)
            if r.status_code != 404:
                break
        if r.status_code == 404:
            return None
        r.raise_for_status()
        if v != actual:
            with self._candado:
                self.version[producto] = v
        filas = []
        for linea in r.text.splitlines():
            linea = linea.strip()
            # Formato Hyrax: "precipitation.precipitation[precipitation.time=..][precipitation.lon=-92.65], v1, v2, ..."
            # o bien "[0][3], v1, v2, ..."
            if linea.startswith("precipitation.precipitation[") or _FILA.match(linea):
                cierre = linea.rfind("]")
                valores = linea[cierre + 1:].lstrip(", ").split(",")
                if len(valores) > 1:
                    filas.append([float(x) for x in valores])
        a = np.array(filas, dtype=float)
        if self.orden_lon_lat is not False:
            a = a.T  # (lon, lat) → (lat, lon)
        if a.shape != (len(LATS), len(LONS)):
            raise ValueError(f"Forma inesperada {a.shape} en {url}\nRespuesta ({r.headers.get('content-type')}):\n{r.text[:1500]}")
        a[a < 0] = np.nan
        return a


def _mes(cliente: _Cliente, producto: str, anio: int, mes: int, hasta: dt.date) -> dict:
    """Descarga (o lee de caché) todos los días disponibles de un mes."""
    cache = config.CACHE / "imerg" / f"{producto}_{anio}{mes:02d}.npz"
    previos = {}
    if cache.exists():
        z = np.load(cache)
        previos = {dt.date.fromisoformat(k): z[k] for k in z.files}
    dias = [dt.date(anio, mes, 1) + dt.timedelta(n) for n in range(31)]
    dias = [d for d in dias if d.month == mes and d <= hasta and d not in previos]
    if dias:
        with ThreadPoolExecutor(4) as ex:
            for d, a in zip(dias, ex.map(lambda d: cliente.dia(producto, d), dias)):
                if a is not None:
                    previos[d] = a
        cache.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(cache, **{d.isoformat(): a for d, a in previos.items()})
        log.info("IMERG %s %d-%02d: %d días", producto, anio, mes, len(previos))
    return previos


def _celdas_por_municipio() -> dict[str, list[tuple[int, int]]]:
    munis = json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]
    mal_lon, mal_lat = np.meshgrid(LONS, LATS)
    salida = {}
    for f in munis:
        g = shape(f["geometry"])
        minx, miny, maxx, maxy = g.bounds
        cand = np.argwhere((mal_lon >= minx) & (mal_lon <= maxx) & (mal_lat >= miny) & (mal_lat <= maxy))
        dentro = [(int(j), int(i)) for j, i in cand if g.contains(Point(LONS[i], LATS[j]))]
        if not dentro:  # municipio más chico que una celda: la celda más cercana
            p = f["properties"]
            dentro = [(int(np.abs(LATS - p["lat"]).argmin()), int(np.abs(LONS - p["lon"]).argmin()))]
        salida[f["properties"]["id"]] = dentro
    return salida


def ejecutar(hoy: dt.date | None = None) -> None:
    hoy = hoy or dt.date.today()
    try:
        cliente = _Cliente()
    except RuntimeError as e:
        previo = config.PROCESADOS / "lluvia_semanal.csv"
        if "Earthdata no respondió" in str(e) and previo.exists() and previo.stat().st_size > 0:
            # La lluvia de NASA POWER cubre las semanas que falten; la vigilancia marca IMERG como atrasada
            raise config.EtapaOmitida(f"{e}. Se conserva la copia previa de lluvia_semanal.csv") from e
        raise
    corte_final = min(hoy - dt.timedelta(days=LATENCIA_FINAL_DIAS), FIN_FINAL_V07)
    # Final V08 (cuando NASA lo publique) para los meses posteriores al fin del V07
    usar_v08 = cliente.disponible("final08", FIN_FINAL_V07 + dt.timedelta(days=1))
    corte_v08 = hoy - dt.timedelta(days=LATENCIA_FINAL_DIAS)
    dias: dict[dt.date, tuple[np.ndarray, str]] = {}
    mes = dt.date(config.ANIO_INICIO, 1, 1)
    while mes <= hoy:
        fin_mes = (mes.replace(day=28) + dt.timedelta(days=4)).replace(day=1) - dt.timedelta(days=1)
        if mes <= corte_final:
            for d, a in _mes(cliente, "final", mes.year, mes.month, corte_final).items():
                dias[d] = (a, "final")
        elif usar_v08 and mes <= corte_v08:
            for d, a in _mes(cliente, "final08", mes.year, mes.month, corte_v08).items():
                dias[d] = (a, "final")
        if fin_mes > corte_final:
            for d, a in _mes(cliente, "late", mes.year, mes.month, hoy - dt.timedelta(days=1)).items():
                dias.setdefault(d, (a, "late"))  # Final tiene prioridad
        mes = (mes.replace(day=28) + dt.timedelta(days=4)).replace(day=1)

    if cliente.fallidos:
        log.warning("IMERG: %d días fallaron y se reintentarán en la próxima corrida", cliente.fallidos)
    celdas = _celdas_por_municipio()
    filas = []
    for d, (a, prod) in sorted(dias.items()):
        for mid, cs in celdas.items():
            vals = [a[j, i] for j, i in cs]
            filas.append((mid, d, float(np.nanmean(vals)) if np.isfinite(vals).any() else np.nan, prod))
    diario = pd.DataFrame(filas, columns=["municipio_id", "fecha", "lluvia", "producto"])
    diario["fecha"] = pd.to_datetime(diario["fecha"])
    diario["semana"] = (diario["fecha"] - pd.to_timedelta((diario["fecha"].dt.dayofweek + 1) % 7, unit="D")).dt.date
    sem = diario.groupby(["municipio_id", "semana"]).agg(
        lluvia_mm=("lluvia", "sum"), lluvia_max_dia=("lluvia", "max"),
        dias_lluvia=("lluvia", lambda x: int((x > 1).sum())), dias_imerg=("lluvia", "count"),
        producto=("producto", lambda x: "late" if (x == "late").any() else "final"),
    ).reset_index()
    # Semana con días faltantes: la suma se lleva a 7 días; con muy pocos días se descarta
    pocos = sem["dias_imerg"] < MIN_DIAS_SEMANA
    escala = 7 / sem["dias_imerg"].clip(lower=1)
    sem["lluvia_mm"] = (sem["lluvia_mm"] * escala).where(~pocos)
    sem.loc[pocos, ["lluvia_max_dia", "dias_lluvia"]] = np.nan
    sem.round(2).to_csv(config.PROCESADOS / "lluvia_semanal.csv", index=False)
    log.info("lluvia_semanal.csv: %d filas; último día %s", len(sem), max(dias))
