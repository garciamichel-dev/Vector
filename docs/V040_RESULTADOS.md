# VigiVector 0.4 — Resultados y decisiones

Rama `feat/v0.4-plan-mejoras`. Protocolo fijado antes de correr: `pipeline/reports/v040/PREREGISTRO.md`
(commit 9092408). Datos con huella `e82608a777e5cf52`. Horizonte principal: +14 días.
2025 es una prueba reutilizada (ya se consultó en la 0.3); 2026 es fuera de muestra y parcial.

## Qué cambió en producción

| Plan | Cambio | Por qué |
|---|---|---|
| 1.1 | PR-AUC y MCC como métricas principales en `metricas.json`, Histórico y Conóceme | Con 1–2 % de semanas de brote, el AUC (> 0.9) oculta las falsas alarmas |
| 1.3 | **Naranja confirmado:** IRV ≥ 50 dos semanas seguidas (el rojo, ≥ 70, sigue siendo inmediato) | Única regla que cumplió los 4 criterios pre-registrados |
| 2.1 | Reentrenamiento semanal (viernes) y corridas diarias ligeras | El corte de la DGE es semanal (casi siempre jueves) |
| 2.2a/b | Sin `dev-dist/`, `public/assets/aistudio/` ni la copia de 6 MB de CSV en el sitio | Una sola copia de los datos (`pipeline/data/processed`) |
| 2.3 | MODIS, hospedajes de OSM y serotipos fuera de producción | No entraron al modelo; quedan como etapas experimentales |
| 2.4 | 19 pruebas nuevas de producción y vigilancia de saltos anómalos y cambios de codificación de la DGE | Fuga de información, columnas, alertas y calibración |
| 3.3 | Desglose por estado y por tamaño de municipio en `metricas.json` y Conóceme | Heterogeneidad |
| 4.1 | Capa de colonias rotulada como priorización estructural dentro del municipio en alerta | No hay casos por colonia para validarla |

Efecto del naranja confirmado en el backtesting de producción (2025, +14 días; `pipeline/reports/metricas.json`):

| | Sin confirmación (0.2) | Con confirmación (0.4) |
|---|---:|---:|
| Sensibilidad | 72.3 % | 67.3 % |
| Precisión | 14.5 % | 16.5 % |
| Falsas alarmas | 432 | 344 |
| MCC | 0.301 | 0.313 |
| Inicios de brote anticipados 14–21 días | 17 de 22 | 16 de 22 |

## Experimentos (todos se reportan, también los que no mejoraron)

### E1–E3 · Reglas de alerta (`pipeline/reports/v040/reglas.json`)
Criterio para producción (todos, a +14 días, frente a la regla 0.2): MCC medio de desarrollo mayor; MCC en 2025
y 2026 no menor; sensibilidad ≥ 0.60 en ambos; IC 95 % de ΔMCC (2025 + 2026) con límite inferior > 0.

| Regla (M0.2) | MCC 2025 | MCC 2026 | Sens. 2025 | Sens. 2026 | ΔMCC 2025–26 (IC 95 %) | ¿Pasa? |
|---|---:|---:|---:|---:|---|---|
| Regla 0.2 (referencia) | 0.288 | 0.192 | 71 % | 74 % | — | — |
| **Confirmación o rojo** | 0.307 | 0.203 | 68 % | 70 % | +0.016 (+0.005 a +0.027) | **Sí** |
| Confirmación (sin rojo directo) | 0.299 | 0.190 | 64 % | 64 % | +0.006 (−0.016 a +0.025) | No |
| Presupuesto 5 % por semana | 0.259 | 0.253 | 50 % | 62 % | +0.014 (−0.049 a +0.066) | No |
| Presupuesto 3 % / 8 % | 0.267 / 0.237 | 0.216 / 0.209 | 39 % / 59 % | 40 % / 66 % | IC incluyen 0 | No |
| Precisión ≥ 30 % | 0.274 | 0.159 | 38 % | 20 % | −0.002 (−0.087 a +0.110) | No |
| Umbral por estrato | 0.295 | 0.181 | 70 % | 70 % | −0.002 (−0.016 a +0.014) | No |

El modelo 0.3 con su umbral pre-registrado tuvo el MCC más alto (0.312 y 0.270) pero detectó solo 36 % de los
brotes en 2025. El presupuesto fijo fue el más estable entre años (5.5 alertas por 100 en ambos).

### E4 · Calibración (`calibracion.json`) — ninguna variante pasó
Platt, beta, isotónica de 26 semanas, pesos por recencia y "últimos 3 años" no redujeron el ECE en 2025 **y**
2026 a la vez (las diferencias son de milésimas). Hallazgo lateral: la isotónica crea empates y baja la PR-AUC
calculada sobre la probabilidad (2025: 0.248 frente a 0.282 con Platt); por eso la PR-AUC oficial se calcula
sobre el IRV de la semana.

### E5 · Bandas para el pronóstico de casos (`bandas.json`) — no se publican
Ningún método (conformal global, conformal por nivel reciente, binomial negativa) cubrió 80 % ± 8 puntos en
todos los pliegues: 93–99 % en años de baja transmisión (dominados por semanas sin casos) y 65–78 % en 2023.
Como pediste conservar el pronóstico de casos (1.5 quedó fuera), sigue publicándose el valor puntual sin banda.

### E6 · Curvas de decisión (`dca.json`, `figuras/dca_14d.png`)
En el rango plausible (pt 0.05–0.20, a validar con los servicios de salud) el modelo superó al canal endémico y a
intervenir en todos en 2025 y 2026. En 2026 el beneficio neto de M0.2 fue positivo hasta pt = 0.14 y el de M0.3
en todo el rango. En desarrollo (epidemia de 2023, probabilidades sobreestimadas) M0.2 fue negativo desde 0.17.

### Análisis para el artículo · Nowcasting (`articulo/nowcasting.json`)
Usar la base definitiva no mejoró (ΔMCC −0.023 en desarrollo, −0.010 en 2025–26) y la corrección de retraso de
producción tampoco (ΔMCC −0.018 en desarrollo, con IC que excluye 0; −0.008 en 2025–26). **Implicación:** la
corrección actual no aporta; cambiarla a "datos tal como se publican" es candidata para el siguiente protocolo
pre-registrado (no se cambió ahora porque no estaba pre-registrado como decisión).

## Ajustes antes de fusionar (4 de diciembre, tarde)

| Punto | Qué se hizo |
|---|---|
| 1 | `public/data/v1/metodologia` sincronizada con `pipeline/reports`; una prueba y la vigilancia lo exigen |
| 2 | Casos esperados como «≈ N por semana» con aviso de alta incertidumbre (ficha, boletín, Histórico, Conóceme). La dirección de casos se validó y **no** se publica (acierto 71.6 % vs 72.1 % de decir «estable», 2025); en su lugar, la señal «el riesgo sube» (IRV +14 d > hoy + 5): 2.8 veces más brotes en 2025 y 5.5 en 2026 que las demás semanas |
| 3 | Tablero → «Prioridades semana»: los 7 municipios (5 %) de mayor riesgo a +14 días, ajustable a 5/10/15; el semáforo oficial no cambia |
| 4 | `pipeline/reports/v050/PREREGISTRO.md`: dos hipótesis (retirar la corrección de retraso; Platt vs. isotónica por beneficio neto), 2025 pasa a desarrollo y 2026 completo es la única prueba |
| 5 | Mapas por colonia fuera de la línea de tiempo y descargas grandes del histórico → GitHub Releases (`docs/ARCHIVO.md`); artefactos detallados de experimentos → release por un flujo manual de una vez |
| 6 | Metadatos 0.4.0 coherentes y `docs/CHECKLIST_VERSION_CITABLE.md` |

## Lo que no se hizo (por tu indicación o porque depende de terceros)
1.5 (retirar casos predichos), 2.2c (almacenamiento externo), 2.2d (reescribir historial), 3.4 (DOI), 4.2 y 4.3
(piloto y protocolo con personal de campo). De 3.1 se entrega un borrador; de 4.4, el paquete de revisión.

## Reproducir
```bash
cd pipeline && pip install -r requirements-v030.txt
PYTHONPATH=. python -m vigivector.v040            # ≈ 3 min
PYTHONPATH=. python -m vigivector.v040.articulo   # ≈ 2 min
python -m pytest -q tests
```
