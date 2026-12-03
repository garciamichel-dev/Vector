"""Configuración operativa editable desde la app (Administración), documento Firestore config/operacion.

La etapa «app» la descarga a la caché del pipeline (no se sube a git: incluye correos). Si no hay
copia (sin cuenta de servicio), se usan los valores predeterminados de este módulo y de config.CAMPO.

  avisos    nivel_minimo (naranja|rojo), correo, push, whatsapp, correos_extra, pausados
  boletin   activo, dia (0 = lunes … 6 = domingo), hora (0–23, Mérida), mostrar_sitio, introduccion, correos_extra
  campo     umbrales y topes de la señal de campo (mismas claves que config.CAMPO)
"""
from __future__ import annotations

import copy
import json
import logging

from . import config

log = logging.getLogger("vigivector.operacion")

RUTA = config.CACHE / "app_config_operacion.json"
CAMPO_BASE = dict(config.CAMPO)

PREDETERMINADA = {
    "avisos": {"nivel_minimo": "naranja", "correo": True, "push": True, "whatsapp": False,
               "correos_extra": [], "pausados": False},
    "boletin": {"activo": True, "dia": 4, "hora": 8, "mostrar_sitio": False, "introduccion": "",
                "correos_extra": []},
    "campo": CAMPO_BASE,
}


def _num(v, defecto: float, lo: float, hi: float) -> float:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return defecto
    return min(hi, max(lo, x))


def cargar() -> dict:
    """Configuración vigente (predeterminada + lo guardado en la app, validado)."""
    cfg = copy.deepcopy(PREDETERMINADA)
    try:
        crudo = json.loads(RUTA.read_text()) if RUTA.exists() else {}
    except (OSError, json.JSONDecodeError):
        crudo = {}
    a = crudo.get("avisos") or {}
    if a:
        cfg["avisos"].update({
            "nivel_minimo": a.get("nivel_minimo") if a.get("nivel_minimo") in ("naranja", "rojo") else "naranja",
            "correo": bool(a.get("correo", True)), "push": bool(a.get("push", True)),
            "whatsapp": bool(a.get("whatsapp", False)), "pausados": bool(a.get("pausados", False)),
            "correos_extra": [str(x).strip() for x in a.get("correos_extra") or [] if "@" in str(x)][:50],
        })
    b = crudo.get("boletin") or {}
    if b:
        cfg["boletin"].update({
            "activo": bool(b.get("activo", True)),
            "dia": int(_num(b.get("dia"), 4, 0, 6)), "hora": int(_num(b.get("hora"), 8, 0, 23)),
            "mostrar_sitio": bool(b.get("mostrar_sitio", False)),
            "introduccion": str(b.get("introduccion") or "")[:600],
            "correos_extra": [str(x).strip() for x in b.get("correos_extra") or [] if "@" in str(x)][:50],
        })
    c = crudo.get("campo") or {}
    for k, base in CAMPO_BASE.items():
        if k in c:
            cfg["campo"][k] = _num(c[k], base, 0, 100)
    return cfg


def aplicar() -> None:
    """Aplica los umbrales de campo configurados a config.CAMPO (lo usa la señal municipal)."""
    config.CAMPO.clear()
    config.CAMPO.update(cargar()["campo"])


def guardar_copia(datos: dict | None) -> None:
    RUTA.parent.mkdir(parents=True, exist_ok=True)
    RUTA.write_text(json.dumps(datos or {}, ensure_ascii=False, default=str))
    aplicar()
    log.info("Configuración operativa de la app: %s", "guardada" if datos else "sin documento (predeterminada)")
