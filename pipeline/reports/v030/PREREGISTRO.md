# VigiVector 0.3 — Pre-registro del protocolo experimental

Escrito el 2026-12-03, **antes** de correr los experimentos de desarrollo y la evaluación final.
Cualquier cambio posterior se anota al final con fecha y motivo.

## Datos y particiones

- Panel municipio × semana (128 municipios con casos propios, 2020-01 → 2026-11), datos procesados del repositorio
  (`pipeline/data/processed`, huella SHA-256 registrada en cada experimento).
- Variables con la información disponible el día de la decisión (cortes semanales de la DGE desde dic-2020,
  clima hasta la semana t, comparaciones históricas solo con años previos).
- Cada fila se asigna por los años de **inicio y fin de su ventana de etiqueta**; las ventanas que cruzan de un
  año a otro se descartan (embargo).
- Pliegues de desarrollo (selección): evaluación en Y ∈ {2022, 2023, 2024}; entrenamiento con ventanas que
  terminan ≤ Y-2; calibración y umbral con Y-1.
- Prueba final: Y = 2025 (entrenamiento ≤ 2023, calibración 2024) — **una sola corrida** con la configuración congelada.
- Prospectivo: 2026 hasta la última semana con ≥ 7 semanas de antigüedad, reportado aparte como preliminar.

## Criterio de selección en desarrollo

- **Métrica principal:** PR-AUC promedio en los 3 pliegues y 4 horizontes (adecuada para eventos raros, sin umbral).
- Un cambio se acepta si mejora la PR-AUC promedio en **≥ 0.005** y no empeora en más de 0.02 en ningún pliegue.
  Si dos opciones quedan a menos de 0.005, se elige la más simple.
- **Calibración:** se elige el método con menor Brier promedio en desarrollo (ninguna / isotónica / Platt).
- **Umbral operativo:** escenario A (máxima precisión con sensibilidad ≥ 0.70 en el año de calibración), porque
  coincide con el objetivo declarado. Se reportan también B (máximo MCC), C (umbral más alto con sensibilidad
  ≥ 0.60), D (costo mínimo con FN = 10 × FP) y la regla de 0.2 (sensibilidad 0.80 en calibración).
- **Definición de brote:** la verdad de referencia para comparar modelos es la definición A (vigente). Las
  definiciones B–D se evalúan (i) contra sus propias etiquetas y (ii) contra A. Se adopta otra definición como
  objetivo de entrenamiento solo si mejora la PR-AUC contra A en ≥ 0.01; la definición de evaluación no cambia.

## Criterio para declarar mejora en 2025 (horizonte principal: +14 días)

Comparación pareada (mismas filas) contra `baseline_v020` re-entrenado con las mismas particiones, con IC 95 %
por bootstrap de conglomerados (municipios, 1000 réplicas) y, como sensibilidad, por bloques de 4 semanas:

1. **Mejora demostrada:** Δprecisión > 0 y ΔMCC > 0 con IC 95 % que excluye 0, sensibilidad ≥ 0.65,
   Brier no peor, y la mejora de PR-AUC también se observó en ≥ 2 de 3 pliegues de desarrollo.
2. **Mejora parcial:** mejoran algunas métricas con IC que excluye 0, pero no se cumplen todas las condiciones.
3. **Sin mejora demostrada:** ningún IC de las diferencias principales excluye 0.
4. **Datos insuficientes:** no es posible una comparación válida.

## Cambios posteriores

- 2026-12-03, desarrollo: el GAM fallaba por divergencia numérica (PIRLS). Se estandarizaron y acotaron sus
  variables y se aumenta la regularización si diverge; se repitieron todas las fases de desarrollo con el GAM
  incluido (cambio solo en desarrollo, antes de tocar 2025).
- 2026-12-03, desarrollo: tras quitar el clima de 0.2 se probó un segundo paso de variables con el ensamble
  elegido (agregar clima_v3, vecinos_estado, epi_ventanas o entorno; quitar estructura). Ninguno cumplió la
  regla (los que subían el promedio caían más de 0.02 en 2024), así que la selección no cambió.
- **Configuración congelada** antes de la prueba 2025: `reports/v030/seleccion.json` (SHA-256 aed0d88d9852e5b9…).
