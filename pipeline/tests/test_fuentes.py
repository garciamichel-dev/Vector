import numpy as np
import pandas as pd

from vigivector.fuentes import dge, inegi


def test_fechas_detecta_formato():
    s = pd.Series(["03/02/2024", "15/02/2024", "29/02/2024"])
    f = dge._fechas(s)
    assert f.dt.month.tolist() == [2, 2, 2] and f.dt.day.tolist() == [3, 15, 29]


def test_dms_a_decimal():
    assert abs(inegi._dms("89°37'26.208\" W") + 89.62395) < 1e-4
    assert abs(inegi._dms("20°58'1.2\" N") - 20.967) < 1e-3
    assert inegi._dms("-89.5") == -89.5
    assert np.isnan(inegi._dms(np.nan))
