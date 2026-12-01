"""Configuración central del pipeline."""
from __future__ import annotations

import os
from pathlib import Path

RAIZ_PIPELINE = Path(__file__).resolve().parents[1]
RAIZ_REPO = RAIZ_PIPELINE.parent

# Descargas crudas (no se suben a git; en GitHub Actions viven en actions/cache)
CACHE = Path(os.environ.get("VV_CACHE", RAIZ_PIPELINE / ".cache"))
# Datos procesados pequeños (sí se suben a git, para inspección y reproducibilidad)
PROCESADOS = Path(os.environ.get("VV_PROCESADOS", RAIZ_PIPELINE / "data" / "processed"))
REPORTES = Path(os.environ.get("VV_REPORTES", RAIZ_PIPELINE / "reports"))
# Salida que consume la app web (servida como archivos estáticos)
SALIDA_WEB = Path(os.environ.get("VV_SALIDA_WEB", RAIZ_REPO / "public" / "data" / "v1"))

for _d in (CACHE, PROCESADOS, REPORTES, SALIDA_WEB):
    _d.mkdir(parents=True, exist_ok=True)

# Península de Yucatán: Campeche (04), Quintana Roo (23), Yucatán (31)
ENTIDADES = {"04": "Campeche", "23": "Quintana Roo", "31": "Yucatán"}

# Municipio piloto y zona metropolitana donde se calculan colonias (AGEB urbanas)
MUNICIPIO_PILOTO = "31050"  # Mérida
MUNICIPIOS_COLONIAS = ["31050", "31041", "31101", "31059"]  # Mérida, Kanasín, Umán, Progreso

# Caja envolvente de la Península (grados) para recortar datos satelitales
BBOX = {"lat_min": 17.6, "lat_max": 22.0, "lon_min": -92.6, "lon_max": -86.5}

# Años de casos: desde el más antiguo disponible en datos abiertos de la DGE
ANIO_INICIO = 2020
ANIO_PRUEBA = 2025          # se evalúa (backtesting) con este año
ANIO_CALIBRACION = 2024     # año usado para calibrar probabilidades
HORIZONTES_SEMANAS = (1, 2, 3)  # +7, +14, +21 días

ZONA_HORARIA = "America/Merida"

# Semáforo (debe coincidir con src/config/semaforo.ts)
UMBRALES_NIVEL = [(70, "rojo"), (50, "naranja"), (25, "amarillo"), (0, "verde")]


def nivel_de(irv: float) -> str:
    for umbral, nivel in UMBRALES_NIVEL:
        if irv >= umbral:
            return nivel
    return "verde"
