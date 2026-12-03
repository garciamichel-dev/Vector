"""VigiVector 0.3 — marco experimental de mejora predictiva (no se usa en producción).

El modelo de producción sigue siendo el de la versión 0.2 (vigivector/modelo.py + pipeline/modelo_config.json).
Este paquete reconstruye las variables y etiquetas con validación temporal estricta, compara definiciones de
brote, variables, nowcasting, algoritmos, calibración y umbrales, y deja todo registrado en
pipeline/reports/v030/. Uso:

    PYTHONPATH=pipeline python -m vigivector.v030 auditoria      # reproduce 0.2 y analiza falsas alarmas
    PYTHONPATH=pipeline python -m vigivector.v030 desarrollo     # experimentos en los pliegues 2022–2024
    PYTHONPATH=pipeline python -m vigivector.v030 final          # evaluación única en 2025 (+2026 prospectivo)
"""
VERSION = "0.3.0-exp"
SEMILLA = 20250303
