"""Configuración operativa editada en Administración: validación y valores predeterminados."""
import json

from vigivector import config, operacion


def test_predeterminada_sin_copia(tmp_path, monkeypatch):
    monkeypatch.setattr(operacion, "RUTA", tmp_path / "no_existe.json")
    c = operacion.cargar()
    assert c["avisos"]["nivel_minimo"] == "naranja"
    assert c["boletin"]["dia"] == 4 and c["boletin"]["hora"] == 8
    assert c["boletin"]["mostrar_sitio"] is False
    assert c["campo"] == operacion.CAMPO_BASE


def test_valida_valores(tmp_path, monkeypatch):
    ruta = tmp_path / "op.json"
    ruta.write_text(json.dumps({
        "avisos": {"nivel_minimo": "morado", "pausados": True, "correos_extra": ["a@b.mx", "basura"]},
        "boletin": {"dia": 9, "hora": -3, "introduccion": "x" * 900},
        "campo": {"ajuste_total_max": 500, "indice_casa_nivel_1": "7"},
    }))
    monkeypatch.setattr(operacion, "RUTA", ruta)
    c = operacion.cargar()
    assert c["avisos"]["nivel_minimo"] == "naranja" and c["avisos"]["pausados"] is True
    assert c["avisos"]["correos_extra"] == ["a@b.mx"]
    assert c["boletin"]["dia"] == 6 and c["boletin"]["hora"] == 0
    assert len(c["boletin"]["introduccion"]) == 600
    assert c["campo"]["ajuste_total_max"] == 100 and c["campo"]["indice_casa_nivel_1"] == 7.0
    original = dict(config.CAMPO)
    try:
        operacion.aplicar()
        assert config.CAMPO["indice_casa_nivel_1"] == 7.0
    finally:
        config.CAMPO.clear()
        config.CAMPO.update(original)
