"""python -m vigivector.v040 [generar] [evaluar]"""
from __future__ import annotations

import logging
import sys

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")

if __name__ == "__main__":
    etapas = sys.argv[1:] or ["generar", "evaluar"]
    if "generar" in etapas:
        from . import generar
        generar.ejecutar()
    if "evaluar" in etapas:
        from . import evaluar
        evaluar.ejecutar()
