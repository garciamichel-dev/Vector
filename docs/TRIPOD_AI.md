# Lista de verificación TRIPOD+AI — VigiVector

TRIPOD+AI (Collins et al., BMJ 2024) se diseñó para modelos de predicción **individual**. VigiVector
predice a nivel **poblacional** (municipio × semana), así que algunos puntos se adaptan y otros no
aplican. La tabla indica dónde se documenta cada punto en este repositorio, como base para el
manuscrito.

| # | Tema | Dónde está / cómo se cumple |
|---|---|---|
| 1 | Título: identifica desarrollo/validación, población y resultado | Borrador en `docs/ARTICULO_BORRADOR.md`. Sugerido: "Desarrollo y validación prospectiva de un sistema de alerta temprana de brotes de dengue por municipio en la Península de Yucatán" |
| 2 | Resumen estructurado | `docs/ARTICULO_BORRADOR.md` |
| 3a | Contexto médico y justificación | `docs/MODEL_CARD.md` §2; Conóceme → Qué hace |
| 3b | Uso previsto y usuarios | `docs/MODEL_CARD.md` §2 |
| 3c | Desigualdades conocidas en salud entre grupos | Variables de vulnerabilidad (Censo 2020); §8 de la ficha |
| 4 | Objetivos (desarrollo y/o validación) | `docs/MODEL_CARD.md` §1, §5 |
| 5a | Fuentes de datos | `docs/MODEL_CARD.md` §4; Conóceme → Fuentes; `NOTICE` |
| 5b | Fechas de los datos | 2020 en adelante; `modelo.json` (`periodo_datos`) |
| 6a | Ámbito y centros | 130 municipios, 3 estados; `config.py` |
| 6b | Criterios de elegibilidad | Todos los municipios; casos probables y confirmados (sin descartados) |
| 6c | Tratamientos / intervenciones | Acciones de brigada registradas (`brigadas_acciones`), analizadas en falsas alarmas; no se modelan |
| 7 | Preparación de datos | `panel.py`, `tiempo_real.py`, `fuentes/*.py` |
| 8a | Resultado y cómo se evaluó | Umbral de brote propio por municipio; `panel.etiquetar`; Conóceme → Definiciones |
| 8b | Cegamiento en la evaluación del resultado | Resultado objetivo (casos DGE); pronósticos prospectivos archivados antes del resultado |
| 9a | Predictores y su medición | Conóceme → Variables; `panel.GRUPOS_BASE` y `OPCIONALES` |
| 9b | Cegamiento de predictores | Predictores con rezago y datos "tal como se conocían" (`tiempo_real.py`) |
| 10 | Tamaño de muestra | `metricas.json` (`filas`, `semanas_brote` por horizonte) |
| 11 | Datos faltantes | XGBoost maneja faltantes; semanas de fin de año sin conteo completo se excluyen; AGEB sin censo se imputan por vecindad (`exportar._imputar_agebs`) |
| 12a | Uso de los datos (entrenamiento/prueba) | Origen móvil: entrenamiento < Y−1, calibración Y−1, prueba Y; `modelo.entrenar` |
| 12b | Cómo se manejaron los predictores | Rezagos, sumas móviles, incidencia por 100 000 hab.; Conóceme → Variables |
| 12c | Tipo de modelo, construcción, hiperparámetros | `modelo.PARAMS_CLF`, `PARAMS_REG`; `modelo.json` |
| 12d | Heterogeneidad entre centros | Desglose por estado y por tamaño de municipio en `metricas.json` (0.4); métricas por municipio (panel Histórico) |
| 12e | Medidas de desempeño | Principales: PR-AUC y MCC (0.4). También sensibilidad, precisión, especificidad, VPN, F1, AUC, Brier, BSS, confiabilidad, R², beneficio neto (curvas de decisión, `v040/evaluar.py`); `estadistica.py` |
| 12f | Calibración | Regresión isotónica en año de calibración; curva de confiabilidad |
| 12g | Actualización del modelo | Reentrenamiento semanal (viernes) y corridas diarias sin reentrenar; cambios solo por protocolos pre-registrados (`pipeline/reports/v040/PREREGISTRO.md`) |
| 12h | Desbalance de clases | `scale_pos_weight` (máx. 20); anclas del IRV por sensibilidad |
| 12i | Equidad | Métricas por municipio y estado; limitación documentada |
| 13 | Comparación con métodos existentes | Persistencia y canal endémico por cuartiles (`modelo.evaluar`); curvas de decisión contra intervenir en todos/ninguno (`v040/dca.json`) |
| 14 | Salida del modelo | IRV 0–100 con 4 niveles (naranja confirmado); probabilidad calibrada; casos esperados como cifra aproximada con aviso; señal «el riesgo sube»; orden semanal de prioridades |
| 15 | Diferencias entre desarrollo y evaluación | Ninguna en definición; los datos de prueba son "en tiempo real" |
| 16 | Ética | `docs/MODEL_CARD.md` §8; datos abiertos agregados |
| 17 | Financiamiento | Manuscrito (pendiente: lo declaran los autores) |
| 18 | Conflictos de interés | Manuscrito (pendiente) |
| 19 | Protocolo | Selección pre-registrada en `experimentos.py`; protocolos con fecha verificable en `pipeline/reports/v030/`, `v040/` y `v050/PREREGISTRO.md` |
| 20 | Registro | Archivo prospectivo con fecha certificada (GitHub, desde el 2-dic-2026); DOI por versión en Zenodo (pendiente: `docs/CHECKLIST_VERSION_CITABLE.md`) |
| 21 | Acceso a datos | `public/data/v1/` (CC BY 4.0); `DATA_LICENSE.md` |
| 22 | Acceso al código | Este repositorio (Apache-2.0); `CITATION.cff` |
| 23 | Participación del público | Reportes ciudadanos; app trilingüe (español, inglés, maya en revisión) |
| 24–27 | Resultados: participantes, desempeño, calibración, subgrupos | `metricas.json` (incluye desglose por estado y tamaño), `docs/V040_RESULTADOS.md`, `docs/ARTICULO_BORRADOR.md`, panel Histórico, `BACKTESTING.md` |
| 28–31 | Discusión: interpretación, limitaciones, uso, implicaciones | `docs/MODEL_CARD.md` §7; Conóceme → Limitaciones |

Referencia: Collins GS, Moons KGM, Dhiman P, et al. TRIPOD+AI statement: updated guidance for
reporting clinical prediction models that use regression or machine learning methods. BMJ 2024;385:e078378.
