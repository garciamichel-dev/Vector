import pandas as pd

from vigivector import config, panel


def test_combinados_activos_solo_sin_casos_propios():
    casos = pd.DataFrame({"municipio_id": ["04001", "04004", "04012"], "casos": [5, 3, 0]})
    comb = panel.combinados_activos(casos)
    assert comb == {k: v for k, v in config.MUNICIPIOS_COMBINADOS.items()}
    casos.loc[2, "casos"] = 1   # si la DGE empieza a registrar Seybaplaya, deja de combinarse
    assert "04012" not in panel.combinados_activos(casos)


def test_configurar_variables_opcionales():
    panel.configurar([], "final")
    base = len(panel.VARIABLES)
    panel.configurar(["tiempo_real", "serotipo"], "tiempo_real")
    assert "nc_inc_l1" in panel.VARIABLES and "serotipo_nuevo" in panel.VARIABLES
    assert len(panel.VARIABLES) == base + 4 and panel.MODO_CASOS[0] == "tiempo_real"
    panel.configurar()
