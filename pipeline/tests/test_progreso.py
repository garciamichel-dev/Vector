"""Progreso en vivo: mensajes, etapas y tope de mensajes (con un documento de Firestore simulado)."""
import logging

from vigivector import progreso


class DocFalso:
    def __init__(self):
        self.datos = {}
        self.escrituras = 0

    def set(self, datos, merge=False):
        self.datos.update(datos)
        self.escrituras += 1


def test_progreso_registra_etapas_y_mensajes(monkeypatch):
    p = progreso._Progreso()
    doc = DocFalso()
    monkeypatch.setattr(p, "conectar", lambda: setattr(p, "doc", doc) or True)
    monkeypatch.setattr(progreso, "PROGRESO", p)
    p.iniciar(["dge", "modelo"], ["todo"])
    p.etapa("dge", 1, 2)
    manejador = progreso.ManejadorProgreso()
    registro = logging.getLogger("vigivector.dge")
    registro.addHandler(manejador)
    nivel_previo = registro.level
    registro.setLevel(logging.INFO)   # setLevel (no asignar .level) limpia la caché de niveles del logger
    try:
        registro.info("Descargando el archivo de la DGE\nlínea extra")
        registro.info("==== dge ====")  # encabezado interno: no se copia
    finally:
        registro.removeHandler(manejador)
        registro.setLevel(nivel_previo)
    p.fin_etapa("dge", "ok", 75)
    p.terminar([])
    textos = [m["x"] for m in doc.datos["mensajes"]]
    assert doc.datos["etapas_estado"] == {"dge": "ok", "modelo": "pendiente"}
    assert doc.datos["etapas_total"] == 2 and doc.datos["duraciones"]["dge"] == 75
    assert "Descargando el archivo de la DGE" in textos and not any(t.startswith("====") for t in textos)
    assert any("1 min 15 s" in t for t in textos)


def test_tope_de_mensajes(monkeypatch):
    p = progreso._Progreso()
    p.doc = DocFalso()
    for i in range(progreso.MAX_MENSAJES + 50):
        p.mensaje(f"m{i}", forzar=True)
    assert len(p.doc.datos["mensajes"]) == progreso.MAX_MENSAJES
    assert p.doc.datos["mensajes"][-1]["x"] == f"m{progreso.MAX_MENSAJES + 49}"
