"""Genera, una sola vez, las predicciones de calibración (Y−1) y evaluación (Y) de cada modelo base.

Todas las reglas de alerta, calibraciones y bandas de la 0.4 se aplican después sobre estas tablas, así cada
experimento compara exactamente las mismas filas. Salida: <VV_CACHE>/v040/<modelo>.pkl (no se sube a git).

Modelos:
  m02          XGBoost de producción (variables 0.2, tiempo real), puntuación cruda + isotónica
  m02_recencia XGBoost con pesos por recencia (vida media 52 semanas)            → experimento C4
  m02_ventana3 XGBoost entrenado solo con los 3 años más recientes               → experimento C5
  m03          configuración congelada de la 0.3 (ensamble NB + logística + GAM, Platt)
  casos        modelo de casos de producción (XGBoost del cambio en log) + binomial negativa por semana
"""
from __future__ import annotations

import json
import logging
import time

import numpy as np
import pandas as pd
import xgboost as xgb

from .. import config, estadistica, modelo as modelo_v020
from ..v030 import datos, experimentos, modelos
from ..v030.evaluacion import Calibrador, particion
from ..v030.experimentos import Configuracion
from . import ANIOS, SEMILLA

log = logging.getLogger("vigivector.v040.generar")

CACHE = config.CACHE / "v040"
GRUPOS_V020 = ["casos", "clima", "estructura"]
VIDA_MEDIA_SEMANAS = 52
COLS_META = ["municipio_id", "semana", "poblacion", "casos_4s_log", "umbral_A"]


def _cfg_m03() -> Configuracion:
    sel = json.loads((experimentos.SALIDA / "seleccion.json").read_text())
    return Configuracion(**{**sel["congelada"], "id": "v040_m03"})


def _restringir_recientes(pe: pd.DataFrame, part: dict, h: int) -> dict:
    """Igual que la 0.3: solo ventanas que terminan >= 7 semanas antes del último dato (base aún se completa)."""
    from ..panel import VENTANAS
    ultimo = pe.loc[pe["casos"].notna(), "semana"].max()
    fin = pe["semana"] + pd.Timedelta(weeks=max(VENTANAS[h]))
    part["evaluacion"] = part["evaluacion"] & (fin <= ultimo - pd.Timedelta(weeks=6))
    return part


def _canal(pe: pd.DataFrame) -> pd.DataFrame:
    return estadistica.canal_endemico(pe.loc[~pe["es_combinado_nuevo"], ["municipio_id", "semana", "casos"]])


def _tabla(conj: str, Y: int, h: int, df: pd.DataFrame, y, s, p, canal) -> pd.DataFrame:
    t = df[COLS_META].copy()
    t.insert(0, "conjunto", conj)
    t.insert(1, "anio", Y)
    t.insert(2, "h", h)
    t["y"] = np.asarray(y).astype(int)
    t["puntuacion"] = np.asarray(s, float)
    t["probabilidad"] = np.asarray(p, float)
    t["sin_casos"] = (df["casos_4s_log"] == 0).values.astype(int)
    t["canal"] = modelo_v020._alerta_canal(df, canal).astype(int)
    return t.reset_index(drop=True)


def _xgb_ponderado(X, y, w):
    m = xgb.XGBClassifier(**modelo_v020.PARAMS_CLF, scale_pos_weight=modelos._peso_pos(np.asarray(y)),
                          random_state=SEMILLA)
    m.fit(X, y, sample_weight=w)
    return m


def generar_clasificacion(nombre: str) -> pd.DataFrame:
    """Predicciones de calibración y evaluación de un modelo base para todos los años y horizontes."""
    cfg = _cfg_m03() if nombre == "m03" else Configuracion(id=f"v040_{nombre}", escenario="v020")
    filas = []
    for Y in ANIOS:
        pe = experimentos.etiquetado(cfg.casos_modo, cfg.definicion, Y - 1)
        canal = _canal(pe)
        for h in (0, 1, 2, 3):
            part = _restringir_recientes(pe, particion(pe, h, Y), h)
            ent, cal, ev = pe[part["entrenamiento"]], pe[part["calibracion"]], pe[part["evaluacion"]]
            if len(ev) == 0 or ent[f"y_h{h}"].sum() < 5 or cal[f"y_h{h}"].sum() == 0:
                continue
            yc, ye = cal[f"y_h{h}"].values.astype(int), ev[f"y_h{h}"].values.astype(int)
            if nombre == "m03":
                pcs, pes = [], []
                for miembro in cfg.ensamble:
                    sub = Configuracion(**{**cfg.__dict__, "modelo": miembro["modelo"], "params": miembro.get("params", {}),
                                           "ensamble": []})
                    cols = datos.variables(sub.grupos)
                    m, score = experimentos._ajustar_y_puntuar(sub, pe, h, part, cols)
                    c = Calibrador(cfg.calibracion).ajustar(score(cal), yc)
                    pcs.append(c(score(cal)))
                    pes.append(c(score(ev)))
                sc, se = np.mean(pcs, axis=0), np.mean(pes, axis=0)
                pc, pv = sc, se
            else:
                cols = datos.variables(GRUPOS_V020)
                X, y = ent[cols], ent[f"y_h{h}"].astype(int).values
                if nombre == "m02":
                    m = modelos.XGB().ajustar(X, y)
                    f = m.puntuar
                elif nombre == "m02_recencia":
                    fin = pd.Timestamp(f"{Y - 2}-12-31")
                    semanas = ((fin - ent["semana"]).dt.days / 7).clip(lower=0).values
                    w = 0.5 ** (semanas / VIDA_MEDIA_SEMANAS)
                    mm = _xgb_ponderado(X, y, w)
                    f = lambda d, mm=mm: mm.predict_proba(d)[:, 1]  # noqa: E731
                elif nombre == "m02_ventana3":
                    rec = (ent["semana"].dt.year >= Y - 4).values
                    if y[rec].sum() < 5:
                        continue
                    m = modelos.XGB().ajustar(X[rec], y[rec])
                    f = m.puntuar
                else:
                    raise ValueError(nombre)
                sc, se = f(cal[cols]), f(ev[cols])
                iso = Calibrador("isotonica").ajustar(sc, yc)
                pc, pv = iso(sc), iso(se)
            filas.append(_tabla("cal", Y, h, cal, yc, sc, pc, canal))
            filas.append(_tabla("ev", Y, h, ev, ye, se, pv, canal))
            log.info("%s Y=%d h=%d: ent %d, cal %d (%d brotes), ev %d (%d brotes)", nombre, Y, h, len(ent), len(cal),
                     int(yc.sum()), len(ev), int(ye.sum()))
    return pd.concat(filas, ignore_index=True)


# ---------------------------------------------------------------- casos (bandas)

def _nb_semana(ent: pd.DataFrame, h: int, cols: list[str]):
    """Binomial negativa GLM de los casos de la semana t+h (reutiliza la clase de la 0.3)."""
    m = modelos.BinomialNegativa()
    m.ajustar(ent[cols], np.zeros(len(ent)), {"max_casos": ent[f"casos_h{h}"].values})
    return m


def generar_casos() -> pd.DataFrame:
    """Pronóstico puntual de producción y su predictiva binomial negativa, en calibración y evaluación."""
    from scipy.stats import nbinom
    cols = datos.variables(GRUPOS_V020)
    filas = []
    for Y in ANIOS:
        pe = experimentos.etiquetado("tiempo_real", "A", Y - 1)
        for h in (1, 2, 3):
            part = _restringir_recientes(pe, particion(pe, h, Y), h)
            ok = pe[f"casos_h{h}"].notna() & pe["casos_4s_log"].notna()
            ent, cal, ev = pe[part["entrenamiento"] & ok], pe[part["calibracion"] & ok], pe[part["evaluacion"] & ok]
            if len(ev) == 0 or len(cal) == 0:
                continue
            reg = xgb.XGBRegressor(**modelo_v020.PARAMS_REG, random_state=SEMILLA)
            reg.fit(ent[cols], np.log1p(ent[f"casos_h{h}"]) - np.log1p(modelo_v020.nivel_reciente(ent)))
            nb = _nb_semana(ent, h, cols)
            for conj, d in (("cal", cal), ("ev", ev)):
                punto = np.clip(np.expm1(np.log1p(modelo_v020.nivel_reciente(d)) + reg.predict(d[cols])), 0, None)
                mu = nb.mu(d)
                n = 1.0 / nb.alfa
                pr = n / (n + mu)
                t = d[COLS_META].copy()
                t.insert(0, "conjunto", conj)
                t.insert(1, "anio", Y)
                t.insert(2, "h", h)
                t["real"] = d[f"casos_h{h}"].values
                t["punto"] = punto
                t["nivel_reciente"] = modelo_v020.nivel_reciente(d)
                t["nb_mu"] = mu
                t["nb_p10"] = nbinom.ppf(0.10, n, pr)
                t["nb_p90"] = nbinom.ppf(0.90, n, pr)
                t["nb_alfa"] = nb.alfa
                filas.append(t.reset_index(drop=True))
            log.info("casos Y=%d h=%d: ent %d, cal %d, ev %d (alfa BN %.2f)", Y, h, len(ent), len(cal), len(ev), nb.alfa)
    return pd.concat(filas, ignore_index=True)


def ejecutar(nombres: tuple[str, ...] = ("m02", "m02_recencia", "m02_ventana3", "m03", "casos")) -> dict:
    CACHE.mkdir(parents=True, exist_ok=True)
    meta = {"huella_datos": datos.huella_datos(), "commit": experimentos._commit(), "segundos": {}}
    for nombre in nombres:
        t0 = time.time()
        tabla = generar_casos() if nombre == "casos" else generar_clasificacion(nombre)
        tabla.to_pickle(CACHE / f"{nombre}.pkl")
        meta["segundos"][nombre] = round(time.time() - t0, 1)
        log.info("%s: %d filas (%.0f s)", nombre, len(tabla), time.time() - t0)
    (CACHE / "meta.json").write_text(json.dumps(meta, indent=1))
    return meta
