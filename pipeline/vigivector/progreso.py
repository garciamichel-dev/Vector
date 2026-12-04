"""Progreso en vivo de cada corrida, para seguirla desde Administración → Modelo y corridas.

Escribe en Firestore el documento corridas/{GITHUB_RUN_ID} (solo lo leen administradores):
  etapas_plan, etapa_actual, etapa_indice, etapas_total, etapas_estado {etapa: en_curso|ok|omitida|fallo},
  mensajes [{t, n, x}] (los últimos 300 mensajes informativos del registro), inicio, actualizado.

Necesita el secreto FIREBASE_SERVICE_ACCOUNT y solo actúa dentro de GitHub Actions. Si algo falla al
escribir, el proceso sigue igual (el progreso es informativo; tras 3 errores se desactiva).
"""
from __future__ import annotations

import datetime as dt
import logging
import os
import threading
import time

log = logging.getLogger("vigivector.progreso")

MAX_MENSAJES = 300
INTERVALO_S = 3.0

NOMBRES = {
    "inegi": "Censo y cartografía (INEGI)", "osm": "Infraestructura (OpenStreetMap)",
    "dge": "Casos de dengue (Secretaría de Salud, DGE)", "dge_cortes": "Cortes semanales de la DGE (retraso de notificación)",
    "power": "Clima (NASA POWER)", "imerg": "Lluvia satelital (NASA IMERG)", "modis": "Vegetación (MODIS, experimental)",
    "osm_hospedaje": "Hospedajes de OpenStreetMap (experimental)", "serotipos": "Serotipos (experimental)",
    "app": "Reportes ciudadanos, brigadas y configuración (app)", "modelo": "Entrenamiento y validación del modelo",
    "predecir": "Pronóstico vigente y archivos del mapa", "historico": "Predicción vs. casos reales",
    "validacion_colonias": "Validación por colonia", "publicacion": "Cita del proyecto (CITATION.cff)",
    "boletin": "Boletín semanal (PDF)", "avisos": "Avisos por subida de nivel", "vigilancia": "Vigilancia del sistema",
    "experimentos": "Experimentos de selección de variables", "retrospectivo": "Histórico retrospectivo",
    "diagnostico": "Diagnóstico",
}


def _ahora() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


class _Progreso:
    def __init__(self) -> None:
        self.doc = None
        self.mensajes: list[dict] = []
        self.datos: dict = {}
        self.pendiente = False
        self.ultimo = 0.0
        self.errores = 0
        self.lock = threading.Lock()

    # -------------------------------------------------------------- conexión
    def conectar(self) -> bool:
        run = os.environ.get("GITHUB_RUN_ID")
        if not run or not os.environ.get("FIREBASE_SERVICE_ACCOUNT", "").strip():
            return False
        try:
            from .fuentes.app_firestore import cliente
            db = cliente()
            if db is None:
                return False
            self.doc = db.collection("corridas").document(run)
            previo = self.doc.get()
            if previo.exists:  # segundo proceso de la misma corrida (p. ej. la vigilancia)
                d = previo.to_dict() or {}
                self.mensajes = list(d.get("mensajes") or [])[-MAX_MENSAJES:]
                self.datos = {"etapas_estado": dict(d.get("etapas_estado") or {})}
            threading.Thread(target=self._vaciar_periodicamente, daemon=True).start()
            return True
        except Exception as e:  # noqa: BLE001
            log.warning("Progreso en vivo desactivado: %s", e)
            self.doc = None
            return False

    def _vaciar_periodicamente(self) -> None:
        """Envía los mensajes acumulados aunque el proceso pase un rato sin registrar nada nuevo."""
        while self.doc is not None:
            time.sleep(INTERVALO_S)
            if self.pendiente:
                self._escribir()

    def _escribir(self, forzar: bool = False) -> None:
        if self.doc is None or (not forzar and time.time() - self.ultimo < INTERVALO_S):
            return
        with self.lock:
            datos = {**self.datos, "mensajes": self.mensajes[-MAX_MENSAJES:], "actualizado": _ahora()}
            self.pendiente = False
            self.ultimo = time.time()
        try:
            self.doc.set(datos, merge=True)
            self.errores = 0
        except Exception as e:  # noqa: BLE001
            self.errores += 1
            if self.errores >= 3:
                self.doc = None
                logging.getLogger("vigivector").warning("Progreso en vivo desactivado tras 3 errores: %s", e)

    # -------------------------------------------------------------- API
    def mensaje(self, texto: str, nivel: str = "info", forzar: bool = False) -> None:
        if self.doc is None:
            return
        texto = texto.strip().splitlines()[0][:300] if texto and texto.strip() else ""
        if not texto:
            return
        with self.lock:
            self.mensajes.append({"t": _ahora(), "n": nivel, "x": texto})
            self.mensajes = self.mensajes[-MAX_MENSAJES:]
            self.pendiente = True
        self._escribir(forzar)

    def iniciar(self, plan: list[str], solicitadas: list[str]) -> None:
        if not self.conectar():
            return
        estado = self.datos.get("etapas_estado", {})
        if plan == ["vigilancia"] and estado:
            # La vigilancia corre como un proceso aparte al final: se agrega al plan existente
            self.datos = {"etapas_estado": {**estado, "vigilancia": "pendiente"}}
        else:
            self.datos = {
                "run_id": os.environ.get("GITHUB_RUN_ID"), "rama": os.environ.get("GITHUB_REF_NAME", ""),
                "evento": os.environ.get("GITHUB_EVENT_NAME", ""), "etapas_solicitadas": solicitadas,
                "etapas_plan": plan, "etapas_total": len(plan), "etapa_indice": 0, "etapa_actual": "",
                "etapas_estado": {e: "pendiente" for e in plan}, "inicio": _ahora(), "nombres": NOMBRES,
            }
        self.mensaje(f"Inicia el proceso: {len(plan)} etapa(s) por hacer.", forzar=True)

    def etapa(self, nombre: str, indice: int, total: int) -> None:
        if self.doc is None:
            return
        with self.lock:
            self.datos["etapa_actual"] = nombre
            if nombre != "vigilancia" or "etapas_plan" in self.datos:
                self.datos["etapa_indice"] = indice
            self.datos.setdefault("etapas_estado", {})[nombre] = "en_curso"
        self.mensaje(f"Etapa {indice} de {total}: {NOMBRES.get(nombre, nombre)}…", "etapa", forzar=True)

    def fin_etapa(self, nombre: str, estado: str, segundos: float, detalle: str = "") -> None:
        if self.doc is None:
            return
        with self.lock:
            self.datos.setdefault("etapas_estado", {})[nombre] = estado
            self.datos.setdefault("duraciones", {})[nombre] = round(segundos)
        texto = {"ok": f"✓ {NOMBRES.get(nombre, nombre)}: terminada en {_duracion(segundos)}.",
                 "omitida": f"– {NOMBRES.get(nombre, nombre)}: omitida ({detalle}).",
                 "fallo": f"✗ {NOMBRES.get(nombre, nombre)}: falló ({detalle})."}[estado]
        self.mensaje(texto, "error" if estado == "fallo" else ("aviso" if estado == "omitida" else "ok"), forzar=True)

    def terminar(self, fallos: list[str]) -> None:
        if self.doc is None:
            return
        with self.lock:
            self.datos["etapa_actual"] = ""
            self.datos["python_terminado"] = _ahora()
            self.datos["fallos"] = fallos
        self.mensaje("Cálculo terminado. Guardando y publicando los resultados…" if not fallos
                     else f"Cálculo terminado con fallos en: {', '.join(fallos)}. Guardando lo demás…",
                     "error" if fallos else "ok", forzar=True)


def _duracion(s: float) -> str:
    s = int(round(s))
    return f"{s // 60} min {s % 60:02d} s" if s >= 60 else f"{s} s"


PROGRESO = _Progreso()


class ManejadorProgreso(logging.Handler):
    """Copia al progreso en vivo los mensajes informativos del registro (sin trazas de error)."""

    def emit(self, record: logging.LogRecord) -> None:
        try:
            if record.name.startswith("vigivector.progreso") or record.levelno < logging.INFO:
                return
            texto = record.getMessage()
            if texto.startswith("===="):  # los encabezados de etapa se escriben con nombres legibles
                return
            nivel = "error" if record.levelno >= logging.ERROR else ("aviso" if record.levelno >= logging.WARNING else "info")
            PROGRESO.mensaje(texto, nivel)
        except Exception:  # noqa: BLE001
            pass


def instalar() -> None:
    logging.getLogger("vigivector").addHandler(ManejadorProgreso(level=logging.INFO))
