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


# ---- Fuentes externas inestables (Overpass, Earthdata) ----
import json

import pytest

from vigivector import config
from vigivector.fuentes import imerg, osm


class _Resp:
    def __init__(self, texto="", status=200):
        self.text, self.status_code = texto, status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def json(self):
        return json.loads(self.text)


class _Sesion:
    def __init__(self, respuestas):
        self.respuestas, self.llamadas = list(respuestas), []

    def post(self, url, data=None, timeout=None):
        self.llamadas.append(url)
        r = self.respuestas.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


OK = _Resp(json.dumps({"elements": [{"lat": 1, "lon": 2, "tags": {}}]}))


def test_overpass_respuesta_vacia_se_reintenta_y_recupera(monkeypatch):
    monkeypatch.setattr(osm.time, "sleep", lambda s: None)
    s = _Sesion([_Resp(""), _Resp("<html>Too many requests</html>"), OK])
    assert osm._consulta(s, "q") == [{"lat": 1, "lon": 2, "tags": {}}]
    assert len(s.llamadas) == 3 and len(set(s.llamadas)) == 1


def test_overpass_pasa_al_siguiente_servidor(monkeypatch):
    monkeypatch.setattr(osm.time, "sleep", lambda s: None)
    s = _Sesion([_Resp("")] * osm.INTENTOS + [OK])
    assert osm._consulta(s, "q")
    assert s.llamadas[-1] == osm.SERVIDORES[1]


def test_overpass_mensaje_claro_cuando_nadie_responde(monkeypatch):
    monkeypatch.setattr(osm.time, "sleep", lambda s: None)
    s = _Sesion([_Resp("<html>saturado</html>")] * (osm.INTENTOS * len(osm.SERVIDORES)))
    with pytest.raises(RuntimeError, match="no respondió en ningún servidor.*no es JSON"):
        osm._consulta(s, "q")


def test_overpass_resultado_parcial_por_timeout_no_se_acepta():
    r = _Resp(json.dumps({"elements": [], "remark": "runtime error: Query timed out"}))
    with pytest.raises(ValueError, match="Overpass avisa"):
        osm._leer_elementos(r)


def _falla_overpass(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "PROCESADOS", tmp_path)
    monkeypatch.setattr(osm, "sesion", lambda: object())
    monkeypatch.setattr(osm, "_bbox_agebs", lambda: "0,0,1,1")
    monkeypatch.setattr(osm, "_consulta", lambda s, q: (_ for _ in ()).throw(RuntimeError("Overpass no respondió")))


def test_osm_conserva_copia_previa_si_overpass_cae(monkeypatch, tmp_path):
    _falla_overpass(monkeypatch, tmp_path)
    for f in osm.SALIDAS:
        (tmp_path / f).write_text("a,b\n1,2\n")
    with pytest.raises(config.EtapaOmitida, match="copia previa"):
        osm.ejecutar()
    assert (tmp_path / "infraestructura.csv").read_text() == "a,b\n1,2\n"  # intacta


def test_osm_sin_copia_previa_si_falla(monkeypatch, tmp_path):
    _falla_overpass(monkeypatch, tmp_path)
    with pytest.raises(RuntimeError):
        osm.ejecutar()


def test_imerg_reintenta_el_inicio_de_sesion(monkeypatch):
    import sys
    import types
    intentos = []

    def login(strategy):
        intentos.append(1)
        if len(intentos) < 3:
            raise TimeoutError("Read timed out. (read timeout=10)")

    falso = types.SimpleNamespace(login=login, get_requests_https_session=lambda: __import__("requests").Session())
    monkeypatch.setitem(sys.modules, "earthaccess", falso)
    monkeypatch.setattr(imerg.time, "sleep", lambda s: None)
    imerg._Cliente()
    assert len(intentos) == 3


def test_imerg_conserva_lluvia_previa_si_earthdata_no_responde(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "PROCESADOS", tmp_path)
    (tmp_path / "lluvia_semanal.csv").write_text("municipio_id\n31050\n")

    def cae(self):
        raise RuntimeError("Earthdata no respondió al iniciar sesión: timeout")
    monkeypatch.setattr(imerg._Cliente, "__init__", cae)
    with pytest.raises(config.EtapaOmitida, match="copia previa"):
        imerg.ejecutar()
