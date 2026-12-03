# Ficha del modelo — VigiVector

> Existe un candidato **0.3 experimental** (no está en producción): ver `docs/V030_MODEL_CARD.md` y
> `docs/V030_RESULTADOS_EJECUTIVOS.md`.

> Documento vivo. Las cifras exactas del modelo vigente (métricas, intervalos de confianza, variante
> elegida, anclas del IRV) se publican cada día en `public/data/v1/metodologia/` (`metricas.json`,
> `modelo.json`, `experimentos.json`) y en la sección **Conóceme** de la app.

## 1. Descripción

| | |
|---|---|
| Nombre | VigiVector — Índice de Riesgo Vectorial (IRV) para dengue |
| Versión | Ver `src/version.ts` y `version_modelo` en el histórico |
| Autores | Ver `CITATION.cff` (configurable desde el panel de administración) |
| Tipo | Clasificación binaria (brote / no brote) por municipio y semana, con 4 horizontes, y regresión de casos |
| Algoritmo | XGBoost (árboles potenciados) por horizonte; IRV anclado a puntos de operación; probabilidad calibrada con regresión isotónica |
| Unidad de predicción | Municipio × semana epidemiológica (domingo a sábado). Las colonias (AGEB) heredan el IRV municipal ajustado por vulnerabilidad (estimación no validada) |
| Región | Península de Yucatán: Campeche, Quintana Roo y Yucatán (130 municipios, ~3 900 AGEB) |
| Licencias | Código Apache-2.0; datos CC BY 4.0 |

## 2. Uso previsto

- **Para qué:** priorizar acciones preventivas (descacharrización, control larvario, comunicación de
  riesgo) en municipios y colonias con 1 a 4 semanas de anticipación.
- **Quién:** áreas de vigilancia epidemiológica y control de vectores municipales y estatales;
  población general (mapa público).
- **Fuera de alcance:** diagnóstico individual, decisiones clínicas, asignación de recursos sin
  revisión humana, predicción de la gravedad de los casos. No sustituye la información oficial.

## 3. Objetivo (variable respuesta)

- Umbral de brote por municipio: `U(m) = max(3, ⌈P90 de casos semanales⌉)` con los años previos.
- Horizonte "hoy": ¿habrá alguna semana de brote entre t+1 y t+4?
- Horizontes +7/+14/+21 días: ¿habrá brote en la semana t+h (±1 semana)?
- Casos: probables y confirmados de la DGE (sin descartados), por municipio de residencia y semana de
  inicio de síntomas.

## 4. Datos

| Fuente | Uso | Frecuencia |
|---|---|---|
| Secretaría de Salud — DGE, datos abiertos de dengue (base anual y **cortes semanales**) | Casos, curva de retraso de notificación, serotipo (RESULTADO_PCR) | Semanal |
| NASA POWER (MERRA-2) | Temperatura y humedad | Diaria |
| NASA GPM IMERG (Final hasta sep-2025; Late después) | Lluvia | Diaria |
| NASA MODIS (ORNL DAAC) | Vegetación (NDVI) y temperatura nocturna de superficie | 8–16 días |
| INEGI — Censo 2020 y Marco Geoestadístico | Población y vulnerabilidad de vivienda | Estática |
| OpenStreetMap | Escuelas, clínicas, nombres de colonia y hospedajes (turismo) | Diaria |
| App VigiVector (Firestore) | Reportes ciudadanos, ovitrampas, encuestas larvarias, acciones de brigada | Continua |

Periodo: 2020 en adelante. Detalle de variables: sección **Variables** de Conóceme y `modelo.json`.

## 5. Evaluación

- **Sin fuga de información:** entrenamiento con años < Y−1, calibración con Y−1, prueba con Y.
- **Datos en tiempo real:** desde la v0.2 las semanas de prueba usan los casos tal como existían el
  día de la decisión (cortes semanales de la DGE corregidos por retraso), no la base definitiva.
- **Selección pre-registrada de variables** (`experimentos.py`): variantes calificadas en 2022–2024;
  regla fijada antes de ver 2025.
- **Métricas:** sensibilidad, precisión, especificidad, VPN, F1, MCC, AUC, puntuación de Brier y su
  habilidad frente a la climatología, curva de confiabilidad, R² de log(casos), anticipación de 14–21
  días. Intervalos de confianza del 95 % por bootstrap por conglomerados (municipios, 1 000 réplicas).
- **Comparadores:** (1) persistencia (brote si la última semana conocida ya era brote); (2) canal
  endémico por cuartiles (alerta si la última semana conocida supera Q3).
- **Evaluación prospectiva:** cada pronóstico emitido se archiva con fecha certificada por GitHub
  antes de conocerse el resultado (`pipeline/historico/prospectivo/`).

## 6. Resultados

Ver `metricas.json`, `experimentos.json` y `pipeline/reports/BACKTESTING.md` (se regeneran cada día).

## 7. Limitaciones y riesgos

- Subregistro y retraso de notificación; las semanas recientes pueden cambiar.
- Brotes poco frecuentes (< 5 % de las semanas-municipio): la precisión es baja aunque el AUC sea alto;
  hay falsas alarmas.
- El riesgo por colonia es una estimación no validada (no hay casos públicos por colonia; el módulo
  `validacion_colonias.py` la evaluará cuando existan datos).
- Serotipo solo por estado y con muestra parcial (PCR). Turismo como indicador fijo.
- La epidemia de 2023 domina los datos de entrenamiento.
- La señal de reportes y entomología es una regla experta provisional (umbrales a validar con el
  programa estatal de vectores).
- Municipios creados después de 2020 (Seybaplaya, Dzitbalché) se combinan con su municipio de origen
  porque la DGE aún no los registra por separado.

## 8. Consideraciones éticas y de privacidad

- Solo se publican datos agregados; los reportes ciudadanos muestran ubicación redondeada a ~100 m y
  el pipeline nunca publica fotos, correos, comentarios ni coordenadas exactas.
- Un IRV alto no debe estigmatizar a una colonia: comunica riesgo ambiental, no conducta de sus
  habitantes.
- Las decisiones operativas deben tomarlas personas, con la información oficial.

## 9. Mantenimiento

- Actualización automática 3 veces al día (GitHub Actions) y vigilancia con avisos ante fallas.
- El modelo se reentrena cada día con todos los años completos; la configuración solo cambia si se
  vuelve a correr la selección pre-registrada (`python -m vigivector experimentos`).
