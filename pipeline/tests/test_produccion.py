"""Pruebas de los módulos de producción (plan 2.4): modelo, exportar, histórico, avisos y lectura de la DGE.

Cubren fuga de información (entrenamiento y variables), la regla de confirmación del naranja, la reutilización
del modelo semanal, cambios de columnas o codificación en la base de la DGE y la vigilancia de saltos anómalos.
"""
import io
import json
import pickle
import zipfile

import numpy as np
import pandas as pd
import pytest

from vigivector import avisos, config, exportar, historico, modelo, panel
from vigivector.fuentes import dge


# ---------------------------------------------------------------- apoyos

class _Clf:
    """Clasificador de juguete: la probabilidad es la columna inc_l2 (ya entre 0 y 1)."""

    def predict_proba(self, X):
        p = np.clip(np.asarray(X["inc_l2"], float), 0, 1)
        return np.column_stack([1 - p, p])


class _Reg:
    def predict(self, X):
        return np.zeros(len(X))


def _modelo_juguete(h=2):
    # Anclas: prob 0.25 → IRV 25, 0.5 → 50, 0.7 → 70 (interpolación lineal entre ellas)
    return modelo.ModeloHorizonte(h, _Clf(), np.array([0.0, 0.25, 0.5, 0.7, 1.0]), _Reg())


def _filas(probs, municipio="31050", inicio="2026-01-04", casos_4s_log=1.0):
    n = len(probs)
    d = pd.DataFrame({c: 0.0 for c in panel.VARIABLES}, index=range(n))
    d["inc_l2"] = probs
    d["municipio_id"] = municipio
    d["semana"] = pd.date_range(inicio, periods=n, freq="7D")
    d["casos_4s_log"] = casos_4s_log
    return d


# ---------------------------------------------------------------- modelo: confirmación del naranja

def test_naranja_necesita_dos_semanas_y_rojo_es_inmediato():
    m = _modelo_juguete()
    d = _filas([0.10, 0.55, 0.60, 0.20, 0.80, 0.55])
    irv = m.irv(d)
    base = m.irv_base(d)
    assert base[1] >= 50 and irv[1] == 49          # primera semana naranja: no confirmada → amarillo
    assert irv[2] == pytest.approx(base[2])         # segunda semana seguida ≥ 50: naranja confirmado
    assert irv[4] >= 70                             # rojo sin semana previa en alerta: se emite
    assert irv[5] == pytest.approx(base[5])         # semana previa en rojo (≥ 50): confirma el naranja
    assert irv[0] == pytest.approx(base[0]) and irv[3] == pytest.approx(base[3])


def test_confirmacion_no_cruza_huecos_ni_municipios():
    m = _modelo_juguete()
    a = _filas([0.60], municipio="31050", inicio="2026-01-04")
    b = _filas([0.60], municipio="31050", inicio="2026-01-18")   # dos semanas después: no es la previa
    c = _filas([0.60], municipio="31001", inicio="2026-01-11")   # otro municipio la semana siguiente
    d = pd.concat([a, b, c], ignore_index=True)
    assert (m.irv(d) == 49).all()


def test_confirmacion_usa_el_contexto_para_la_semana_previa():
    m = _modelo_juguete()
    todo = _filas([0.60, 0.60])
    vigente = todo.iloc[[1]]
    assert m.irv(vigente)[0] == 49                                   # sin contexto no se puede confirmar
    assert m.irv(vigente, contexto=todo)[0] == pytest.approx(m.irv_base(vigente)[0])


def test_sin_casos_recientes_no_hay_alerta():
    m = _modelo_juguete()
    d = _filas([0.9, 0.9], casos_4s_log=0.0)
    assert (m.irv(d) <= modelo.IRV_MAX_SIN_CASOS).all()


# ---------------------------------------------------------------- modelo: fuga de información

def test_entrenamiento_no_usa_el_anio_de_calibracion_ni_posteriores(monkeypatch):
    vistos = {}

    def falso(df, h, calib):
        vistos[h] = (df.copy(), calib.copy())
        return "m"

    monkeypatch.setattr(modelo, "_ajustar", falso)
    semanas = pd.date_range("2021-01-03", "2025-12-28", freq="7D")
    p = pd.DataFrame({"semana": semanas, "inc_l4": 1.0, "municipio_id": "31050"})
    for h in panel.HORIZONTES:
        p[f"y_h{h}"] = 0
    modelo.entrenar(p, 2024)
    for h, (ent, cal) in vistos.items():
        anio_obj = (ent["semana"] + pd.Timedelta(weeks=h)).dt.year
        assert anio_obj.max() < 2024, f"h={h}: entrenamiento con semanas objetivo de {anio_obj.max()}"
        assert ((cal["semana"] + pd.Timedelta(weeks=h)).dt.year == 2024).all()


def test_variables_de_casos_no_ven_las_ultimas_dos_semanas(tmp_path, monkeypatch):
    """Quitar los casos de las semanas t y t−1 no cambia ninguna variable de casos de la semana t."""
    t = pd.Timestamp("2025-06-01")
    destino = tmp_path / "proc"
    destino.mkdir()
    for f in config.PROCESADOS.iterdir():
        if f.is_file():
            (destino / f.name).write_bytes(f.read_bytes())
    original = panel.construir(semana_max=t, modo_casos="final")
    casos = pd.read_csv(destino / "casos_semanales.csv", parse_dates=["semana"], dtype={"municipio_id": str})
    casos[casos["semana"] < t - pd.Timedelta(weeks=1)].to_csv(destino / "casos_semanales.csv", index=False,
                                                              date_format="%Y-%m-%d")
    monkeypatch.setattr(config, "PROCESADOS", destino)
    recortado = panel.construir(semana_max=t, modo_casos="final")
    cols = [c for c in panel.GRUPOS_BASE["casos"] if c not in ("razon_umbral_l2", "razon_umbral_4s", "log_umbral")]
    a = original[original["semana"] == t].set_index("municipio_id")[cols].sort_index()
    b = recortado[recortado["semana"] == t].set_index("municipio_id")[cols].sort_index()
    pd.testing.assert_frame_equal(a, b)


# ---------------------------------------------------------------- exportar: modelo semanal reutilizado

@pytest.fixture
def modelos_falsos(monkeypatch, tmp_path):
    llamadas = []
    monkeypatch.setattr(exportar, "ARCHIVO_MODELOS", tmp_path / "modelos.pkl")
    monkeypatch.setattr(exportar, "entrenar", lambda p, anio, incluir_posteriores: llamadas.append(anio) or {"ok": anio})
    monkeypatch.delenv("VV_REENTRENAR", raising=False)
    return llamadas


def test_modelo_semanal_se_reutiliza(modelos_falsos):
    ahora = pd.Timestamp("2026-12-04 12:00")
    exportar.modelos_vigentes(None, 2025, ahora)
    exportar.modelos_vigentes(None, 2025, ahora + pd.Timedelta(days=3))
    assert modelos_falsos == [2025]


def test_modelo_se_reentrena_si_es_viejo_o_cambia_la_calibracion(modelos_falsos):
    ahora = pd.Timestamp("2026-12-04 12:00")
    exportar.modelos_vigentes(None, 2025, ahora)
    exportar.modelos_vigentes(None, 2025, ahora + pd.Timedelta(days=exportar.DIAS_MAX_MODELO + 1))
    exportar.modelos_vigentes(None, 2026, ahora + pd.Timedelta(days=exportar.DIAS_MAX_MODELO + 2))
    assert modelos_falsos == [2025, 2025, 2026]


def test_modelo_se_reentrena_si_cambia_la_version_o_se_pide(modelos_falsos, monkeypatch):
    ahora = pd.Timestamp("2026-12-04 12:00")
    exportar.modelos_vigentes(None, 2025, ahora)
    guardado = pickle.loads(exportar.ARCHIVO_MODELOS.read_bytes())
    guardado["version"] = "otra"
    exportar.ARCHIVO_MODELOS.write_bytes(pickle.dumps(guardado))
    exportar.modelos_vigentes(None, 2025, ahora)
    monkeypatch.setenv("VV_REENTRENAR", "1")
    exportar.modelos_vigentes(None, 2025, ahora)
    exportar.ARCHIVO_MODELOS.write_bytes(b"no es un pickle")
    monkeypatch.delenv("VV_REENTRENAR")
    exportar.modelos_vigentes(None, 2025, ahora)
    assert modelos_falsos == [2025] * 4


def test_metodologia_no_duplica_datos(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "PROCESADOS", tmp_path / "proc")
    config.PROCESADOS.mkdir()
    salida = tmp_path / "web"
    (salida / "metodologia" / "datos").mkdir(parents=True)
    (salida / "metodologia" / "datos" / "viejo.csv").write_text("x")
    p = pd.DataFrame({"municipio_id": ["31050", "31050"], "umbral_brote": [40.0, 40.0],
                      "semana": pd.to_datetime(["2026-01-04", "2026-01-11"])})
    m = {h: _modelo_juguete(h) for h in panel.HORIZONTES}
    exportar._metodologia(salida, p, m, 2025)
    assert not (salida / "metodologia" / "datos").exists()
    u = pd.read_csv(config.PROCESADOS / "umbrales_brote.csv", dtype={"municipio_id": str})
    assert u.to_dict("records") == [{"municipio_id": "31050", "umbral_brote_casos_semana": 40.0}]


# ---------------------------------------------------------------- histórico

def test_tabla_pronosticos_coherente_con_la_regla():
    m = {h: _modelo_juguete(h) for h in panel.HORIZONTES}
    for x in m.values():
        x.probabilidad = lambda X, _x=x: _x.clf.predict_proba(X)[:, 1]
        x.componentes = lambda X: pd.DataFrame({"clima": 50, "casos": 50, "estructura": 50}, index=X.index)
    contexto = _filas([0.6, 0.6, 0.3])
    contexto["umbral_brote"] = 5
    filas = contexto.iloc[[1, 2]]
    t = historico.tabla_pronosticos(filas, m, "prospectivo", pd.Series([pd.Timestamp("2026-01-20").date()] * 2),
                                    "prueba", 2025, contexto=contexto)
    assert len(t) == 2 * len(panel.HORIZONTES)
    assert (t["alerta_naranja"] == (t["irv"] >= modelo.UMBRAL_ALERTA).astype(int)).all()
    assert (t["alerta_roja"] == (t["irv"] >= 70).astype(int)).all()
    assert t.loc[t["semana_referencia"] == filas["semana"].iloc[0].date(), "alerta_naranja"].all()
    assert (t["objetivo_inicio"] >= t["semana_referencia"]).all()   # nunca antes de la semana de referencia


def test_version_del_modelo_cambia_con_la_regla(monkeypatch):
    v = historico.version_modelo()
    monkeypatch.setattr(historico, "CONFIRMACION", not historico.CONFIRMACION)
    assert historico.version_modelo() != v


# ---------------------------------------------------------------- DGE: columnas y codificación

def _zip(tmp_path, texto: str, cod: str = "utf-8"):
    ruta = tmp_path / "dengue.zip"
    with zipfile.ZipFile(ruta, "w") as z:
        z.writestr("base.csv", texto.encode(cod))
    return ruta


def test_dge_lee_latin1_y_nombres_alternativos(tmp_path):
    texto = ("ID_REGISTRO,entidad_res,MUNICIPIO_RES,FECHA_INICIO_SINTOMAS,ESTATUS_CASO,OBSERVACIÓN\n"
             "a,31,50,03/02/2026,1,Mérida\nb,23,5,04/02/2026,2,Cancún\nc,09,1,05/02/2026,1,CDMX\n")
    df = dge._leer(_zip(tmp_path, texto, "latin-1"))
    assert sorted(df["ent"]) == ["23", "31"] and df["fecha"].notna().all()
    dge.validar(df, "prueba")


def test_dge_falla_si_falta_una_columna(tmp_path):
    texto = "ENTIDAD_RES,MUNICIPIO_RES,ESTATUS_CASO\n31,50,1\n"
    with pytest.raises(KeyError, match="FECHA"):
        dge._leer(_zip(tmp_path, texto))


@pytest.mark.parametrize("campo,valor,mensaje", [
    ("estatus", "CONFIRMADO", "ESTATUS_CASO"),
    ("fecha", None, "fechas"),
    ("mun", "MÉRIDA", "MUNICIPIO_RES"),
])
def test_dge_detecta_cambio_de_codificacion(campo, valor, mensaje):
    df = pd.DataFrame({"ent": "31", "mun": "50", "estatus": "1",
                       "fecha": pd.Timestamp("2026-02-03")}, index=range(100))
    dge.validar(df)
    df.loc[:10, campo] = valor
    with pytest.raises(ValueError, match=mensaje):
        dge.validar(df)


# ---------------------------------------------------------------- avisos: vigilancia de saltos

def _publicar(salida, semana, niveles, a50=0.3):
    (salida / "riesgo" / semana).mkdir(parents=True, exist_ok=True)
    (salida / "riesgo" / "index.json").write_text(json.dumps({"vigente": semana}))
    (salida / "riesgo" / semana / "municipios.json").write_text(
        json.dumps({f"{i:05d}": {"nivel": n} for i, n in enumerate(niveles)}))
    (salida / "metodologia").mkdir(exist_ok=True)
    (salida / "metodologia" / "modelo.json").write_text(json.dumps({"anclas_probabilidad": {"2": [0, 0.1, a50, 0.6, 1]}}))


def test_vigilancia_detecta_salto_de_alertas_y_de_calibracion(tmp_path):
    estado = tmp_path / "estado.json"
    _publicar(tmp_path, "2026-11-22", ["verde"] * 120 + ["naranja"] * 10)
    assert avisos.revisar_saltos(tmp_path, estado) == []                       # primera vez: solo registra
    _publicar(tmp_path, "2026-11-22", ["naranja"] * 130)
    assert avisos.revisar_saltos(tmp_path, estado) == []                       # misma semana: no compara
    _publicar(tmp_path, "2026-11-29", ["verde"] * 125 + ["rojo"] * 5)
    assert avisos.revisar_saltos(tmp_path, estado) == []                       # cambio pequeño (10 → 5)
    _publicar(tmp_path, "2026-12-06", ["verde"] * 95 + ["naranja"] * 35, a50=0.05)
    problemas = avisos.revisar_saltos(tmp_path, estado)
    assert any("municipios en alerta" in p for p in problemas)
    assert any("calibración" in p for p in problemas)


def test_vigilancia_reporta_fallos(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "REPORTES", tmp_path)
    monkeypatch.setattr(config, "SALIDA_WEB", tmp_path / "web")
    monkeypatch.setattr(avisos, "ESTADO_VIGILANCIA", tmp_path / "vig.json")
    monkeypatch.setattr(avisos, "enviar_correo", lambda *a, **k: 0)
    monkeypatch.setattr(avisos, "_usuarios", lambda: [])
    (tmp_path / "fallos.json").write_text(json.dumps({"fallos": ["dge"], "detalle": {"dge": "ValueError: 40 %"}}))
    res = avisos.vigilancia()
    assert any("dge" in p for p in res["problemas"])


# ---------------------------------------------------------------- metodología publicada = reportes

def test_metodologia_publicada_sincronizada_con_reportes():
    """public/data/v1/metodologia debe ser copia exacta de pipeline/reports (la etapa «predecir» la copia)."""
    reportes = config.RAIZ_PIPELINE / "reports"
    publicada = config.RAIZ_REPO / "public" / "data" / "v1" / "metodologia"
    assert avisos.revisar_metodologia(reportes, publicada) == []


def test_revisar_metodologia_detecta_diferencias(tmp_path):
    r, p = tmp_path / "r", tmp_path / "p"
    r.mkdir()
    p.mkdir()
    (r / "metricas.json").write_text("{\"v\": 2}")
    (p / "metricas.json").write_text("{\"v\": 1}")
    assert "metricas.json" in avisos.revisar_metodologia(r, p)[0]
    (p / "metricas.json").write_text("{\"v\": 2}")
    assert avisos.revisar_metodologia(r, p) == []


# ---------------------------------------------------------------- casos esperados y señal de aumento (0.4)

def test_direccion_del_riesgo_y_tendencia_de_casos():
    d = modelo.direccion_riesgo(np.array([60, 52, 40]), np.array([50, 50, 50]))
    assert d.tolist() == ["ascenso", "estable", "descenso"]
    t = modelo.tendencia_casos(np.array([10, 4, 2, 0]), np.array([4, 4, 4, 0]))
    assert t.tolist() == ["ascenso", "estable", "descenso", "estable"]


def test_ficha_municipal_publica_casos_aproximados_y_senal_de_aumento():
    fila = pd.Series({"municipio_id": "31050", "nombre": "Mérida", "casos_ult": 30.0, "poblacion": 995129.0,
                      "fraccion_poblacion": 1.0, "comp_clima": 50, "comp_casos": 60, "comp_estructura": 40,
                      "casos_pred_h1": 31.4, "casos_pred_h2": 33.6, "casos_pred_h3": np.nan})
    z = exportar._props_municipio(fila, {0: 40, 1: 42, 2: 47, 3: 50}, fila, 38)
    assert z["casos_pronostico"] == [{"horizonte_dias": 7, "casos": 31}, {"horizonte_dias": 14, "casos": 34}]
    assert z["riesgo_sube_14d"] is True
    assert "tendencia" not in z["casos_pronostico"][0]          # la dirección de casos no se publica
    z = exportar._props_municipio(fila, {0: 40, 1: 42, 2: 30, 3: 50}, fila, 38)
    assert z["riesgo_sube_14d"] is False


# ---------------------------------------------------------------- archivo fuera de Git (plan 5)

def test_archivar_colonias_conserva_la_linea_de_tiempo(tmp_path, monkeypatch):
    from vigivector import archivo
    monkeypatch.setattr(archivo, "CARPETA", tmp_path / "archivo")
    web = tmp_path / "web"
    semanas = [str(d.date()) for d in pd.date_range("2026-08-02", periods=12, freq="7D")]
    for s in semanas:
        (web / "riesgo" / s / "colonias").mkdir(parents=True)
        (web / "riesgo" / s / "municipios.json").write_text("{}")
        (web / "riesgo" / s / "colonias" / "31050.json").write_text(json.dumps(
            {"3105000010027": {"id": "3105000010027", "irv": 40, "nivel": "amarillo", "componentes": {"clima": 50},
                               "pronostico": [{"horizonte_dias": 14, "irv": 45}]}}))
    archivadas = archivo.archivar_colonias(web)
    assert archivadas == semanas[:3]
    assert archivo.semanas_con_colonias(web) == semanas[3:]                   # quedan las 9 más recientes
    assert all((web / "riesgo" / s / "municipios.json").exists() for s in semanas)   # el IRV municipal se queda
    t = pd.read_parquet(tmp_path / "archivo" / "colonias" / f"colonias_{semanas[0]}.parquet")
    assert t.loc[0, "irv"] == 40 and t.loc[0, "pronostico_14d"] == 45 and t.loc[0, "componentes_clima"] == 50
    assert archivo.archivar_colonias(web) == []                               # idempotente


def _simular_aviso(monkeypatch, tmp_path, con_sitio):
    """Corre avisos.ejecutar con una subida a rojo y devuelve (asunto, html, texto, url_push, params_whatsapp)."""
    from vigivector import avisos, operacion
    sal = tmp_path / "web"
    (sal / "riesgo" / "2026-12-14").mkdir(parents=True)
    (sal / "riesgo" / "index.json").write_text(json.dumps({"vigente": "2026-12-14"}))
    z = {"nombre": "Mérida", "nivel": "rojo", "irv": 80, "pronostico": [], "casos_semana": 3}
    (sal / "riesgo" / "2026-12-14" / "municipios.json").write_text(json.dumps({"31050": z}))
    est = tmp_path / "estado.json"
    est.write_text(json.dumps({"31050": {"nivel": "verde", "semana": "2026-12-07"}}))
    monkeypatch.setattr(avisos.config, "SALIDA_WEB", sal)
    monkeypatch.setattr(avisos, "ESTADO", est)
    monkeypatch.setattr(avisos, "_usuarios", lambda: [{"uid": "u", "email": "a@b.mx", "rol": "admin",
                                                        "avisos": {"correo": True, "push": True, "whatsapp": True},
                                                        "tokens_push": ["t"], "telefono": "+5219990000000"}])
    monkeypatch.setattr(avisos, "_con_sitio", lambda: con_sitio)
    op = operacion.cargar()
    op["avisos"].update({"pausados": False, "correo": True, "push": True, "whatsapp": True, "correos_extra": []})
    monkeypatch.setattr(operacion, "cargar", lambda: op)
    visto = {}
    monkeypatch.setattr(avisos, "enviar_correo", lambda d, t, h, x: visto.update(html=h, texto=x) or 1)
    monkeypatch.setattr(avisos, "enviar_push", lambda tk, t, c, url: visto.update(push=url) or (1, []))
    monkeypatch.setattr(avisos, "enviar_whatsapp", lambda tel, p: visto.update(wa=p) or 1)
    monkeypatch.setattr(avisos, "_quitar_tokens", lambda i: None)
    avisos.ejecutar()
    return visto


def test_avisos_no_enlazan_el_sitio_por_defecto(monkeypatch, tmp_path):
    v = _simular_aviso(monkeypatch, tmp_path, con_sitio=False)
    assert "vigivector" not in v["html"].lower() and "<a " not in v["html"]
    assert "http" not in v["texto"] and "Mis avisos" not in v["html"]
    assert v["push"] is None and all("http" not in p for p in v["wa"])


def test_avisos_enlazan_el_sitio_si_se_activa(monkeypatch, tmp_path):
    v = _simular_aviso(monkeypatch, tmp_path, con_sitio=True)
    assert "/tablero?municipio=31050" in v["html"] and v["push"].startswith("http")
