import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# Las pruebas no escriben en las carpetas del repositorio
_tmp = tempfile.mkdtemp()
for var in ("VV_CACHE", "VV_REPORTES", "VV_SALIDA_WEB"):
    os.environ.setdefault(var, os.path.join(_tmp, var.lower()))
