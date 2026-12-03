"""python -m vigivector.v030 {auditoria|desarrollo|final|todo}"""
from __future__ import annotations

import logging
import sys

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
for ruidoso in ("vigivector.tiempo_real", "vigivector.panel", "vigivector.modelo"):
    logging.getLogger(ruidoso).setLevel(logging.WARNING)


def main(args: list[str]) -> int:
    from . import auditoria, desarrollo, final
    cmd = args[0] if args else "todo"
    if cmd in ("auditoria", "todo"):
        auditoria.ejecutar()
    if cmd in ("desarrollo", "todo"):
        desarrollo.ejecutar()
    if cmd in ("final", "todo"):
        final.ejecutar()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
