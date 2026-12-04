# Borrador de manuscrito — VigiVector

> **Estado:** borrador técnico generado a partir de los resultados reproducibles del repositorio (rama
> `feat/v0.4-plan-mejoras`, diciembre de 2026). La autoría, la revisión científica, la redacción final, la
> elección de revista y las referencias corresponden a los autores. Los lugares marcados **[REF]** necesitan
> una cita que los autores deben elegir y verificar; no se agregó ninguna referencia bibliográfica para no
> introducir citas sin revisar. Cada cifra remite al archivo que la produce.

**Título propuesto:** Alerta temprana de brotes de dengue por municipio con datos abiertos: evaluación temporal
honesta, efecto del retraso de notificación y utilidad para la decisión en la Península de Yucatán, México.

## Resumen estructurado

**Antecedentes.** Los sistemas de alerta temprana de dengue suelen evaluarse con la base de casos definitiva y
con métricas, como el AUC, que se ven altas cuando los brotes son raros. Ninguna de las dos cosas refleja lo
que un servicio de salud ve al decidir.

**Métodos.** Panel municipio × semana de 130 municipios de Campeche, Quintana Roo y Yucatán (2020–2026; 128 con
registro propio de casos), con casos de la Dirección General de Epidemiología (DGE), clima y lluvia satelital y
el Censo 2020. Un brote es una semana con casos ≥ max(3, percentil 90 histórico del municipio). Modelo XGBoost
por horizonte (hoy a +21 días), validación temporal con embargo (entrenamiento ≤ Y−2, calibración Y−1,
evaluación Y; pliegues 2022–2024), 2025 como prueba y 2026 como evaluación fuera de muestra. Protocolo
pre-registrado para reglas de alerta, calibración, bandas de casos, curvas de decisión y nowcasting. Métricas
principales: PR-AUC y coeficiente de Matthews (MCC), con IC 95 % por bootstrap de municipios.

**Resultados.** (1) Construir las variables con la base definitiva no mejoró al modelo frente a los datos
tal como se publicaban (ΔMCC en desarrollo −0.023, IC 95 % −0.035 a −0.013; en 2025–2026 −0.010, −0.021 a
+0.002). (2) Corregir el retraso de notificación tampoco mejoró (corrección de producción: ΔMCC −0.018, −0.027 a
−0.010 en desarrollo; −0.008, −0.022 a +0.004 en 2025–2026). (3) En 2025 (prevalencia de brote 1.7 %) el
sistema alcanzó PR-AUC 0.287 y MCC 0.313 a +14 días; en 2026 (prevalencia 1.1 %), PR-AUC 0.119 y MCC 0.218,
por encima del canal endémico oficial (MCC 0.163 y 0.130). Exigir dos semanas seguidas para el nivel naranja
mejoró el MCC (+0.016, IC 0.005 a 0.027) y se adoptó. En el análisis de curvas de decisión, en el rango de umbrales
plausible (5–20 %) el modelo superó al canal endémico y a intervenir en todos en 2025 y 2026; en 2026 su beneficio
neto fue positivo hasta pt = 0.14 (el del modelo 0.3, en todo el rango). En los pliegues de desarrollo, dominados
por la epidemia de 2023, sus probabilidades estaban sobreestimadas y su beneficio neto fue negativo desde pt = 0.17.

**Conclusiones.** Con un rezago de dos semanas, los datos tal como se publican bastan; la corrección del
retraso no aportó. El desempeño útil depende de la prevalencia del año y de la calibración, y debe informarse
con PR-AUC, MCC y beneficio neto, no solo con AUC.

## 1. Introducción

- Carga del dengue en México y en la Península de Yucatán; epidemia de 2023 **[REF]**.
- Sistemas de alerta temprana de arbovirus basados en clima y casos; revisión de su evaluación **[REF]**.
- Problemas frecuentes: evaluación con la base definitiva (no disponible al decidir), retraso de notificación
  **[REF nowcasting]**, métricas insensibles a la rareza del evento (AUC) **[REF PR-AUC / MCC]**, y falta de
  medidas de utilidad para la decisión **[REF análisis de curvas de decisión, Vickers y Elkin]**.
- Objetivo: evaluar un sistema operativo de datos abiertos con un protocolo pre-registrado que responda tres
  preguntas: ¿cuánto cambia la evaluación al usar la base definitiva?, ¿ayuda corregir el retraso?, ¿cuánto sirve
  en 2025–2026 frente a la regla oficial (canal endémico)?

## 2. Métodos

### 2.1 Datos y unidad de análisis
- Casos probables y confirmados (sin descartados) de los datos abiertos de dengue de la DGE, por municipio de
  residencia y semana de inicio de síntomas (domingo a sábado), 2020–2026; cortes semanales publicados para
  reconstruir lo que se sabía en cada fecha (`pipeline/vigivector/fuentes/dge.py`, `dge_cortes.py`).
- Clima (NASA POWER), lluvia (NASA GPM IMERG), Censo 2020 (INEGI). Detalle en `docs/MODEL_CARD.md` §4.
- Unidad: municipio × semana. Tabla 1: `pipeline/reports/v040/articulo/tabla1_datos.csv`.

**Tabla 1.** Filas evaluadas y brotes a +14 días (128 municipios).

| Año | Filas | Brotes | Prevalencia |
|---|---:|---:|---:|
| 2022 | 6,144 | 309 | 5.0 % |
| 2023 | 6,144 | 2,234 | 36.4 % |
| 2024 | 5,888 | 371 | 6.3 % |
| 2025 | 6,016 | 101 | 1.7 % |
| 2026 (hasta ~oct.) | 4,864 | 50 | 1.0 % |

### 2.2 Resultado
Semana de brote: casos ≥ max(3, P90 de los casos semanales del municipio en los años previos). Objetivo por
horizonte: brote en el próximo mes (hoy) o en la semana t+h con tolerancia ±7 días (h = 1, 2, 3).

### 2.3 Predictores y modelo
Variables de casos con rezago ≥ 2 semanas, incidencia de vecinos, clima acumulado y estructura censal
(`panel.GRUPOS_BASE`); XGBoost por horizonte con hiperparámetros fijos (`modelo.PARAMS_CLF`); calibración
isotónica en el año de calibración; Índice de Riesgo Vectorial (IRV, 0–100) anclado a la sensibilidad en
calibración (IRV 50 = 80 %, IRV 70 = 50 %). Regla de alerta: IRV ≥ 50 (naranja) con confirmación de dos
semanas desde la versión 0.4; sin casos en las 4 semanas conocidas no hay alerta.

### 2.4 Validación
Validación temporal con embargo (`v030/evaluacion.particion`): entrenamiento con ventanas que terminan ≤ Y−2,
calibración y umbrales en Y−1, evaluación en Y; se descartan filas cuya ventana cruza el año. Pliegues de
desarrollo 2022–2024; 2025 prueba (ya usada una vez en la versión 0.3; se reporta como prueba reutilizada);
2026 evaluación fuera de muestra con ventanas que terminan al menos 7 semanas antes del último dato. El registro
prospectivo (pronósticos archivados con fecha antes de conocer el resultado) empezó el 2 de diciembre de 2026 y
aún no tiene resultados.

### 2.5 Protocolo pre-registrado
`pipeline/reports/v040/PREREGISTRO.md` (commit 9092408, antes de correr los experimentos), con un addendum para
el análisis de nowcasting y una desviación declarada (cómo resumir la PR-AUC entre años).

### 2.6 Métricas
PR-AUC (precisión promedio, sobre la puntuación del modelo), MCC, sensibilidad, precisión, alertas por 100
municipio-semanas; Brier, habilidad de Brier y ECE para la calibración. IC 95 % por bootstrap de municipios
(1000 réplicas; pareado para diferencias). Comparadores: canal endémico por cuartiles (regla oficial),
persistencia, intervenir en todos y en ninguno.

### 2.7 Análisis de curvas de decisión
Beneficio neto(pt) = VP/n − FP/n · pt/(1−pt), pt de 0.01 a 0.40; rango plausible pre-registrado 0.05–0.20 (un
brote atendido a tiempo vale entre 4 y 19 visitas innecesarias), pendiente de validar con los servicios de salud.

## 3. Resultados

### 3.1 Hallazgo 1 — Base definitiva frente a lo publicado en su momento
Tabla 2 (`articulo/tabla2_nowcasting.csv`), figura 2 (`articulo/figuras/fig2_nowcasting.png`). Construir las
variables de casos con la base definitiva —algo imposible en operación— no mejoró el desempeño frente a los
datos tal como se publicaban: ΔPR-AUC media −0.017 (IC 95 % −0.030 a −0.003) y ΔMCC −0.023 (−0.035 a −0.013) en
desarrollo; −0.004 (−0.031 a +0.019) y −0.010 (−0.021 a +0.002) en 2025–2026. Con el rezago de dos semanas, la
información que falta en el corte casi no afecta al ordenamiento del riesgo. En la evaluación de la versión 0.2,
calificar 2025 con la base definitiva cambió la sensibilidad a +14 días de 71.3 % a 69.3 %
(`pipeline/reports/experimentos.json`, variante A).

### 3.2 Hallazgo 2 — Efecto de corregir el retraso de notificación
La corrección de producción (multiplicar los casos recientes por la inversa de la fracción registrada) no
mejoró frente a no corregir: ΔPR-AUC −0.008 (−0.015 a −0.002) y ΔMCC −0.018 (−0.027 a −0.010) en desarrollo;
+0.002 (−0.008 a +0.015) y −0.008 (−0.022 a +0.004) en 2025–2026. La curva sin tope de la 0.3 dio resultados
equivalentes (ΔMCC −0.002 y −0.004, IC que incluyen 0). Interpretación: las variables usan semanas t−2 en
adelante, ya casi completas; corregir agrega ruido en semanas con pocos casos.

**Tabla 2.** PR-AUC y MCC a +14 días según cómo se construyen las variables de casos (M0.2, regla 0.2).

| Variables de casos | PR-AUC 2025 | PR-AUC 2026 | MCC 2025 | MCC 2026 | ΔMCC desarrollo (IC 95 %) | ΔMCC 2025–26 (IC 95 %) |
|---|---:|---:|---:|---:|---|---|
| Publicado sin corregir (referencia) | 0.275 | 0.130 | 0.295 | 0.194 | — | — |
| Corrección de retraso (producción) | 0.282 | 0.127 | 0.288 | 0.192 | −0.018 (−0.027 a −0.010) | −0.008 (−0.022 a +0.004) |
| Corrección sin tope (0.3) | 0.298 | 0.103 | 0.292 | 0.190 | −0.002 (−0.010 a +0.006) | −0.004 (−0.012 a +0.006) |
| Base definitiva (irreal) | 0.240 | 0.156 | 0.264 | 0.207 | −0.023 (−0.035 a −0.013) | −0.010 (−0.021 a +0.002) |

### 3.3 Hallazgo 3 — Desempeño en 2025 y 2026
Modelo de producción (entrenado 2020–2023, calibrado en 2024; `pipeline/reports/metricas.json`), +14 días:

- **2025** (prevalencia 1.68 %): PR-AUC 0.287 (IC 95 % 0.073–0.524), MCC 0.313 (0.194–0.409), sensibilidad
  67.3 %, precisión 16.5 %, AUC 0.916; canal endémico: MCC 0.163, sensibilidad 39.6 %, precisión 9.2 %.
  Anticipación: 16 de 22 inicios de brote alertados 14–21 días antes (72.7 %).
- **2026** (prevalencia 1.13 %, preliminar): PR-AUC 0.119 (0.037–0.216), MCC 0.218 (0.093–0.316), sensibilidad
  54.1 %, precisión 10.3 %; canal endémico: MCC 0.130. Anticipación: 9 de 15 inicios (60 %).

Tabla 3 (`articulo/tabla3_desempeno.csv`), con el esquema de la sección 2.4:

| Estrategia | 2025 sens. / prec. / MCC | 2026 sens. / prec. / MCC |
|---|---|---|
| Regla 0.2 (IRV ≥ 50) | 71.3 % / 13.6 % / 0.288 | 74.0 % / 6.2 % / 0.192 |
| Naranja confirmado (producción 0.4) | 68.3 % / 15.7 % / 0.307 | 70.0 % / 7.2 % / 0.203 |
| Presupuesto 5 alertas por 100 | 50.5 % / 15.5 % / 0.259 | 62.0 % / 11.7 % / 0.253 |
| Modelo 0.3 (umbral pre-registrado) | 35.6 % / 29.5 % / 0.312 | 66.0 % / 12.3 % / 0.270 |
| Canal endémico (cuartil 3) | 39.6 % / 9.2 % / 0.163 | 32.0 % / 7.6 % / 0.139 |

### 3.4 Reglas de alerta
De 22 combinaciones de modelo y regla (presupuesto semanal 3/5/8 %, precisión mínima 30 %, confirmación, umbral
por estrato), solo el naranja confirmado cumplió los cuatro criterios pre-registrados (ΔMCC +0.016, IC 95 %
0.005 a 0.027, en 2025–2026), a costa de 3–4 puntos de sensibilidad (`v040/reglas.json`; figura 3,
`v040/figuras/reglas_14d.png`). El presupuesto fijo de alertas fue el más estable entre años (5.5 alertas por
100 en ambos) pero detectó menos brotes en 2025.

### 3.5 Utilidad para la decisión
Figura 1 (`v040/figuras/dca_14d.png`; `v040/dca.json`). Con pt = 0.05: en 2025 el beneficio neto fue 0.0076
(M0.2), 0.0069 (M0.3), 0.0080 (regla 0.2), 0.0032 (canal) y −0.035 (intervenir en todos); en 2026, 0.0028,
0.0043, 0.0015, 0.0012 y −0.042. Con pt = 0.10, la regla 0.2 ya no aportó en 2026 (−0.0052) y M0.3 sí (0.0038).
En 2026 el beneficio neto de M0.2 dejó de ser positivo desde pt = 0.15; el de M0.3 fue positivo en todo el rango
plausible, y el canal endémico, desde pt = 0.08 (2026) y 0.10 (2025), aportó menos que no intervenir. En los pliegues
de desarrollo (que incluyen la epidemia de 2023, ECE 0.29) las probabilidades de M0.2 estaban sobreestimadas y su
beneficio neto fue negativo desde pt = 0.17.

### 3.6 Heterogeneidad (tabla 4, `articulo/tabla4_desglose.csv`)
2025, +14 días: Quintana Roo PR-AUC 0.696 (sensibilidad 86 %), Campeche 0.259 (81 %), Yucatán 0.078 (41 %).
Municipios intermedios (20–100 mil hab.) 0.356; pequeños (< 20 mil) 0.169; grandes 0.376 (solo 13 brotes,
poco fiable).

### 3.7 Calibración, bandas y dirección de los casos (resultados negativos)
Ninguna alternativa a la calibración isotónica (Platt, beta, ventana de 26 semanas, pesos por recencia, últimos
3 años) cumplió el criterio pre-registrado (`v040/calibracion.json`). Ningún método de bandas de casos alcanzó
una cobertura del 80 % ± 8 puntos en todos los pliegues: cubrieron 93–99 % en años de baja transmisión (dominados
por semanas sin casos) y 65–78 % en 2023 (`v040/bandas.json`); por eso no se publican. La dirección del
pronóstico de casos (sube, estable o baja frente a las 4 semanas conocidas) acertó a +14 días 71.6 % de las veces en
2025 y 76.4 % en 2026, sin superar a decir siempre «estable» (72.1 % y 77.4 %; `metricas.json`,
`tendencia_casos`). En cambio, las semanas en que el IRV a +14 días superó en más de 5 puntos al de hoy tuvieron
2.8 (2025) y 5.5 (2026) veces más brotes que las demás (`metricas.json`, `direccion_riesgo`); una baja del IRV no
anticipó menos casos.

## 4. Discusión
- Principales hallazgos y su implicación operativa: datos tal como se publican bastan; el retraso no requiere
  corrección con este rezago; reportar PR-AUC, MCC y beneficio neto.
- La prevalencia cambia 35 veces entre años (36 % en 2023, 1 % en 2026): las métricas de umbral no se trasladan
  entre años; los umbrales por presupuesto son más estables.
- Comparación con otros sistemas **[REF]**.
- Bajo desempeño en Yucatán (muchos municipios pequeños con pocos casos).

## 5. Limitaciones
- Seis años de datos con una epidemia excepcional; 2025 ya se había consultado una vez (versión 0.3).
- 2026 incompleto; el registro prospectivo empezó en diciembre de 2026.
- Definición de brote dependiente de la historia de cada municipio; sin datos entomológicos ni de movilidad.
- La capa por colonia es una priorización estructural sin validar contra casos por colonia.
- Costos de la decisión (pt) supuestos, no medidos.

## 6. Disponibilidad de datos y código
Código y datos procesados: repositorio público `garciamichel-dev/Vector` (licencias en `LICENSE` y
`DATA_LICENSE.md`). Reproducción: `python -m vigivector.v040` y `python -m vigivector.v040.articulo` (la huella
SHA-256 de los datos queda en cada reporte). Versión citable con DOI: pendiente (Zenodo).

## 7. Declaración de uso de inteligencia artificial
Parte del código, los análisis y este borrador se elaboraron con asistencia de un modelo de lenguaje (Claude,
Anthropic), bajo la dirección y revisión de los autores. **[Ajustar a la política de la revista.]**

## Material para figuras y tablas
| Elemento | Archivo |
|---|---|
| Figura 1 — curvas de decisión | `pipeline/reports/v040/figuras/dca_14d.png` |
| Figura 2 — nowcasting | `pipeline/reports/v040/articulo/figuras/fig2_nowcasting.png` |
| Figura 3 — reglas de alerta | `pipeline/reports/v040/figuras/reglas_14d.png` |
| Suplementaria — calibración | `pipeline/reports/v040/figuras/calibracion_14d.png` |
| Suplementaria — bandas | `pipeline/reports/v040/figuras/bandas_cobertura.png` |
| Tablas 1–4 | `pipeline/reports/v040/articulo/tabla*.csv` |
| Lista TRIPOD+AI | `docs/TRIPOD_AI.md` |
