# Ficha del modelo — VigiVector 0.3 (experimental)

**Estado: experimental. No sustituye al modelo 0.2 en producción.** La configuración de producción sigue siendo
`pipeline/modelo_config.json` (variante B_tiempo_real de 0.2). Esta ficha describe el candidato 0.3 congelado en
`pipeline/reports/v030/seleccion.json`.

## 1. Propósito

Estimar, para cada municipio de la Península de Yucatán (Campeche, Quintana Roo y Yucatán) y cada semana, la
**probabilidad de que ocurra un brote de dengue** en las próximas semanas (+7, +14, +21 días con tolerancia ±7
días, y "próximo mes"), para priorizar vigilancia, control vectorial y comunicación de riesgo.

No es una herramienta diagnóstica ni sustituye la información oficial de la Secretaría de Salud.

## 2. Población y unidad de análisis

- 128 municipios con casos propios en la DGE (dos municipios recientes comparten casos con su municipio de origen y
  no se evalúan por separado).
- Unidad: municipio × semana epidemiológica (domingo a sábado), 2020 – noviembre 2026.
- **Resolución:** municipal. El riesgo por AGEB/colonia que muestra la app es una desagregación de vulnerabilidad
  estructural (Censo 2020) y **no está validado** con casos a esa escala.

## 3. Definición del evento

Brote en la semana w: casos (probables y confirmados, no descartados, por fecha de inicio de síntomas) ≥
max(3, percentil 90 de los casos semanales del municipio en los años disponibles hasta el año anterior al evaluado).
Etiqueta por horizonte: hay brote en alguna semana de la ventana (h0: t+1..t+4; h1: t..t+2; h2: t+1..t+3; h3: t+2..t+4).

Limitación conocida: el umbral depende de la historia (la epidemia de 2023 lo elevó mucho en las ciudades) y la
proporción de brotes cambia de 1.7 % a 37 % según el año.

## 4. Fuentes de datos (todas procesadas en el repositorio)

| Fuente | Uso en 0.3 |
|---|---|
| Datos abiertos de dengue, DGE/Secretaría de Salud: base anual y 303 cortes semanales (dic-2020 →) | etiquetas y variables de casos con lo publicado al decidir |
| Censo 2020, INEGI | población, densidad, servicios de la vivienda, escolaridad |
| Límites municipales y vecindad (INEGI) | vecinos para las variables de incidencia vecina |
| NASA POWER, NASA GPM IMERG, MODIS | **no** entran al modelo 0.3 (la ablación de desarrollo empeoró con clima); siguen en producción 0.2 |
| Ovitrampas, encuestas larvarias, brigadas, reportes ciudadanos | **sin registros**: no entran al modelo |

## 5. Metodología

- **Variables (23):** incidencia rezagada (t-2..t-4), suma de 4 semanas, tendencia, nowcast de t-1 y de t
  (cortes de la DGE corregidos por retraso), incidencia de municipios vecinos, casos relativos al umbral propio,
  desviación respecto a lo esperado para esa época en años previos, semanas desde el último brote conocido,
  población y vivienda (Censo 2020).
- **Modelo:** promedio de tres modelos, cada uno calibrado con regresión logística (Platt) en el año previo:
  1. binomial negativa del máximo de casos de la ventana → P(máximo ≥ umbral del municipio);
  2. regresión logística L2 con clases balanceadas;
  3. GAM logístico con splines en 7 variables continuas.
- **Alerta:** probabilidad ≥ umbral elegido en el año de calibración para tener ≥ 70 % de sensibilidad con la
  máxima precisión (escenario A). Sin casos en las 4 semanas conocidas no se alerta.
- **Probabilidad e IRV:** 0.3 produce una probabilidad calibrada. El IRV (0–100) de la app es un índice operativo
  anclado a puntos de sensibilidad; si 0.3 se adoptara, el IRV debería derivarse de esta probabilidad sin cambiar
  su significado de colores, y la recomendación de intervención seguiría la regla operativa (no el modelo).
- **Validación:** progresiva por años (entrenamiento ≤ Y-2, calibración Y-1, evaluación Y), con embargo de
  ventanas que cruzan de año. Selección en 2022–2024; prueba única en 2025; 2026 prospectivo.

## 6. Desempeño

**2025 (prueba, 101 semanas con brote, +14 días):**

| | 0.2 (re-entrenado) | 0.3 |
|---|---:|---:|
| Sensibilidad | 71.3 % | 35.6 % |
| Precisión | 13.6 % | 29.5 % |
| Especificidad | 92.3 % | 98.6 % |
| MCC | 0.288 | 0.312 (dif. n.s.) |
| AUC | 0.914 | 0.919 (dif. n.s.) |
| PR-AUC | 0.248 | 0.262 (dif. n.s.) |
| Brier / ECE | 0.0144 / 0.0103 | 0.0141 / 0.0045 |
| Falsas alarmas | 458 | 86 |
| Inicios de brote anticipados 14–21 días | 77 % | 36 % |

**2026 prospectivo (preliminar, 46 semanas con brote):** sensibilidad 63 % (0.2: 72 %), precisión 11.6 % (5.9 %),
AUC 0.958 (0.928), PR-AUC 0.242 (0.096), falsas alarmas 222 (529).

Intervalos, otros horizontes y desgloses: `V030_EXPERIMENTOS_PREDICTIVOS.md`.

## 7. Limitaciones y riesgos de uso

- **Baja sensibilidad en 2025** con el umbral elegido en 2024: perdería la mitad de los brotes que detecta 0.2.
  El umbral de probabilidad no se traslada bien entre años con proporciones de brote muy distintas.
- La mejora de ordenamiento (PR-AUC/AUC) **no es estadísticamente distinguible** en 2025; sí es clara en 2026
  (preliminar).
- Desempeño desigual por estado: en 2025 detectó 8 % de los brotes de Yucatán y 82 % de los de Quintana Roo.
- Seis años de datos con una epidemia excepcional (2023): cualquier modelo está limitado por esa historia.
- Los casos incluyen probables; cambios en la política de confirmación o en la notificación afectan al modelo.
- Sin datos entomológicos ni de movilidad; sin validación por colonia.

## 8. Restricciones y propuesta de validación espacial

No se afirma precisión por colonia/AGEB. Para validarla se necesitan casos geocodificados o agregados por AGEB
(anonimizados por la Secretaría de Salud estatal):

1. Acordar con los Servicios de Salud de Yucatán, Campeche y Quintana Roo la entrega de casos por AGEB y semana
   (sin datos personales; con supresión de celdas < 3 si lo piden).
2. Cargar en `pipeline/data/manual/casos_colonia.csv` (plantilla incluida); `validacion_colonias.py` ya calcula
   AUC y precisión del ordenamiento por AGEB contra esos casos.
3. Con ≥ 2 temporadas, probar un modelo espaciotemporal (p. ej. binomial negativa con efecto aleatorio por AGEB y
   vecindad) y compararlo con la desagregación actual, con la misma validación temporal.

## 9. Recomendación de uso

Mantener 0.2 en producción. Ejecutar 0.3 en **modo sombra** (sin mostrarlo) durante la temporada 2027 con un
umbral pre-registrado por presupuesto de alertas, y decidir con esa evaluación prospectiva.
