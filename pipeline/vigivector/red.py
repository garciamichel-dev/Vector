"""Utilidades de red: sesión HTTP con reintentos y descargas a caché."""
from __future__ import annotations

import logging
import time
from pathlib import Path

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

log = logging.getLogger("vigivector.red")

AGENTE = "VigiVector/0.1 (+https://github.com/garciamichel-dev/vector; vigilancia de dengue con datos abiertos)"


def sesion(reintentos: int = 4) -> requests.Session:
    s = requests.Session()
    retry = Retry(
        total=reintentos,
        backoff_factor=1.5,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=("GET", "HEAD", "POST"),
    )
    s.mount("https://", HTTPAdapter(max_retries=retry, pool_maxsize=16))
    s.mount("http://", HTTPAdapter(max_retries=retry, pool_maxsize=16))
    s.headers["User-Agent"] = AGENTE
    return s


def existe(s: requests.Session, url: str, timeout: int = 30) -> bool:
    try:
        r = s.head(url, timeout=timeout, allow_redirects=True)
        if r.status_code == 405:  # algunos servidores no aceptan HEAD
            r = s.get(url, timeout=timeout, stream=True)
            r.close()
        return r.status_code == 200
    except requests.RequestException as e:
        log.debug("HEAD %s falló: %s", url, e)
        return False


def descargar(s: requests.Session, url: str, destino: Path, timeout: int = 600) -> Path:
    """Descarga url a destino (si no existe ya). Escritura atómica."""
    if destino.exists() and destino.stat().st_size > 0:
        return destino
    destino.parent.mkdir(parents=True, exist_ok=True)
    tmp = destino.with_suffix(destino.suffix + ".part")
    t0 = time.time()
    with s.get(url, timeout=timeout, stream=True) as r:
        r.raise_for_status()
        with open(tmp, "wb") as f:
            for bloque in r.iter_content(1 << 20):
                f.write(bloque)
    tmp.rename(destino)
    log.info("Descargado %s (%.1f MB, %.0f s)", url, destino.stat().st_size / 1e6, time.time() - t0)
    return destino
