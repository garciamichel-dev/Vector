# VigiVector 0.3 — Experimentos predictivos

Código: `pipeline/vigivector/v030/` · Protocolo: `pipeline/reports/v030/PREREGISTRO.md` ·
Registros por experimento (configuración, variables, hiperparámetros, umbrales, métricas, commit, huella de datos,
semilla, tiempo): `pipeline/reports/v030/experimentos/*.json` (desde la 0.4, en la release `experimentos-v0.3-v0.4` del repositorio) · Tablas: `pipeline/reports/v030/resumen_*.csv`.

Reproducir (≈ 15 min en un portátil):

```bash
pip install -r pipeline/requirements-v030.txt
cd pipeline
PYTHONPATH=. python -m vigivector.v030 auditoria    # reproduce 0.2 y analiza falsas alarmas
PYTHONPATH=. python -m vigivector.v030 desarrollo   # fases en pliegues 2022–2024 → reports/v030/seleccion.json
PYTHONPATH=. python -m vigivector.v030 final        # evaluación única 2025 + prospectiva 2026
```

## 1. Diseño

**Validación temporal progresiva.** Para evaluar el año Y: entrenamiento con ventanas de etiqueta que terminan
≤ Y-2, calibración y elección del umbral en Y-1, evaluación en Y. Las ventanas que cruzan de año se descartan.
Pliegues de desarrollo: Y = 2022, 2023, 2024. Prueba final: 2025 (una sola corrida con todo congelado).
Prospectivo: 2026 (ventanas que terminan ≥ 7 semanas antes del último dato).

**Línea base comparable (`baseline_v020`)**: el modelo 0.2 (variables, XGBoost, regla IRV ≥ 50) re-entrenado con
estas mismas particiones. Por el embargo y el re-entrenamiento difiere un poco del 0.2 publicado (+14 d en 2025:
72 VP / 458 FP frente a 73 / 432), pero permite comparar con exactamente las mismas filas.

**Regla de selección (pre-registrada):** PR-AUC promedio en pliegues y horizontes; un cambio entra si mejora
≥ 0.005 sin que ningún pliegue caiga más de 0.02. Calibración por Brier. Umbral: escenario A.

## 2. Fases y resultados en desarrollo (2022–2024)

### 2.1 Definición de brote (`resumen_definiciones.csv`)

| Definición | Etiquetas evaluables | Positivos (prom.) | PR-AUC propia | PR-AUC contra A (2024) |
|---|---|---:|---:|---:|
| A vigente (P90 municipal, mín. 3) | 2022–2024 | ≈ 987 por pliegue y horizonte (prev. 5–37 %) | 0.341 | 0.249 (propia) |
| B umbral histórico móvil (media + 2 DE, 3 años) | solo 2024 | 62 (1.1 %) | 0.022 | 0.183 |
| C canal endémico (> Q3 de la misma semana, mín. 3 casos) | solo 2024 | 675 (11.5 %) | 0.363 | 0.194 |
| D anomalía sostenida (tipo Farrington, racha ≥ 2) | solo 2024 | 159 (2.7 %) | 0.090 | 0.227 |

- Con datos desde 2020, B, C y D necesitan ≥ 2 años previos: solo se pueden entrenar y evaluar en 2024.
- Entrenar con B, C o D **no mejora la detección de brotes A** (0.18–0.23 frente a 0.25). Se conserva A.
- C (canal endémico) es la más útil epidemiológicamente como señal complementaria: es estacional y no depende de
  la epidemia de 2023. B queda dominada por la varianza de 2023 (umbrales muy altos). D es estricta y rara.

### 2.2 Variables (`resumen_variables.csv`, `resumen_variables_paso2.csv`)

Selección escalonada desde las variables 0.2:

| Paso | PR-AUC desarrollo | Decisión |
|---|---:|---|
| Variables 0.2 | 0.341 | punto de partida |
| + desviación respecto a lo esperado para la época y semanas desde el último brote (`epi_historico`) | 0.348 | aceptado (+0.007) |
| + nowcast de la semana t (`epi_t0`) | 0.353 | aceptado (+0.006) |
| − clima de 0.2 | 0.406 | aceptado (+0.053; 2024 −0.010) |
| − estructura | 0.343 | rechazado |
| ventanas de casos 2–8 sem., pendiente, persistencia (`epi_ventanas`) | ≤ 0.336 | rechazado |
| vecinos ponderados y estado (`vecinos_estado`) | ≤ 0.318 | rechazado |
| clima nuevo: acumulados 7–30 d, rezagos 1–8 sem., anomalías, sequía→lluvia, persistencia favorable, interacción | ≤ 0.336 | rechazado |
| MODIS (NDVI, temperatura nocturna) y hospedajes (`entorno`) | ≤ 0.343 | rechazado |
| serotipos | ≤ 0.319 | rechazado |
| Segundo paso con el ensamble: + clima_v3 / + vecinos / + ventanas / + entorno / − estructura | 0.61–0.71 | rechazados (caídas > 0.02 en 2024) |

### 2.3 Nowcasting (`resumen_nowcasting.csv`)

| Casos usados en las variables | PR-AUC | Comentario |
|---|---:|---|
| Tiempo real 0.2 (cortes + curva topada en 1) | 0.406 | elegido (producción) |
| Tiempo real con curva sin tope (corrige el exceso de probables) | 0.401 | no mejora |
| Publicado sin corregir | 0.411 | +0.005, por debajo del criterio |
| Base definitiva (optimista, no disponible al decidir) | 0.405 | referencia |

El nowcasting de 0.2 ya separa casos observados (cortes), estimados (corrección por retraso) y predichos (modelo),
y con datos reales al decidir el modelo rinde igual que con la base definitiva. No hay ganancia adicional medible.

### 2.4 Algoritmos (`resumen_modelos.csv`)

| Modelo | PR-AUC | AUC | Brier |
|---|---:|---:|---:|
| XGBoost 0.2 | 0.406 | 0.832 | 0.134 |
| XGBoost ajustado (6 configuraciones; mejor: sin ponderar clases) | 0.453–0.466 | 0.81–0.85 | 0.121–0.134 |
| Random Forest | 0.458 | 0.868 | 0.106 |
| Dos etapas (P(caso) × P(brote \| caso)) | 0.407 | 0.808 | 0.134 |
| GAM logístico | 0.503 | 0.878 | 0.130 |
| Regresión logística L2 | 0.565 | 0.864 | 0.099 |
| Binomial negativa (máximo de casos de la ventana → P(≥ umbral)) | 0.571 | 0.913 | 0.080 |
| **Ensamble BN + logística + GAM** | **0.656** | 0.923 | 0.089 |

Los modelos lineales y de conteo extrapolan mejor fuera del rango visto en el entrenamiento (la epidemia de 2023 y
los cambios de umbral), mientras los árboles se saturan. SARIMAX no se ejecutó: el 91 % de las semanas municipales
no tiene casos y solo 5 municipios tienen una mediana ≥ 3 casos/semana; un modelo gaussiano por serie no es
adecuado y la binomial negativa cubre el modelado de conteos.

### 2.5 Calibración y umbrales (`resumen_calibracion.csv`, `resumen_umbrales.csv`)

| Calibración (ensamble) | Brier | ECE |
|---|---:|---:|
| Ninguna | 0.095 | 0.124 |
| Isotónica (2024 → 2025) | 0.089 | 0.107 |
| **Platt** | **0.088** | 0.107 |

| Umbral (+14 días, desarrollo) | Sensibilidad | Precisión | MCC | Alertas/100 | Falsas por acierto |
|---|---:|---:|---:|---:|---:|
| **A: máx. precisión con sens. ≥ 0.70** | 0.79 | 0.54 | 0.58 | 20.0 | 1.12 |
| B: máx. MCC | 0.60 | 0.69 | 0.58 | 14.4 | 0.49 |
| C: umbral más alto con sens. ≥ 0.60 | 0.71 | 0.60 | 0.57 | 16.9 | 0.86 |
| D: costo mínimo (FN = 10 × FP) | 0.68 | 0.59 | 0.46 | 27.0 | 1.66 |
| Regla 0.2 (sens. 0.80 en calibración) | 0.85 | 0.49 | 0.56 | 22.5 | 1.34 |

**Configuración congelada (`seleccion.json`):** definición A; variables 0.2 sin clima + `epi_historico` + `epi_t0`;
casos en tiempo real 0.2; ensamble BN + logística + GAM con calibración Platt por miembro; umbral escenario A.

En desarrollo la mejora frente a 0.2 era grande y consistente en los tres pliegues (PR-AUC 0.07→0.55, 0.67→0.86,
0.23→0.66 a +14 días).

## 3. Evaluación final 2025 (una sola corrida) — tabla comparativa

`pipeline/reports/v030/tabla_comparativa_2025.csv` y `final_2025.json`. Mismas 6 016 filas (5 888 en 28 días);
101 semanas con brote (121 en 28 días).

### +14 días

| Configuración | Sens. | Prec. | Espec. | MCC | AUC | PR-AUC | Brier | BSS | ECE | VP | FP | FN | VN | Alertas/100 | Falsas/acierto |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Original 0.2 | 0.713 | 0.136 | 0.923 | 0.288 | 0.914 | 0.248 | 0.0144 | 0.306 | 0.0103 | 72 | 458 | 29 | 5 457 | 8.8 | 6.4 |
| Mejor definición (A) + umbral A | 0.723 | 0.136 | 0.922 | 0.290 | 0.914 | 0.248 | 0.0144 | 0.306 | 0.0103 | 73 | 464 | 28 | 5 451 | 8.9 | 6.4 |
| Mejores variables (XGBoost) | 0.416 | 0.210 | 0.973 | 0.279 | 0.858 | 0.232 | 0.0143 | 0.311 | 0.0061 | 42 | 158 | 59 | 5 757 | 3.3 | 3.8 |
| Nowcasting elegido (= anterior) | 0.416 | 0.210 | 0.973 | 0.279 | 0.858 | 0.232 | 0.0143 | 0.311 | 0.0061 | 42 | 158 | 59 | 5 757 | 3.3 | 3.8 |
| Mejor algoritmo individual (BN) | 0.396 | 0.240 | 0.979 | 0.293 | 0.907 | 0.252 | 0.0145 | 0.301 | 0.0064 | 40 | 127 | 61 | 5 788 | 2.8 | 3.2 |
| Mejor ensamble | 0.356 | 0.295 | 0.986 | 0.312 | 0.919 | 0.262 | 0.0141 | 0.316 | 0.0045 | 36 | 86 | 65 | 5 829 | 2.0 | 2.4 |
| **0.3 final** (ensamble + Platt + umbral A) | 0.356 | 0.295 | 0.986 | 0.312 | 0.919 | 0.262 | 0.0141 | 0.316 | 0.0045 | 36 | 86 | 65 | 5 829 | 2.0 | 2.4 |

### Todos los horizontes: 0.2 frente a 0.3 final

| Horizonte | Modelo | Sens. | Prec. | MCC | AUC | PR-AUC | Brier | FP | Alertas/100 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| +7 días | 0.2 | 0.733 | 0.170 | 0.333 | 0.928 | 0.315 | 0.0136 | 362 | 7.2 |
| | 0.3 | 0.396 | 0.364 | 0.368 | 0.936 | 0.350 | 0.0132 | 70 | 1.8 |
| +14 días | 0.2 | 0.713 | 0.136 | 0.288 | 0.914 | 0.248 | 0.0144 | 458 | 8.8 |
| | 0.3 | 0.356 | 0.295 | 0.312 | 0.919 | 0.262 | 0.0141 | 86 | 2.0 |
| +21 días | 0.2 | 0.723 | 0.125 | 0.277 | 0.900 | 0.231 | 0.0149 | 509 | 9.7 |
| | 0.3 | 0.376 | 0.211 | 0.266 | 0.902 | 0.220 | 0.0146 | 142 | 3.0 |
| 28 días | 0.2 | 0.719 | 0.160 | 0.313 | 0.911 | 0.262 | 0.0173 | 457 | 9.2 |
| | 0.3 | 0.413 | 0.296 | 0.334 | 0.912 | 0.281 | 0.0171 | 119 | 2.9 |

Anticipación (inicios de brote con alerta 14–21 días antes): 0.2 = 17 de 22 (77 %); 0.3 = 8 de 22 (36 %).

### Diferencias pareadas 0.3 − 0.2 (+14 días), IC 95 %

| Diferencia | Estimación | IC municipios | IC bloques de 4 semanas |
|---|---:|---|---|
| Precisión | +0.159 | +0.039 a +0.250 | +0.038 a +0.299 |
| Sensibilidad | −0.356 | −0.553 a −0.186 | −0.485 a −0.162 |
| MCC | +0.024 | −0.115 a +0.150 | −0.113 a +0.153 |
| PR-AUC | +0.013 | −0.055 a +0.082 | −0.072 a +0.106 |
| AUC | +0.005 | −0.029 a +0.042 | −0.022 a +0.046 |
| Brier | −0.0002 | −0.0013 a +0.0009 | −0.0013 a +0.0008 |
| Falsas alarmas por 100 municipio-semana | −6.2 | −8.5 a −4.2 | −9.8 a −2.7 |

Curvas: `pipeline/reports/v030/figuras/pr_2025.png` (precisión-sensibilidad) y `figuras/confiabilidad_2025.png`.

### Mismos puntos de operación (análisis descriptivo posterior, `posthoc_puntos_operacion.json`)

Separa el efecto del modelo (cómo ordena) del efecto del umbral (dónde corta). +14 días, 2025:

| Punto de operación | Precisión 0.2 | Precisión 0.3 |
|---|---:|---:|
| Sensibilidad 50 % | 0.183 | 0.235 |
| Sensibilidad 60 % | 0.168 | 0.156 |
| Sensibilidad 70 % | 0.168 | 0.104 |
| 2 alertas por 100 (sens. 0.2 / 0.3: 0.31 / 0.35) | 0.258 | 0.292 |
| 9 alertas por 100 (sens. 0.2 / 0.3: 0.74 / 0.65) | 0.139 | 0.122 |

En 2025, 0.3 ordena mejor los casos más claros pero **peor cuando se busca 70 % de sensibilidad**.

## 4. Prospectivo 2026 (preliminar, 46 semanas con brote a +14 días)

Entrenamiento ≤ 2024, calibración 2025 (año con proporción de brotes parecida a 2026).

| +14 días | Sens. | Prec. | MCC | AUC | PR-AUC | Brier | ECE | FP | Alertas/100 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2 | 0.717 | 0.059 | 0.183 | 0.928 | 0.096 | 0.0095 | 0.0073 | 529 | 11.9 |
| 0.3 | 0.630 | 0.116 | 0.255 | 0.958 | 0.242 | 0.0083 | 0.0052 | 222 | 5.3 |

A igual sensibilidad (70 %), 0.3 tiene precisión 0.125 frente a 0.089 de 0.2; con el mismo número de alertas
(5 por 100) detecta 65 % frente a 50 %. Cifras preliminares: las últimas semanas aún pueden cambiar.

## 5. Por qué no se trasladó la mejora de desarrollo a 2025

1. **Cambio de régimen de la etiqueta (hallazgo H3):** la proporción de brotes en los años de calibración de
   desarrollo fue 5–37 %; en 2025 es 1.7 %. Un umbral de probabilidad elegido en 2024 (5.6 % de brotes) para
   tener 70 % de sensibilidad dio 36 % en 2025. En 2026, calibrado con 2025 (régimen parecido), el traslado funcionó.
2. **Los pliegues de desarrollo premian extrapolar fuera del rango de entrenamiento** (2023 epidemia, umbrales
   cambiantes); en 2025 el modelo 0.2 se entrena con todos esos años y el problema es otro: discriminar brotes
   pequeños en municipios con umbrales muy distintos.
3. Con 101 semanas de brote en 2025, las diferencias de PR-AUC menores a ~0.07 no se distinguen del azar.

## 6. Lo que no funcionó

Definiciones B–D como objetivo; ventanas largas, pendiente y persistencia de casos; vecinos ponderados; clima
nuevo (anomalías, rezagos, sequía→lluvia, interacciones); MODIS; serotipos; curva de retraso sin tope; modelo de
dos etapas; Random Forest frente al ensamble; umbral D (costo).

## 7. Pruebas

`pipeline/tests/test_v030.py` (12 pruebas): etiquetas A–D, ventanas, particiones sin traslape y con embargo,
**variables nuevas sin información futura** (se alteran los datos posteriores a una fecha y se verifica que las
variables anteriores no cambian), calibradores, escenarios de umbral, métricas, bootstrap reproducible, modelos
reproducibles y binomial negativa. Más `test_progreso.py`, `test_operacion.py` y las pruebas existentes: 24 pasan.
