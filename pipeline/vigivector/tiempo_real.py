"""Casos "en tiempo real": lo que se sabía de cada semana el día en que se tomó la decisión.

Para la semana de referencia t (domingo) la decisión se toma al terminar la semana (t + 7 días). Se usa
el último corte de la DGE publicado hasta ese día. Como los casos de las semanas recientes siguen
llegando, se corrigen dividiendo entre la fracción que normalmente ya está registrada d semanas después
(curva de retraso estimada solo con años anteriores; ver fuentes/dge_cortes.py):

    casos_corregidos(semana w) = casos_en_el_corte(w) / fracción_registrada(entidad, d)

Esto permite (1) usar la semana t-1, que antes se descartaba por incompleta, y (2) evaluar el modelo
con datos tan incompletos como los que realmente había, sin la ventaja de conocer correcciones futuras.
"""
from __future__ import annotations

import logging

import numpy as np
import pandas as pd

from . import config

log = logging.getLogger("vigivector.tiempo_real")

K_MAX = 11              # semanas hacia atrás que se reconstruyen (t-0 ... t-11)
FRACCION_MINIMA = 0.15  # evita que una semana casi vacía se multiplique demasiado
DIAS_DECISION = 7       # la decisión de la semana t se toma el domingo siguiente


def _leer():
    ruta = config.PROCESADOS / "cortes_dge.csv.gz"
    ruta_r = config.PROCESADOS / "retraso_dge.csv"
    if not ruta.exists() or not ruta_r.exists():
        return None, None
    c = pd.read_csv(ruta, dtype={"municipio_id": str}, parse_dates=["corte", "semana"])
    r = pd.read_csv(ruta_r, dtype={"entidad": str})
    return c, r


def tabla(semanas: pd.DatetimeIndex, municipios: list[str]) -> pd.DataFrame | None:
    """Casos tal como se conocían, por municipio (clave de la DGE), semana de referencia t y rezago k.

    Columnas: municipio_id, semana (t), k, asof (casos en el corte), d (semanas de retraso),
    nc (casos corregidos por retraso), corte (fecha del corte usado).
    """
    c, retraso = _leer()
    if c is None or c.empty:
        return None
    cortes = c[["corte", "carpeta"]].drop_duplicates()
    por_carpeta = {f: np.sort(g["corte"].values) for f, g in cortes.groupby("carpeta")}
    filas = []
    for t in semanas:
        decision = np.datetime64(t + pd.Timedelta(days=DIAS_DECISION))
        for k in range(K_MAX + 1):
            w = t - pd.Timedelta(weeks=k)
            for f in (w.year, w.year + 1):
                arr = por_carpeta.get(f)
                if arr is None:
                    continue
                i = np.searchsorted(arr, decision, side="right") - 1
                if i >= 0:
                    filas.append((t, k, w, f, pd.Timestamp(arr[i])))
    if not filas:
        return None
    T = pd.DataFrame(filas, columns=["semana", "k", "semana_caso", "carpeta", "corte"])
    # Malla completa por municipio: un municipio sin fila en el corte tiene 0 casos esa semana
    M = T.merge(pd.DataFrame({"municipio_id": municipios}), how="cross")
    M = M.merge(c[["corte", "carpeta", "municipio_id", "semana", "casos"]].rename(columns={"semana": "semana_caso"}),
                on=["corte", "carpeta", "municipio_id", "semana_caso"], how="left")
    M["casos"] = M["casos"].fillna(0)
    # Si la semana aparece en dos carpetas (cambio de año), se toma la mayor (sin sumar duplicados)
    idx = M.groupby(["municipio_id", "semana", "k"])["casos"].idxmax()
    A = M.loc[idx, ["municipio_id", "semana", "k", "semana_caso", "corte", "casos"]].rename(columns={"casos": "asof"})
    A["d"] = ((A["corte"] - A["semana_caso"]).dt.days // 7).clip(lower=0)
    # Fracción registrada por entidad, año de uso y retraso (estimada con años anteriores)
    A["entidad"] = A["municipio_id"].str[:2]
    A["anio_uso"] = A["semana"].dt.year
    r = retraso.dropna(subset=["fraccion_registrada"])
    # Para años sin curva propia (los primeros) se usa la primera curva disponible
    primera = r[r["anio_uso"] == r["anio_uso"].min()]
    A = A.merge(r[["entidad", "anio_uso", "d", "fraccion_registrada"]], on=["entidad", "anio_uso", "d"], how="left")
    faltan = A["fraccion_registrada"].isna() & (A["d"] < 12)
    if faltan.any():
        alt = A.loc[faltan, ["entidad", "d"]].merge(primera[["entidad", "d", "fraccion_registrada"]],
                                                    on=["entidad", "d"], how="left")["fraccion_registrada"].values
        A.loc[faltan, "fraccion_registrada"] = alt
    A["fraccion_registrada"] = A["fraccion_registrada"].where(A["d"] < 12, 1.0).fillna(1.0)
    A["nc"] = A["asof"] / A["fraccion_registrada"].clip(lower=FRACCION_MINIMA)
    log.info("Tiempo real: %d semanas de referencia con corte disponible (desde %s)",
             A["semana"].nunique(), A["semana"].min().date())
    return A[["municipio_id", "semana", "k", "asof", "d", "nc", "corte"]]


def serotipos(semanas: pd.DatetimeIndex) -> pd.DataFrame | None:
    """Por entidad y semana t: PCR positivos de las 8 semanas previas (según el corte disponible) y qué
    parte corresponde a serotipos que casi no circularon el año anterior (riesgo de epidemia)."""
    c, _ = _leer()
    ruta_f = config.PROCESADOS / "serotipos_semanales.csv"
    if c is None or not ruta_f.exists():
        return None
    final = pd.read_csv(ruta_f, dtype={"entidad": str}, parse_dates=["semana"])
    cols = ["denv1", "denv2", "denv3", "denv4"]
    c = c.assign(entidad=c["municipio_id"].str[:2])
    ent_corte = c.groupby(["corte", "carpeta", "entidad", "semana"])[cols].sum().reset_index()
    por_carpeta = {f: np.sort(g["corte"].unique()) for f, g in ent_corte.groupby("carpeta")}
    filas = []
    for t in semanas:
        decision = np.datetime64(t + pd.Timedelta(days=DIAS_DECISION))
        usados = []
        for f in (t.year - 1, t.year):
            arr = por_carpeta.get(f)
            if arr is not None:
                i = np.searchsorted(arr, decision, side="right") - 1
                if i >= 0:
                    usados.append((f, arr[i]))
        if not usados:
            continue
        rec = pd.concat([ent_corte[(ent_corte["carpeta"] == f) & (ent_corte["corte"] == u)] for f, u in usados])
        rec = rec[(rec["semana"] <= t) & (rec["semana"] > t - pd.Timedelta(weeks=8))]
        rec = rec.groupby(["entidad", "semana"])[cols].max().groupby("entidad")[cols].sum()
        prev = final[(final["semana"] <= t - pd.Timedelta(weeks=9)) & (final["semana"] > t - pd.Timedelta(weeks=61))]
        prev = prev.groupby("entidad")[cols].sum()
        for ent in config.ENTIDADES:
            r = rec.loc[ent] if ent in rec.index else pd.Series(0, index=cols)
            pv = prev.loc[ent] if ent in prev.index else pd.Series(0, index=cols)
            tot, totp = float(r.sum()), float(pv.sum())
            nuevo = float(sum(r[s] for s in cols if totp == 0 or pv[s] / totp < 0.15) / tot) if tot > 0 else 0.0
            filas.append((ent, t, np.log1p(tot), nuevo if totp > 0 else np.nan))
    return pd.DataFrame(filas, columns=["entidad", "semana", "pcr_positivos_8s_log", "serotipo_nuevo"])
