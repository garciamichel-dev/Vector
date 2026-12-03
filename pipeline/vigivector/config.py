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

# Municipio piloto (vista inicial y gráficas del reporte). Las colonias (AGEB) cubren toda la Península.
MUNICIPIO_PILOTO = "31050"  # Mérida

# Caja envolvente de la Península (grados) para recortar datos satelitales
BBOX = {"lat_min": 17.6, "lat_max": 22.0, "lon_min": -92.6, "lon_max": -86.5}

# Años de casos: desde el más antiguo disponible en datos abiertos de la DGE
ANIO_INICIO = 2020
ANIO_PRUEBA = 2025          # se evalúa (backtesting) con este año
ANIO_CALIBRACION = 2024     # año usado para calibrar probabilidades
HORIZONTES_SEMANAS = (1, 2, 3)  # +7, +14, +21 días

ZONA_HORARIA = "America/Merida"

# Municipios creados recientemente que la Secretaría de Salud todavía registra dentro del municipio
# del que se separaron (sus casos aparecen en el de origen). Mientras no tengan ningún caso propio en
# la base de la DGE, su riesgo se calcula con los casos del conjunto (origen + nuevo) sobre la
# población sumada, y los casos mostrados se reparten por población (marcados como estimación).
MUNICIPIOS_COMBINADOS = {
    "04012": "04004",  # Seybaplaya ← Champotón
    "04013": "04001",  # Dzitbalché ← Calkiní
}

# Señal de campo (reportes, ovitrampas, encuestas larvarias) que ajusta el IRV. Regla experta provisional,
# no entrenada; los umbrales deben validarse con el programa estatal de control de vectores.
CAMPO = {
    "indice_casa_nivel_1": 5.0,     # % de casas con larvas: suma AJUSTE_NIVEL_1 puntos
    "indice_casa_nivel_2": 10.0,    # suma AJUSTE_NIVEL_2 puntos
    "ajuste_nivel_1": 5.0,
    "ajuste_nivel_2": 10.0,
    "ovitrampas_positivas": 0.5,    # fracción de ovitrampas con huevos que suma 5 puntos
    "reportes_por_10mil_por_punto": 2.0,
    "ajuste_reportes_max": 5.0,
    "ajuste_total_max": 10.0,
}

# Semáforo (debe coincidir con src/config/semaforo.ts)
UMBRALES_NIVEL = [(70, "rojo"), (50, "naranja"), (25, "amarillo"), (0, "verde")]


class EtapaOmitida(Exception):
    """Una etapa que no puede correr por falta de configuración (p. ej. un secreto); no es un fallo."""


def nivel_de(irv: float) -> str:
    for umbral, nivel in UMBRALES_NIVEL:
        if irv >= umbral:
            return nivel
    return "verde"
