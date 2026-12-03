import numpy as np
import pandas as pd

from vigivector import estadistica


def test_binarias_matriz_y_mcc():
    y = np.array([1, 0, 1, 0])
    alerta = np.array([True, True, False, False])
    m = estadistica.binarias(y, alerta)
    assert (m["vp"], m["fp"], m["fn"], m["vn"]) == (1, 1, 1, 1)
    assert m["sensibilidad"] == 0.5 and m["precision"] == 0.5
    assert abs(m["mcc"]) < 1e-12


def test_brier_skill_contra_climatologia():
    y = np.array([0, 0, 0, 1])
    perfecto = estadistica.brier(y, y.astype(float), referencia=0.25)
    assert perfecto["brier"] == 0 and perfecto["brier_skill"] == 1
    clima = estadistica.brier(y, np.full(4, 0.25), referencia=0.25)
    assert abs(clima["brier_skill"]) < 1e-12


def test_bootstrap_contiene_estimacion():
    rng = np.random.default_rng(0)
    mun = np.repeat(np.arange(30), 20)
    y = rng.random(len(mun)) < 0.2
    score = y * 0.5 + rng.random(len(mun))
    ic = estadistica.bootstrap(mun, {"y": y.astype(int), "s": score},
                               lambda a: {"auc": estadistica.auc(a["y"], a["s"])}, b=200)
    puntual = estadistica.auc(y.astype(int), score)
    assert ic["auc"][0] <= puntual <= ic["auc"][1]


def test_canal_endemico_cuartiles():
    semanas = pd.date_range("2018-01-07", "2023-12-31", freq="7D")
    df = pd.DataFrame({"municipio_id": "31050", "semana": semanas, "casos": 10.0})
    c = estadistica.canal_endemico(df)
    fila = c[(c["anio"] == 2023) & (c["sem"] == 20)].iloc[0]
    assert fila["q1"] == fila["q2"] == fila["q3"] == 10.0
