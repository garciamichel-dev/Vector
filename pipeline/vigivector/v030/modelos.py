"""Algoritmos comparados en 0.3. Todos exponen ajustar(X, y, extra) y puntuar(X) -> puntuación en [0, 1].

  xgb_v020   XGBoost con los hiperparámetros de producción 0.2 (línea base)
  xgb_v3     XGBoost con hiperparámetros elegidos en los pliegues de desarrollo
  rf         Random Forest (imputación por mediana + indicador de ausencia)
  logit      Regresión logística L2 sobre variables estandarizadas
  gam        GAM logístico (pyGAM): splines en las variables continuas principales
  nb         Binomial negativa del máximo de casos de la ventana → P(máximo >= umbral del municipio)
  hurdle     Dos etapas: P(algún caso en la ventana) × P(brote | algún caso)
  ensamble   Promedio de las probabilidades calibradas de varios modelos (se arma en experimentos.py)

Los hiperparámetros de cada uno quedan registrados en el reporte del experimento.
"""
from __future__ import annotations

import warnings

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from .. import modelo as modelo_v020
from . import SEMILLA


def _peso_pos(y: np.ndarray, tope: float = 20.0) -> float:
    return float(min(max(1.0, (y == 0).sum() / max(1, (y == 1).sum())), tope))


class XGB:
    def __init__(self, **params):
        base = dict(modelo_v020.PARAMS_CLF)
        base.update(params)
        self.tope_peso = base.pop("tope_peso", 20.0)
        self.params = base
        self.m = None

    def ajustar(self, X, y, extra=None):
        self.m = xgb.XGBClassifier(**self.params, scale_pos_weight=_peso_pos(y, self.tope_peso), random_state=SEMILLA)
        self.m.fit(X, y)
        return self

    def puntuar(self, X):
        return self.m.predict_proba(X)[:, 1]

    def describir(self):
        return {"algoritmo": "xgboost", **{k: v for k, v in self.params.items() if k not in ("n_jobs",)}, "tope_peso": self.tope_peso}


class RF:
    def __init__(self, n_estimators=500, min_samples_leaf=10, max_features="sqrt"):
        self.params = dict(n_estimators=n_estimators, min_samples_leaf=min_samples_leaf, max_features=max_features)
        self.m = None

    def ajustar(self, X, y, extra=None):
        self.m = make_pipeline(SimpleImputer(strategy="median", add_indicator=True),
                               RandomForestClassifier(**self.params, class_weight="balanced_subsample",
                                                      n_jobs=-1, random_state=SEMILLA))
        self.m.fit(X, y)
        return self

    def puntuar(self, X):
        return self.m.predict_proba(X)[:, 1]

    def describir(self):
        return {"algoritmo": "random_forest", **self.params, "class_weight": "balanced_subsample"}


class Logit:
    def __init__(self, C=0.1):
        self.C = C
        self.m = None

    def ajustar(self, X, y, extra=None):
        self.m = make_pipeline(SimpleImputer(strategy="median", add_indicator=True), StandardScaler(),
                               LogisticRegression(C=self.C, class_weight="balanced", max_iter=3000))
        self.m.fit(X, y)
        return self

    def puntuar(self, X):
        return self.m.predict_proba(X)[:, 1]

    def describir(self):
        return {"algoritmo": "regresion_logistica_l2", "C": self.C, "class_weight": "balanced"}


# Variables continuas con más señal (elegidas antes de ver 2025 por su ganancia en XGBoost de desarrollo)
VARIABLES_GAM = ["v3_sum_2s", "v3_sum_4s", "v3_cambio_4s", "log_umbral", "razon_umbral_4s", "v3_vec_inc_2s",
                 "lluvia_l2_4s", "t_media_4s", "hr_media_4s", "log_poblacion"]


class GAM:
    def __init__(self, n_splines=6, lam=50.0):
        self.n_splines, self.lam = n_splines, lam
        self.cols, self.imp, self.esc, self.m = None, None, None, None

    def _z(self, X):
        # Estandarizado y acotado: evita que PIRLS diverja con valores extremos (epidemia de 2023)
        return np.clip(self.esc.transform(self.imp.transform(X[self.cols])), -5, 5)

    def ajustar(self, X, y, extra=None):
        from pygam import LogisticGAM, s
        self.cols = [c for c in X.columns if c in VARIABLES_GAM or c in ("inc_4s", "vec_inc_4s", "casos_4s_log", "nc_inc_l1")]
        self.cols = [c for c in self.cols if X[c].notna().any()]
        self.imp = SimpleImputer(strategy="median").fit(X[self.cols])
        self.esc = StandardScaler().fit(self.imp.transform(X[self.cols]))
        Z = self._z(X)
        # Ponderación de clases equivalente a la de los demás modelos
        w = np.where(np.asarray(y) == 1, _peso_pos(np.asarray(y)), 1.0)
        error = None
        for lam in (self.lam, self.lam * 10, self.lam * 100):   # más regularización si PIRLS diverge
            termino = s(0, n_splines=self.n_splines, lam=lam)
            for i in range(1, len(self.cols)):
                termino += s(i, n_splines=self.n_splines, lam=lam)
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore")
                    self.m = LogisticGAM(termino, max_iter=200).fit(Z, y, weights=w)
                self.lam_usado = lam
                return self
            except Exception as e:   # noqa: BLE001
                error = e
        raise error

    def puntuar(self, X):
        return self.m.predict_proba(self._z(X))

    def describir(self):
        return {"algoritmo": "gam_logistico", "variables": self.cols, "n_splines": self.n_splines,
                "lam": getattr(self, "lam_usado", self.lam)}


class BinomialNegativa:
    """Modelo de conteo: casos máximos de la ventana ~ BN(μ, α), log μ = Xβ (GLM, α por perfil)."""

    def __init__(self, alfas=(0.5, 1.0, 2.0, 4.0)):
        self.alfas = alfas
        self.cols, self.imp, self.esc, self.res, self.alfa = None, None, None, None, None

    def ajustar(self, X, y, extra):
        import statsmodels.api as sm
        conteo = np.asarray(extra["max_casos"], float)
        ok = np.isfinite(conteo)
        self.cols = list(X.columns)
        self.imp = SimpleImputer(strategy="median", keep_empty_features=True).fit(X[ok])
        self.esc = StandardScaler().fit(self.imp.transform(X[ok]))
        Z = sm.add_constant(np.clip(self.esc.transform(self.imp.transform(X[ok])), -8, 8), has_constant="add")
        mejor = -np.inf
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            for a in self.alfas:
                try:
                    r = sm.GLM(conteo[ok], Z, family=sm.families.NegativeBinomial(alpha=a)).fit_regularized(
                        alpha=1e-3, L1_wt=0.0, maxiter=300)
                    mu = np.clip(r.predict(Z), 1e-6, 1e6)
                    ll = float(sm.families.NegativeBinomial(alpha=a).loglike(conteo[ok], mu))
                except Exception:   # noqa: BLE001
                    continue
                if ll > mejor:
                    mejor, self.res, self.alfa = ll, r, a
        return self

    def mu(self, X):
        import statsmodels.api as sm
        Z = sm.add_constant(np.clip(self.esc.transform(self.imp.transform(X[self.cols])), -8, 8), has_constant="add")
        return np.clip(self.res.predict(Z), 1e-6, 1e6)

    def puntuar(self, X, umbral):
        from scipy.stats import nbinom
        mu = self.mu(X)
        n = 1.0 / self.alfa
        pr = n / (n + mu)
        return 1 - nbinom.cdf(np.asarray(umbral) - 1, n, pr)

    def describir(self):
        return {"algoritmo": "binomial_negativa_glm", "alfa": self.alfa, "objetivo": "máximo de casos en la ventana",
                "regularizacion_l2": 1e-3}


class Hurdle:
    """Dos etapas con XGBoost: P(algún caso en la ventana) × P(brote | algún caso)."""

    def __init__(self):
        self.a, self.b = XGB(), XGB()

    def ajustar(self, X, y, extra):
        algun = (np.asarray(extra["max_casos"]) >= 1).astype(int)
        self.a.ajustar(X, algun)
        sel = algun == 1
        self.b.ajustar(X[sel], np.asarray(y)[sel])
        return self

    def puntuar(self, X):
        return self.a.puntuar(X) * self.b.puntuar(X)

    def describir(self):
        return {"algoritmo": "dos_etapas_xgboost", "etapa1": "P(casos >= 1 en la ventana)", "etapa2": "P(brote | casos >= 1)"}


def crear(nombre: str, **params):
    if nombre == "xgb_v020":
        return XGB()
    if nombre == "xgb_v3":
        return XGB(**params)
    if nombre == "rf":
        return RF(**params)
    if nombre == "logit":
        return Logit(**params)
    if nombre == "gam":
        return GAM(**params)
    if nombre == "nb":
        return BinomialNegativa(**params)
    if nombre == "hurdle":
        return Hurdle()
    raise ValueError(nombre)


def puntuar(m, X: pd.DataFrame, umbral: np.ndarray | None = None) -> np.ndarray:
    return m.puntuar(X, umbral) if isinstance(m, BinomialNegativa) else m.puntuar(X)
