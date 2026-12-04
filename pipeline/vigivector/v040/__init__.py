"""VigiVector 0.4 (experimental): reglas de alerta, calibración, bandas de casos y curvas de decisión.

Usa la infraestructura de validación de la 0.3 (particiones con embargo, modelos y calibradores) y deja todo
pre-registrado en pipeline/reports/v040/PREREGISTRO.md. No modifica el modelo de producción: lo que pase los
criterios pre-registrados se lleva a producción en un cambio aparte y documentado.

Uso:  python -m vigivector.v040 [generar] [evaluar]
"""
VERSION = "0.4.0-exp"
SEMILLA = 20250303
ANIOS_DESARROLLO = (2022, 2023, 2024)
ANIOS_VERIFICACION = (2025, 2026)   # 2025: prueba reutilizada de la 0.3; 2026: prospectivo parcial
ANIOS = ANIOS_DESARROLLO + ANIOS_VERIFICACION
H_PRINCIPAL = 2   # +14 días

# Estratos por población del Censo 2020 (pre-registrados)
CORTES_ESTRATO = (20_000, 100_000)


def estrato(poblacion: float) -> str:
    if poblacion >= CORTES_ESTRATO[1]:
        return "grande"
    if poblacion >= CORTES_ESTRATO[0]:
        return "intermedio"
    return "pequeno"
