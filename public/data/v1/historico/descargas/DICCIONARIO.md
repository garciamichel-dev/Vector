# VigiVector — Diccionario de datos del histórico Predicción vs Real

Versión de modelo vigente: `vv0.4.0-7c0e04d6`

Archivos `pronosticos_vs_real_municipios_AAAA.csv.gz` (uno por año de la semana de referencia): una fila por pronóstico (municipio × semana de
referencia × horizonte × fecha de emisión). Se descargan de la release `descargas-historico` del repositorio
(https://github.com/garciamichel-dev/Vector/releases/tag/descargas-historico), que se actualiza en cada corrida.
Los mapas por colonia de semanas anteriores a la línea de tiempo están en la release `archivo-colonias` (Parquet).

| Columna | Descripción |
|---|---|
| tipo | `prospectivo` = emitido en vivo por el sistema ese día; `retrospectivo` = simulado con origen móvil (modelo entrenado con años previos al pronosticado, sin ver ese año) |
| fecha_emision | Día en que se emitió el pronóstico (retrospectivo: domingo siguiente a la semana de referencia) |
| hora_emision | Hora de Mérida de la emisión (solo prospectivos) |
| version_modelo | Identificador del modelo (cambia si cambian variables, hiperparámetros o reglas) |
| anio_calibracion | Año usado para fijar las anclas del IRV |
| semana_referencia | Domingo de la última semana epidemiológica completa al emitir (semana t) |
| horizonte | 0 = hoy (brote en t+1…t+4, 7–28 días); 1, 2, 3 = brote en t+h±1 semana (+7, +14, +21 días) |
| dias_horizonte | 0, 7, 14 o 21 |
| objetivo_inicio / objetivo_fin | Primer y último día de las semanas que cuentan como acierto |
| municipio_id / municipio / entidad | Clave INEGI (5 dígitos), nombre y clave de entidad |
| probabilidad | Salida cruda del clasificador XGBoost (no calibrada como probabilidad) |
| probabilidad_calibrada | Probabilidad de brote calibrada con regresión isotónica en el año de calibración (úsela para Brier y confiabilidad) |
| ajuste_campo | Puntos sumados al IRV por reportes ciudadanos, ovitrampas y encuestas larvarias (regla experta; 0 si no hubo datos) |
| grupo_casos | Municipio cuyos casos se usaron (distinto del propio en municipios nuevos que la DGE registra con su municipio de origen) |
| irv | Índice de Riesgo Vectorial 0–100 emitido (desde la 0.4, con la regla de confirmación del naranja; ver /conoceme) |
| nivel | verde (0–24), amarillo (25–49), naranja (50–69), rojo (70–100) |
| alerta_naranja / alerta_roja | 1 si IRV ≥ 50 / IRV ≥ 70 |
| regla_sin_casos | 1 si no hubo casos en t−2…t−5 y el IRV se limitó a 49 |
| casos_esperados_semana_h | Casos pronosticados para la semana t+h |
| umbral_brote | Umbral de brote del municipio usado en ese pronóstico: max(3, ⌈P90⌉ de casos semanales hasta el año de calibración) |
| casos_recientes_4s | Casos de t−2 a t−5 conocidos al emitir |
| comp_clima / comp_casos / comp_estructura | Contribución de cada grupo de variables (0–100, 50 = neutral); solo horizonte 0 |
| casos_reales_semana_h | Casos reales (DGE, base más reciente) en la semana t+h |
| casos_reales_ventana | Casos reales sumados en las semanas objetivo |
| casos_max_semanal_ventana | Máximo semanal real dentro de las semanas objetivo |
| brote_real | 1 si alguna semana objetivo alcanzó el umbral de brote; vacío si aún no hay datos |
| estado_resultado | `definitivo` (semanas objetivo con más de 8 semanas de antigüedad), `provisional` (aún puede cambiar por notificación tardía), `pendiente` (sin datos todavía) o `sin_dato` (semanas de fin de año que la DGE no publica completas; se excluyen) |
| acciones_brigada | Acciones de brigada registradas en la app entre la semana de referencia y el fin de la ventana objetivo |
| emision_oficial | 1 para la primera emisión de cada municipio, semana de referencia y horizonte (evita contar varias veces los pronósticos diarios de la misma semana) |

Otros archivos:
- `casos_observados_ultimo_corte.csv.gz`: casos semanales por municipio del último corte de la DGE.
  Los cortes anteriores están en el repositorio (pipeline/historico/observados/) para estudiar el retraso de notificación.
- `colonias_ajustes.csv`: ajuste de IRV de cada AGEB respecto a su municipio. Los pronósticos diarios por AGEB
  están en el repositorio (pipeline/historico/prospectivo/colonias/).

Notas metodológicas:
- Los resultados reales usan la base de la DGE más reciente (casos probables y confirmados, sin descartados).
- Desde la versión 0.2 los pronósticos retrospectivos usan los casos tal como existían cada semana (cortes
  semanales de la DGE corregidos por retraso de notificación), igual que en la operación real. Aun así,
  deben reportarse por separado de los prospectivos, que son la evidencia más fuerte.
- Municipios nuevos combinados con su origen (Seybaplaya, Dzitbalché) aparecen como `sin_dato`: sus casos
  ya cuentan en el municipio de origen.
- Para métricas por semana, mes o año use solo `emision_oficial = 1`.
