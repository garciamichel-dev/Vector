"""Definiciones de brote comparables (etiquetas de entrenamiento y evaluación).

Todas usan los casos definitivos de la DGE (la "verdad" retrospectiva) y producen, por municipio y
semana, brote ∈ {0, 1, NaN}. A partir de ahí se construyen las etiquetas por horizonte con las mismas
ventanas de 0.2 (panel.VENTANAS): h=0 → semanas t+1..t+4 (≈28 días); h=1 → t..t+2 (+7 días ±7);
h=2 → t+1..t+3 (+14 días ±7); h=3 → t+2..t+4 (+21 días ±7).

  A  vigente (0.2): casos >= max(3, P90 de los casos semanales del municipio en los años <= año de corte).
  B  umbral histórico móvil: casos >= max(3, media + 2 DE de las 156 semanas previas del municipio).
     Solo usa el pasado de cada semana; se adapta a cambios de nivel (p. ej. después de 2023).
  C  canal endémico (cuartiles, método de la vigilancia en México): casos > Q3 de la misma semana
     epidemiológica (±1) en los años previos (máx. 5, mín. 2) y casos >= 3. Indefinido en 2020–2021.
  D  anomalía sostenida (tipo Farrington simplificado): esperado μ = media de la misma semana (±3) en años
     previos (mín. 2); umbral μ + 2.58·sqrt(φ·μ) con sobre-dispersión φ del municipio (>= 1); brote si
     casos > umbral, casos >= 3 y la semana forma parte de una racha de >= 2 semanas así.

Los municipios nuevos que comparten casos con su municipio de origen no tienen etiqueta propia.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..panel import VENTANAS
from .datos import _semana_epi

DEFINICIONES = ("A", "B", "C", "D")


def _base(p: pd.DataFrame) -> pd.DataFrame:
    return p[["municipio_id", "semana", "casos"]].sort_values(["municipio_id", "semana"])


def brote_A(p: pd.DataFrame, hasta_anio: int) -> pd.Series:
    d = _base(p)
    ent = d[d["semana"].dt.year <= hasta_anio]
    umbral = np.maximum(3, np.ceil(ent.groupby("municipio_id")["casos"].quantile(0.90)))
    u = d["municipio_id"].map(umbral).fillna(3)
    return (d["casos"] >= u).astype(float).where(d["casos"].notna()).reindex(p.index)


def brote_B(p: pd.DataFrame, hasta_anio: int | None = None) -> pd.Series:
    d = _base(p)
    g = d.groupby("municipio_id")["casos"]
    media = g.transform(lambda x: x.shift(1).rolling(156, min_periods=52).mean())
    de = g.transform(lambda x: x.shift(1).rolling(156, min_periods=52).std())
    u = np.maximum(3, np.ceil(media + 2 * de))
    out = (d["casos"] >= u).astype(float).where(d["casos"].notna() & media.notna())
    return out.reindex(p.index)


def _estacional_previo(d: pd.DataFrame, ancho: int, max_anios: int = 5, min_anios: int = 2) -> pd.DataFrame:
    """Por municipio, año y semana epi: valores de los años previos (misma semana ±ancho)."""
    c = d.dropna(subset=["casos"]).copy()
    c["anio"] = c["semana"].dt.year
    c["sem"] = _semana_epi(c["semana"])
    ext = pd.concat([c.assign(sem=((c["sem"] - 1 + k) % 52) + 1) for k in range(-ancho, ancho + 1)])
    filas = []
    for anio in sorted(c["anio"].unique()):
        hist = ext[(ext["anio"] < anio) & (ext["anio"] >= anio - max_anios)]
        if hist["anio"].nunique() < min_anios:
            continue
        q = hist.groupby(["municipio_id", "sem"])["casos"].agg(
            q3=lambda x: x.quantile(0.75), mu="mean", var="var").reset_index()
        q["anio"] = anio
        filas.append(q)
    return pd.concat(filas, ignore_index=True) if filas else pd.DataFrame(columns=["municipio_id", "sem", "q3", "mu", "var", "anio"])


def brote_C(p: pd.DataFrame, hasta_anio: int | None = None) -> pd.Series:
    d = _base(p).copy()
    tab = _estacional_previo(d, ancho=1)
    d["anio"] = d["semana"].dt.year
    d["sem"] = _semana_epi(d["semana"])
    m = d.reset_index().merge(tab, on=["municipio_id", "anio", "sem"], how="left").set_index("index")
    out = ((m["casos"] > m["q3"]) & (m["casos"] >= 3)).astype(float).where(m["casos"].notna() & m["q3"].notna())
    return out.reindex(p.index)


def brote_D(p: pd.DataFrame, hasta_anio: int | None = None) -> pd.Series:
    d = _base(p).copy()
    tab = _estacional_previo(d, ancho=3)
    # Sobre-dispersión por municipio con los años previos: φ = mediana(var/μ) (>= 1)
    tab["phi"] = (tab["var"] / tab["mu"]).where(tab["mu"] > 0)
    phi = tab.groupby(["municipio_id", "anio"])["phi"].median().clip(lower=1).rename("phi_m").reset_index()
    d["anio"] = d["semana"].dt.year
    d["sem"] = _semana_epi(d["semana"])
    m = d.reset_index().merge(tab[["municipio_id", "anio", "sem", "mu"]], on=["municipio_id", "anio", "sem"], how="left")
    m = m.merge(phi, on=["municipio_id", "anio"], how="left").set_index("index").loc[d.index]
    umbral = m["mu"] + 2.58 * np.sqrt(m["phi_m"].fillna(1) * m["mu"].clip(lower=0.25))
    exc = ((m["casos"] > umbral) & (m["casos"] >= 3)).astype(float).where(m["casos"].notna() & m["mu"].notna())
    # Racha de >= 2 semanas consecutivas
    g = exc.groupby(m["municipio_id"])
    prev, sig = g.shift(1), g.shift(-1)
    out = ((exc == 1) & ((prev == 1) | (sig == 1))).astype(float).where(exc.notna())
    return out.reindex(p.index)


FUNCIONES = {"A": brote_A, "B": brote_B, "C": brote_C, "D": brote_D}


def etiquetar(p: pd.DataFrame, definicion: str, hasta_anio: int) -> pd.DataFrame:
    """Agrega brote (semanal) y y_h0..y_h3 según la definición. Requiere p ordenado por municipio y semana."""
    p = p.copy()
    brote = FUNCIONES[definicion](p, hasta_anio)
    nuevo = p["es_combinado_nuevo"] if "es_combinado_nuevo" in p else pd.Series(False, index=p.index)
    p["brote"] = brote.where(~nuevo)
    gb = p.groupby("municipio_id", sort=False)["brote"]
    for h, semanas in VENTANAS.items():
        fut = pd.concat([gb.shift(-k) for k in semanas], axis=1)
        p[f"y_h{h}"] = fut.max(axis=1).where(fut.notna().all(axis=1))
        p.loc[nuevo, f"y_h{h}"] = np.nan
        # Máximo de casos en la ventana (para modelos de conteo y análisis)
        fc = pd.concat([p.groupby("municipio_id", sort=False)["casos"].shift(-k) for k in semanas], axis=1)
        p[f"max_casos_h{h}"] = fc.max(axis=1).where(fc.notna().all(axis=1))
    # Umbral equivalente de la definición A (para modelos de conteo y la razón casos/umbral)
    ent = p[p["semana"].dt.year <= hasta_anio]
    p["umbral_A"] = p["municipio_id"].map(np.maximum(3, np.ceil(ent.groupby("municipio_id")["casos"].quantile(0.90)))).fillna(3)
    return p
