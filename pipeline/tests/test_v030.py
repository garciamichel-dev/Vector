"""Pruebas del marco experimental 0.3: etiquetas, particiones sin fuga, variables sin futuro, calibración,
umbrales, métricas y reproducibilidad."""
import numpy as np
import pandas as pd
import pytest

from vigivector import config
from vigivector.v030 import datos, etiquetas, evaluacion, modelos


def _panel_sintetico(semanas=200, municipios=("31001", "31002")):
    filas = []
    rng = np.random.default_rng(1)
    for m in municipios:
        for i, s in enumerate(pd.date_range("2020-01-05", periods=semanas, freq="7D")):
            base = 2 + 2 * np.sin(2 * np.pi * i / 52)
            filas.append((m, s, float(rng.poisson(max(base, 0.1)))))
    p = pd.DataFrame(filas, columns=["municipio_id", "semana", "casos"])
    p["es_combinado_nuevo"] = False
    return p


# ---------------------------------------------------------------- etiquetas

def test_definicion_A_igual_a_0_2():
    p = _panel_sintetico()
    b = etiquetas.brote_A(p, 2021)
    hist = p[p["semana"].dt.year <= 2021].groupby("municipio_id")["casos"].quantile(0.9)
    u = p["municipio_id"].map(np.maximum(3, np.ceil(hist)))
    assert (b == (p["casos"] >= u).astype(float)).all()


def test_definicion_D_exige_racha_de_dos_semanas():
    p = _panel_sintetico(semanas=170)
    p.loc[(p["municipio_id"] == "31001") & (p["semana"] == pd.Timestamp("2023-03-05")), "casos"] = 60   # pico aislado
    sem = (p["municipio_id"] == "31002") & p["semana"].isin(pd.to_datetime(["2023-03-05", "2023-03-12"]))
    p.loc[sem, "casos"] = 60   # dos semanas seguidas
    d = etiquetas.brote_D(p)
    assert d[(p["municipio_id"] == "31001") & (p["semana"] == pd.Timestamp("2023-03-05"))].iloc[0] == 0
    assert (d[sem] == 1).all()


def test_definicion_C_indefinida_sin_dos_anios_previos():
    p = _panel_sintetico()
    c = etiquetas.brote_C(p)
    assert c[p["semana"].dt.year < 2022].isna().all()
    assert c[p["semana"].dt.year >= 2022].notna().any()


def test_ventanas_de_etiqueta():
    p = _panel_sintetico().sort_values(["municipio_id", "semana"]).reset_index(drop=True)
    e = etiquetas.etiquetar(p, "A", 2021)
    g = e.groupby("municipio_id")["brote"]
    esperado = pd.concat([g.shift(-k) for k in (1, 2, 3)], axis=1).max(axis=1)
    ok = e["y_h2"].notna()
    assert (e.loc[ok, "y_h2"] == esperado[ok]).all()


# ---------------------------------------------------------------- particiones

def test_particion_sin_traslape_y_con_embargo():
    p = _panel_sintetico(semanas=320).sort_values(["municipio_id", "semana"]).reset_index(drop=True)
    e = etiquetas.etiquetar(p, "A", 2023)
    for h in evaluacion.HORIZONTES:
        part = evaluacion.particion(e, h, 2025)
        a, b, c = part["entrenamiento"], part["calibracion"], part["evaluacion"]
        assert not (a & b).any() and not (a & c).any() and not (b & c).any()
        ini, fin = evaluacion.anios_ventana(e, h)
        assert (fin[a] <= 2023).all() and (ini[b] == 2024).all() and (fin[b] == 2024).all()
        assert (ini[c] == 2025).all() and (fin[c] == 2025).all()
        # Ninguna semana objetivo de entrenamiento/calibración coincide con una de evaluación
        from vigivector.panel import VENTANAS

        def objetivo(m):
            return {s + pd.Timedelta(weeks=k) for s in e.loc[m, "semana"] for k in VENTANAS[h]}
        assert objetivo(a | b).isdisjoint(objetivo(c))


# ---------------------------------------------------------------- variables sin información futura

@pytest.mark.skipif(not (config.PROCESADOS / "cortes_dge.csv.gz").exists(), reason="sin datos procesados")
def test_variables_v3_no_usan_el_futuro(tmp_path, monkeypatch):
    monkeypatch.setattr(datos, "DIR", tmp_path)
    p = datos.construir_panel(usar_cache=False)
    corte = pd.Timestamp("2024-06-30")
    base = p.drop(columns=[c for c in p.columns if c.startswith("v3_")])
    alterado = base.copy()
    fut = alterado["semana"] > corte
    rng = np.random.default_rng(0)
    alterado.loc[fut, "casos"] = rng.integers(0, 500, fut.sum())
    alterado.loc[fut, "casos_var"] = alterado.loc[fut, "casos"]
    alterado.loc[fut, ["lluvia", "t_media", "t_max", "hr_media"]] = 999.0
    a = datos._agregar_v3(base)
    b = datos._agregar_v3(alterado)
    cols = [c for c in a.columns if c.startswith("v3_")]
    pasado = a["semana"] <= corte
    pd.testing.assert_frame_equal(a.loc[pasado, cols].reset_index(drop=True), b.loc[b["semana"] <= corte, cols].reset_index(drop=True))


# ---------------------------------------------------------------- calibración, umbrales y métricas

def test_calibradores_mejoran_brier_en_datos_descalibrados():
    rng = np.random.default_rng(3)
    p_real = rng.uniform(0, 0.3, 4000)
    y = (rng.uniform(size=4000) < p_real).astype(int)
    s = np.clip(p_real * 3, 0, 1)   # puntuación inflada
    for metodo in ("isotonica", "platt"):
        c = evaluacion.Calibrador(metodo).ajustar(s, y)
        assert np.mean((c(s) - y) ** 2) < np.mean((s - y) ** 2)
    assert np.allclose(evaluacion.Calibrador("ninguna").ajustar(s, y)(s), s)


def test_escenarios_de_umbral():
    rng = np.random.default_rng(4)
    y = (rng.uniform(size=3000) < 0.05).astype(int)
    p = np.clip(0.05 + 0.5 * y + rng.normal(0, 0.15, 3000), 0, 1)
    uA = evaluacion.elegir_umbral(p, y, "A")
    assert ((p >= uA) & (y == 1)).sum() / y.sum() >= 0.70
    uC = evaluacion.elegir_umbral(p, y, "C")
    assert uC >= uA - 1e-9   # C acepta menos sensibilidad: umbral igual o más alto
    u20 = evaluacion.elegir_umbral(p, y, "v020")
    assert abs(((p >= u20) & (y == 1)).sum() / y.sum() - 0.80) < 0.02


def test_metricas_basicas():
    y = np.array([1, 1, 0, 0, 0, 0])
    p = np.array([0.9, 0.4, 0.6, 0.1, 0.1, 0.1])
    m = evaluacion.metricas(y, p, 0.5, prevalencia_ref=1 / 3)
    assert (m["vp"], m["fp"], m["fn"], m["vn"]) == (1, 1, 1, 3)
    assert m["sensibilidad"] == 0.5 and m["precision"] == 0.5 and m["alertas_por_100"] == pytest.approx(100 / 3)
    assert 0 < m["pr_auc"] <= 1 and m["falsas_por_acierto"] == 1


def test_bootstrap_conglomerados_reproducible():
    g = np.repeat(np.arange(20), 10)
    x = np.arange(200, dtype=float)
    f = lambda i: {"media": float(x[i].mean())}   # noqa: E731
    assert evaluacion.bootstrap(g, f, b=200) == evaluacion.bootstrap(g, f, b=200)


# ---------------------------------------------------------------- modelos

def test_modelos_reproducibles_y_en_rango():
    rng = np.random.default_rng(5)
    X = pd.DataFrame(rng.normal(size=(600, 4)), columns=list("abcd"))
    X.iloc[::7, 1] = np.nan
    y = (X["a"].fillna(0) + rng.normal(0, 1, 600) > 1.2).astype(int).values
    for nombre in ("xgb_v020", "rf", "logit", "hurdle"):
        extra = {"max_casos": np.where(y == 1, 5, rng.integers(0, 2, 600))}
        a = modelos.crear(nombre).ajustar(X, y, extra).puntuar(X)
        b = modelos.crear(nombre).ajustar(X, y, extra).puntuar(X)
        assert np.allclose(a, b) and a.min() >= 0 and a.max() <= 1


def test_binomial_negativa():
    pytest.importorskip("statsmodels")
    rng = np.random.default_rng(6)
    X = pd.DataFrame({"x": rng.normal(size=800)})
    mu = np.exp(0.5 + 0.8 * X["x"])
    conteo = rng.negative_binomial(2, 2 / (2 + mu))
    m = modelos.crear("nb").ajustar(X, (conteo >= 5).astype(int), {"max_casos": conteo})
    p = modelos.puntuar(m, X, np.full(800, 5))
    assert 0 <= p.min() and p.max() <= 1
    assert np.corrcoef(p, X["x"])[0, 1] > 0.5
