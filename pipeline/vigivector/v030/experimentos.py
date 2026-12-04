"""Ejecución y registro de experimentos 0.3 (validación temporal progresiva).

Cada experimento es una Configuracion. Se entrena por horizonte y pliegue (Y = 2022, 2023, 2024 para
desarrollo; Y = 2025 solo en la evaluación final): entrenamiento <= Y-2, calibración y umbral en Y-1,
evaluación en Y (ver evaluacion.particion). El resultado queda en reports/v030/experimentos/<id>.json y en
reports/v030/resumen_<fase>.csv.
"""
from __future__ import annotations

import dataclasses
import datetime as dt
import json
import logging
import subprocess
import time
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from .. import config, panel
from . import SEMILLA, VERSION, datos, etiquetas, modelos
from .evaluacion import (DIAS, HORIZONTES, PLIEGUES_DESARROLLO, Calibrador, anticipacion, elegir_umbral,
                         metricas, particion, redondear)

log = logging.getLogger("vigivector.v030.experimentos")

SALIDA = config.REPORTES / "v030"
GRUPOS_V020 = ["casos", "clima", "estructura"]


@dataclass
class Configuracion:
    id: str
    definicion: str = "A"
    grupos: list[str] = field(default_factory=lambda: list(GRUPOS_V020))
    modelo: str = "xgb_v020"
    params: dict = field(default_factory=dict)
    calibracion: str = "isotonica"
    escenario: str = "v020"
    casos_modo: str = "tiempo_real"     # tiempo_real | final | asof (sin corrección por retraso)
    regla_sin_casos: bool = True        # 0.2: sin casos en las 4 semanas conocidas no hay alerta
    ensamble: list[str] = field(default_factory=list)   # ids de experimentos a promediar
    descripcion: str = ""


def _commit() -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=config.RAIZ_REPO, text=True).strip()
    except Exception:   # noqa: BLE001
        return "desconocido"


# ---------------------------------------------------------------- datos en memoria

_PANELES: dict[str, pd.DataFrame] = {}
_ETIQUETADOS: dict[tuple, pd.DataFrame] = {}


def panel_modo(modo: str) -> pd.DataFrame:
    if modo not in _PANELES:
        _PANELES[modo] = datos.construir_panel_modo(modo)
    return _PANELES[modo]


def etiquetado(modo: str, definicion: str, hasta: int) -> pd.DataFrame:
    clave = (modo, definicion, hasta)
    if clave not in _ETIQUETADOS:
        p = panel_modo(modo)
        pe = panel.etiquetar(p, hasta_anio=hasta)      # variables de 0.2 que dependen del umbral (razón, log_umbral)
        pe = pe.sort_values(["municipio_id", "semana"]).reset_index(drop=True)
        y_a = {h: pe[f"y_h{h}"].copy() for h in HORIZONTES}
        pe = etiquetas.etiquetar(pe.drop(columns=["brote"] + [f"y_h{h}" for h in HORIZONTES]), definicion, hasta)
        for h in HORIZONTES:
            pe[f"yA_h{h}"] = y_a[h].values   # verdad de referencia (definición A) para comparar
        _ETIQUETADOS[clave] = pe
    return _ETIQUETADOS[clave]


# ---------------------------------------------------------------- ejecución

def _ajustar_y_puntuar(cfg: Configuracion, pe: pd.DataFrame, h: int, part: dict, cols: list[str]):
    ent = pe[part["entrenamiento"]]
    m = modelos.crear(cfg.modelo, **cfg.params)
    extra = {"max_casos": ent[f"max_casos_h{h}"].values}
    m.ajustar(ent[cols], ent[f"y_h{h}"].astype(int).values, extra)

    def score(df):
        return modelos.puntuar(m, df[cols], df["umbral_A"].values)

    return m, score


def correr(cfg: Configuracion, anios: tuple[int, ...] = PLIEGUES_DESARROLLO, guardar_pred: bool = False,
           previos: dict[str, pd.DataFrame] | None = None) -> dict:
    """Corre la configuración en los años de evaluación indicados. Devuelve el registro del experimento."""
    t0 = time.time()
    cols = datos.variables(cfg.grupos)
    filas_pred = []
    resultados: dict = {}
    umbrales: dict = {}
    descr_modelo = None
    for Y in anios:
        pe = etiquetado(cfg.casos_modo, cfg.definicion, Y - 1)
        resultados[str(Y)] = {}
        alertas = {}
        for h in HORIZONTES:
            part = particion(pe, h, Y)
            # Semanas recientes: la base aún se completa; solo ventanas que terminan >= 7 semanas antes del
            # último dato (relevante para la evaluación prospectiva 2026)
            ultimo = pe.loc[pe["casos"].notna(), "semana"].max()
            fin_ventana = pe["semana"] + pd.Timedelta(weeks=max(panel.VENTANAS[h]))
            part["evaluacion"] = part["evaluacion"] & (fin_ventana <= ultimo - pd.Timedelta(weeks=6))
            if part["entrenamiento"].sum() == 0 or pe.loc[part["entrenamiento"], f"y_h{h}"].sum() < 5:
                continue
            cal, ev = pe[part["calibracion"]], pe[part["evaluacion"]]
            if cfg.ensamble:
                # Promedio de probabilidades calibradas de los miembros (cada uno con su modelo y variables)
                pcs, pes, descr = [], [], []
                for miembro in cfg.ensamble:
                    sub = dataclasses.replace(cfg, modelo=miembro["modelo"], params=miembro.get("params", {}),
                                              grupos=miembro.get("grupos", cfg.grupos), ensamble=[])
                    cols_m = datos.variables(sub.grupos)
                    m, score = _ajustar_y_puntuar(sub, pe, h, part, cols_m)
                    c = Calibrador(cfg.calibracion).ajustar(score(cal), cal[f"y_h{h}"].values)
                    pcs.append(c(score(cal)))
                    pes.append(c(score(ev)))
                    descr.append(m.describir())
                s_cal = p_cal = np.mean(pcs, axis=0)
                s_ev = p_ev = np.mean(pes, axis=0)
                descr_modelo = {"algoritmo": "ensamble_promedio_calibrado", "miembros": descr}
            else:
                m, score = _ajustar_y_puntuar(cfg, pe, h, part, cols)
                descr_modelo = m.describir()
                s_cal, s_ev = score(cal), score(ev)
                cal_obj = Calibrador(cfg.calibracion).ajustar(s_cal, cal[f"y_h{h}"].values)
                p_cal, p_ev = cal_obj(s_cal), cal_obj(s_ev)
            sin_cal = (cal["casos_4s_log"] == 0).values if cfg.regla_sin_casos else np.zeros(len(cal), bool)
            sin_ev = (ev["casos_4s_log"] == 0).values if cfg.regla_sin_casos else np.zeros(len(ev), bool)
            base_cal = s_cal if cfg.escenario == "v020" else p_cal   # la regla 0.2 se aplica a la puntuación cruda
            base_ev = s_ev if cfg.escenario == "v020" else p_ev
            u = elegir_umbral(np.where(sin_cal, -1, base_cal), cal[f"y_h{h}"].values, cfg.escenario)
            alerta = (base_ev >= u) & ~sin_ev
            prev_ent = float(pe.loc[part["entrenamiento"], f"y_h{h}"].mean())
            y = ev[f"y_h{h}"].values.astype(int)
            # Métricas con la etiqueta propia y con la definición A (referencia común)
            m_propia = metricas(y, p_ev, 0.5, prev_ent)
            umbral_efectivo = np.where(alerta, 1.0, 0.0)
            m_alerta = metricas(y, umbral_efectivo, 0.5, prev_ent)
            reg = {k: m_propia[k] for k in ("n", "positivos", "prevalencia", "auc", "pr_auc", "brier", "brier_skill", "ece")}
            reg.update({k: m_alerta[k] for k in ("vp", "fp", "fn", "vn", "sensibilidad", "precision", "especificidad",
                                                 "f1", "mcc", "alertas_por_100", "falsas_por_acierto")})
            reg["umbral"] = float(u)
            if cfg.definicion != "A":
                yA = ev[f"yA_h{h}"].values
                okA = np.isfinite(yA)
                ma = metricas(yA[okA].astype(int), p_ev[okA], 0.5, prev_ent)
                mb = metricas(yA[okA].astype(int), umbral_efectivo[okA], 0.5, prev_ent)
                reg["vs_A"] = {"auc": ma["auc"], "pr_auc": ma["pr_auc"], "sensibilidad": mb["sensibilidad"],
                               "precision": mb["precision"], "mcc": mb["mcc"], "positivos_A": int(yA[okA].sum())}
            resultados[str(Y)][str(h)] = redondear(reg)
            umbrales.setdefault(str(Y), {})[str(h)] = float(u)
            alertas[h] = pd.Series(False, index=pe.index)
            alertas[h].loc[ev.index] = alerta
            filas_pred.append(pd.DataFrame({
                "experimento": cfg.id, "anio": Y, "h": h, "municipio_id": ev["municipio_id"].values,
                "semana": ev["semana"].values, "y": y, "yA": ev[f"yA_h{h}"].values, "puntuacion": s_ev,
                "probabilidad": p_ev, "alerta": alerta.astype(int), "sin_casos": sin_ev.astype(int),
            }))
        if alertas:
            resultados[str(Y)]["anticipacion"] = anticipacion(pe, alertas, Y)
    pred = pd.concat(filas_pred, ignore_index=True) if filas_pred else pd.DataFrame()
    registro = {
        "id": cfg.id, "version": VERSION, "fecha": dt.datetime.now().isoformat(timespec="seconds"),
        "commit": _commit(), "huella_datos": panel_modo(cfg.casos_modo).attrs.get("huella_datos"),
        "semilla": SEMILLA, "configuracion": dataclasses.asdict(cfg), "variables": cols,
        "modelo": descr_modelo, "periodos": {str(Y): {"entrenamiento": f"ventanas que terminan <= {Y - 2}",
                                                      "calibracion": str(Y - 1), "evaluacion": str(Y)} for Y in anios},
        "umbrales": umbrales, "resultados": resultados, "resumen": resumir(resultados),
        "segundos": round(time.time() - t0, 1),
    }
    (SALIDA / "experimentos").mkdir(parents=True, exist_ok=True)
    (SALIDA / "experimentos" / f"{cfg.id}.json").write_text(json.dumps(registro, indent=1, ensure_ascii=False))
    ruta_pred = config.CACHE / "v030" / "predicciones"
    ruta_pred.mkdir(parents=True, exist_ok=True)
    pred.to_pickle(ruta_pred / f"{cfg.id}.pkl")
    if guardar_pred and not pred.empty:
        (SALIDA / "predicciones").mkdir(parents=True, exist_ok=True)
        pred.to_csv(SALIDA / "predicciones" / f"{cfg.id}.csv.gz", index=False)
    log.info("%s: %s (%.0f s)", cfg.id, json.dumps(registro["resumen"]), registro["segundos"])
    return registro


def resumir(resultados: dict) -> dict:
    """Promedios por horizonte en los años corridos (y promedio general)."""
    claves = ("auc", "pr_auc", "brier", "brier_skill", "ece", "sensibilidad", "precision", "especificidad", "f1", "mcc",
              "alertas_por_100", "falsas_por_acierto")
    out = {}
    for h in HORIZONTES:
        vals = [r[str(h)] for r in resultados.values() if str(h) in r]
        if vals:
            out[str(h)] = {k: round(float(np.nanmean([v[k] if v[k] is not None else np.nan for v in vals])), 4) for k in claves}
            if "vs_A" in vals[0]:
                out[str(h)]["vs_A_pr_auc"] = round(float(np.nanmean([v["vs_A"]["pr_auc"] or np.nan for v in vals])), 4)
                out[str(h)]["vs_A_mcc"] = round(float(np.nanmean([v["vs_A"]["mcc"] or np.nan for v in vals])), 4)
    out["general"] = {k: round(float(np.nanmean([out[str(h)][k] for h in HORIZONTES if str(h) in out])), 4)
                      for k in claves}
    return out


def tabla(registros: list[dict], fase: str) -> pd.DataFrame:
    filas = []
    for r in registros:
        for Y, por_h in r["resultados"].items():
            for h, m in por_h.items():
                if h == "anticipacion":
                    continue
                fila = {"fase": fase, "experimento": r["id"], "anio": int(Y), "horizonte_dias": DIAS[int(h)], "h": int(h)}
                fila.update({k: v for k, v in m.items() if k != "vs_A"})
                if "vs_A" in m:
                    fila.update({f"vsA_{k}": v for k, v in m["vs_A"].items()})
                filas.append(fila)
    df = pd.DataFrame(filas)
    SALIDA.mkdir(parents=True, exist_ok=True)
    df.to_csv(SALIDA / f"resumen_{fase}.csv", index=False)
    return df
