# VigiVector 0.3 — Auditoría del modelo 0.2

Rama `feat/v0.3-predictive-improvement` (desde `main` @ `ecd69f6`). Código: `pipeline/vigivector/v030/auditoria.py`.
Resultados crudos: `pipeline/reports/v030/auditoria.json`, `falsos_positivos_2025_h14.csv`, `retraso_notificacion.csv`.

> 2025 se usó en esta auditoría **solo para describir** el modelo vigente. Ningún parámetro de 0.3 se ajustó con
> sus etiquetas (ver `pipeline/reports/v030/PREREGISTRO.md`).

## 1. Arquitectura verificada

| Paso | Dónde | Qué hace |
|---|---|---|
| Panel municipio × semana | `panel.construir` | 128 municipios con casos propios (+2 combinados con su origen), semanas desde 2020-01-05. |
| Casos "en tiempo real" | `tiempo_real.tabla` | Para cada semana t usa el último corte de la DGE publicado al decidir (t + 7 días) y corrige por retraso con una curva estimada con años previos. Desde dic-2020 (303 cortes). En 2020 usa la base definitiva con rezago ≥ 2. |
| Variables | `panel.construir`, `panel.etiquetar` | 31 variables: casos (incidencia rezagada, vecinos, razón contra el umbral), clima (POWER + IMERG), estructura (Censo 2020), nowcast t-1. |
| Objetivo | `panel.etiquetar` | Brote semanal = casos ≥ max(3, P90 municipal de los años ≤ 2024). Etiqueta por horizonte con ventanas: +7 d = semanas t..t+2; +14 d = t+1..t+3; +21 d = t+2..t+4; "28 días" (próximo mes) = t+1..t+4. |
| Partición | `modelo.entrenar` | Entrenamiento: año objetivo < 2024; calibración: 2024; prueba: 2025; 2026 en vivo. El año se asigna con `semana + h`. |
| Calibración | `modelo._ajustar` | Isotónica en 2024 (solo para Brier/confiabilidad). |
| Alerta | `ModeloHorizonte.irv` | IRV = interpolación de la probabilidad cruda en anclas que detectan 95/80/50 % de los brotes de 2024; alerta = IRV ≥ 50 (80 % de sensibilidad en 2024). Sin casos en las 4 semanas conocidas, máximo amarillo. |
| Métricas | `modelo.evaluar` | Sensibilidad, precisión, especificidad, AUC, MCC, Brier y BSS, IC por bootstrap de municipios. |

## 2. Reproducción de las métricas publicadas

Reentrené el modelo exactamente como el pipeline (mismos datos del repositorio, misma semilla). **Las métricas
de 2025 y 2026 coinciden cifra por cifra** con `pipeline/reports/metricas.json` en los 4 horizontes.

Horizonte +14 días, 2025 (6 016 municipio-semanas, 101 con brote):

| Métrica | Publicado | Reproducido | IC 95 % (bootstrap por municipios) |
|---|---:|---:|---|
| Sensibilidad | 72.3 % | 72.3 % | 55.6 – 83.9 % |
| Precisión | 14.5 % | 14.5 % | 7.4 – 21.8 % |
| Especificidad | 92.7 % | 92.7 % | 90.3 – 94.8 % |
| AUC-ROC | 0.916 | 0.916 | 0.855 – 0.955 |
| MCC | 0.301 | 0.301 | 0.194 – 0.393 |
| VP / FP / FN / VN | 73 / 432 / 28 / 5 483 | igual | — |

Los demás horizontes de 2025 también coinciden (+7 d: sens 73.3 %, prec 17.8 %, AUC 0.930; +21 d: 74.3 %,
12.7 %, 0.901; próximo mes: 68.3 %, 19.1 %, 0.919). 2026 (preliminar, semanas con ≥ 7 de antigüedad):
+14 d sens 60.7 %, prec 8.7 %, AUC 0.934, MCC 0.210.

**Las cifras son correctas.** Dos precisiones que no estaban documentadas:

- "+7 días" incluye la semana de la decisión (ventana t..t+2) y "28 días" es la ventana de las 4 semanas siguientes.
  Las ventanas de ±7 días hacen que una alerta cuente como acierto si el brote ocurre una semana antes o después.
- Con 101 brotes, el IC de la precisión es amplio (7–22 %): diferencias de pocos puntos no son concluyentes.

## 3. Hallazgos sobre la construcción del modelo

| # | Hallazgo | Riesgo | Tratamiento en 0.3 |
|---|---|---|---|
| H1 | El año de cada fila se asigna con `semana + h`, pero la ventana de etiqueta puede cruzar al año siguiente: unas pocas filas de calibración 2024 tienen etiquetas de enero 2025 y algunas de entrenamiento etiquetas de 2024. | Contaminación menor entre conjuntos (no afecta la conclusión). | Partición por inicio y fin de la ventana con embargo de las que cruzan de año. |
| H2 | El umbral de brote se calcula con los años ≤ 2024 y se usa también para las variables `razon_umbral_*` y `log_umbral` de filas de 2020–2023. | Fuga leve del año de calibración hacia el entrenamiento (no hacia la prueba). | En 0.3 cada pliegue Y usa umbrales calculados con años ≤ Y-1. |
| H3 | **El umbral P90 cambia con la historia disponible**: con 2020–2021 (pocos casos) muchos municipios quedan en el mínimo de 3; tras la epidemia de 2023 los umbrales de las ciudades suben mucho (Benito Juárez: 240 casos/semana). La proporción de semanas "con brote" en desarrollo va de 5 % (2022) a 37 % (2023) y es 1.7 % en 2025. | Las métricas de distintos años no son comparables; un umbral de alerta elegido en un año no se traslada al siguiente. | Documentado; es la causa principal de que las ganancias de desarrollo no se trasladen a 2025 (ver experimentos). |
| H4 | La serie de serotipos compara con la base **final** del año previo (semanas t-61..t-9). | Fuga mínima (revisiones posteriores de semanas viejas). | No forma parte del modelo de producción; se conserva igual. |
| H5 | Las variables `inc_l2`/`razon_umbral_l2`, `inc_4s`/`casos_4s_log`/`razon_umbral_4s` y `nc_inc_l1`/`nc_razon_l1` son casi idénticas (Spearman ≥ 0.99). | Redundancia (no es fuga). | Se conservan por compatibilidad; los modelos lineales usan regularización. |
| H6 | La curva de retraso **topa la fracción registrada en 1**. | No corrige el exceso de casos probables publicados a las 2 semanas (ver §5). | Probado en 0.3 (`tiempo_real_v3`); no mejoró. |

No encontré uso de información posterior a la decisión en las variables de la prueba: las variables de casos
de 2021–2026 vienen de cortes de la DGE fechados antes del día de decisión, el clima es hasta la semana t y el
umbral de las etiquetas de 2025 no usa 2025. Hay una prueba automática que lo verifica para las variables
nuevas (`tests/test_v030.py::test_variables_v3_no_usan_el_futuro`).

## 4. Variables: qué aporta cada grupo

Ganancia del XGBoost 0.2 (+14 días): razón contra el umbral (4 semanas) 27 %, incidencia de vecinos 29 %
(`vec_inc_4s` 15.8 + `vec_inc_l2` 13.6), incidencia 4 semanas 11 %, nowcast t-1 5 %; **todo el clima suma
≈ 9 %** y la estructura del Censo ≈ 6 %.

En la ablación de desarrollo (pliegues 2022–2024, XGBoost 0.2) **quitar el grupo de clima subió la PR-AUC de
0.341 a 0.406** (2022: 0.09 → 0.21; 2023: 0.68 → 0.77; 2024: 0.25 → 0.24). Con 3–4 años de entrenamiento, el
árbol aprende asociaciones clima-año que no se repiten (la epidemia de 2023 coincidió con un año particular).
**Esto no significa que el clima no influya en el dengue**; significa que con esta historia el modelo no logra
extraer de él una señal que generalice mejor que la que ya contienen los casos recientes. En 2025 el XGBoost
sin clima empeoró la AUC (0.914 → 0.858): la conclusión sobre el clima **no es robusta**.

## 5. Retraso de notificación

Comparando lo publicado d semanas después del inicio de la semana con la base definitiva (2020–2026):

| d (semanas) | 0 | 1 | 2 | 3 | 4–8 |
|---|---:|---:|---:|---:|---:|
| Publicado / definitivo | 0.30 | 0.71 | 1.08 | 1.02 | 1.01 |

- **El supuesto de "2 semanas de rezago" está justificado:** a las 2 semanas ya está el 100 % (incluso 8–14 %
  de más, por casos probables que después se descartan).
- La semana t-1 tiene ~70 % y la semana t ~30 %: la corrección por retraso de 0.2 permite usarlas.
- Error del nowcast al decidir (2024–2026, municipio-semana): t-1 error absoluto medio 0.78 casos, sesgo +0.38,
  correlación 0.95; t-2 error 0.28, sesgo +0.23, correlación 0.99. La semana t (k = 0) casi no tiene información.
- La variación entre estados y años es grande en d = 1 (0.62 a 1.15), lo que limita cualquier corrección fija.

## 6. Variables entomológicas, reportes y AGEB

- **Ovitrampas, índices larvarios, Breteau, viviendas positivas, levantamientos de brigadas:** el módulo de carga
  existe (Tablero → Brigadas) pero **no hay registros** en el repositorio y la etapa `app` del pipeline se omite
  porque falta el secreto `FIREBASE_SERVICE_ACCOUNT`. Ningún dato entomológico entra al modelo. La "señal de
  campo" de 0.2 es una regla de experto que suma puntos al IRV, no una variable entrenada.
- **Reportes ciudadanos:** mismo caso; hoy no llegan al pipeline.
- **Riesgo por AGEB:** `exportar.py` calcula IRV_AGEB = IRV municipal + 15 × z(vulnerabilidad del Censo)
  (±30 puntos). Es una **desagregación de vulnerabilidad estructural**, no una predicción epidemiológica: no hay
  casos por AGEB para validarla (`validacion_colonias.py` está listo pero sin datos). Ver propuesta en
  `V030_MODEL_CARD.md` §8.

## 7. Falsas alarmas

Resumen (detalle en `V030_ANALISIS_FALSOS_POSITIVOS.md`): de 432 falsas alarmas a +14 días en 2025, el 46.5 %
ocurrió con menos de 2 casos en la ventana ("sin actividad"), 19 % fueron brotes reales desfasados ±1–3 semanas,
19 % aumentos estacionales que no llegaron al umbral, 7 % por sobreestimación del nowcast y 5 % casi brotes.
12 municipios concentran la mitad; 63 % de las falsas alarmas ocurrieron en julio–septiembre.
