# Experimentos de configuración del modelo

Generado: 2026-12-02T23:33:45

## Regla de selección (pre-registrada)

(fijada antes de ver resultados de 2025):
  1. Cada variante se evalúa con origen móvil en 2022, 2023 y 2024: para el año Y se entrena con
     los años anteriores a Y-1, se calibra con Y-1 y se califica Y.
  2. Las variables de casos de prueba son SIEMPRE las que existían en su momento (cortes de la DGE con
     corrección por retraso). Así la variante "base final" se califica con datos realistas, no con la
     base definitiva que se conoce meses después.
  3. Puntuación = promedio de (AUC + MCC con alerta IRV >= 50) / 2 en los 4 horizontes y los 3 años.
  4. Gana la mayor puntuación; si otra variante más simple está a menos de 0.005, se elige la simple.
  5. 2025 (prueba) y 2026 (en vivo) se reportan para todas las variantes solo después de elegir.

**Variante elegida: B_tiempo_real**

| Variante | Puntaje 2022–2024 | 2025 AUC | 2025 detecta | 2025 acierta | 2025 MCC | 2025 Brier skill |
|---|---|---|---|---|---|---|
| A_base | 0.6028 | 0.901 | 63.3 % | 16.4 % | 0.297 | 0.282 |
| B_tiempo_real | 0.6165 | 0.919 | 68.3 % | 19.1 % | 0.338 | 0.323 |
| C_serotipo | 0.6076 | 0.932 | 59.2 % | 21.5 % | 0.335 | 0.323 |
| D_entorno | 0.6058 | 0.929 | 61.7 % | 20.1 % | 0.33 | 0.33 |
| E_entidad | 0.6057 | 0.926 | 62.5 % | 19.7 % | 0.329 | 0.323 |
| F_anclas_estado | 0.5855 | 0.893 | 59.2 % | 16.5 % | 0.288 | 0.33 |

Las métricas de 2025 son del horizonte «hoy (próximo mes)» con datos de casos tal como existían cada semana. El detalle por horizonte, los intervalos de confianza (bootstrap por municipio) y la comparación con el canal endémico están en experimentos.json.
