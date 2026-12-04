# VigiVector 0.4 — Pre-registro de experimentos

Fijado el 2026-12-04 (UTC 18:26), **antes de correr cualquier experimento de esta versión**. Se sube al
repositorio en un commit propio para que su fecha sea verificable. Cualquier cambio posterior se anota al
final, en "Desviaciones", con su motivo.

## 1. Contexto y datos

- Panel municipio × semana de la Península de Yucatán (130 municipios), 2020–2026, con los datos procesados del
  repositorio a la fecha de corrida (la huella SHA-256 de los archivos queda en cada reporte).
- Definición de brote: la vigente (A): casos semanales ≥ max(3, P90 histórico del municipio).
- Particiones de la 0.3 (`v030/evaluacion.particion`): entrenamiento con ventanas que terminan ≤ Y−2,
  calibración y elección de umbrales en Y−1, evaluación en Y. Filas cuya ventana cruza el año se descartan.
- **Pliegues de desarrollo:** Y = 2022, 2023, 2024 (deciden).
- **2025:** ya se usó una vez como prueba final en la 0.3. Aquí se reporta como **prueba reutilizada**:
  sirve como verificación de "no empeora", no como evidencia independiente.
- **2026:** evaluación prospectiva parcial (ventanas que terminan ≥ 7 semanas antes del último dato).
  Es la evidencia más limpia disponible.

## 2. Modelos base (sin ajuste nuevo de hiperparámetros)

- **M0.2:** XGBoost de producción (variables 0.2 en modo tiempo real, calibración isotónica).
- **M0.3:** configuración congelada de la 0.3 (ensamble binomial negativa + logística + GAM, Platt, 23 variables).

## 3. Experimentos y reglas fijadas

### E1 — Umbrales por presupuesto operativo (plan 1.2)
- `presupuesto_k`: cada semana se alertan los ⌈k × N / 100⌉ municipios con mayor probabilidad (N = municipios
  evaluados esa semana), excluyendo los que no tienen casos en las 4 semanas conocidas (regla 0.2).
  k ∈ {3, 5, 8}; **k = 5 es el principal.**
- `precision_30`: el umbral más bajo con precisión ≥ 0.30 en el año de calibración (si ninguno la alcanza:
  el de mayor precisión con al menos 10 alertas).
- Referencias: regla 0.2 (sensibilidad 80 % entre los brotes de calibración) para M0.2; escenario A congelado
  para M0.3.

### E2 — Regla de confirmación (plan 1.3)
- `confirmacion(base)`: alerta en t solo si la regla base alertó en t y en t−1 (mismo municipio y horizonte).
- `confirmacion_o_alto(base)`: lo anterior, o probabilidad ≥ mediana de la probabilidad de los brotes de
  calibración (equivale al ancla del rojo, IRV 70).
- Bases: regla 0.2 y `presupuesto_5`.

### E3 — Estratificación urbano/rural (plan 1.4)
- Estratos por población del Censo 2020: **grande** ≥ 100 000 hab. (7 municipios), **intermedio**
  20 000–99 999 (29), **pequeño** < 20 000 (94).
- Todas las reglas se reportan por estrato.
- `estrato_v020`: umbral 0.2 (sensibilidad 80 %) elegido por separado en cada estrato.
- `estrato_presupuesto_5`: presupuesto del 5 % aplicado dentro de cada estrato.

### Criterio para llevar una regla de alerta (E1–E3) a producción
Todas deben cumplirse a +14 días (horizonte principal), comparando con la regla 0.2 de M0.2:
1. MCC medio de desarrollo mayor.
2. MCC en 2025 y en 2026 no menor.
3. Sensibilidad ≥ 0.60 en 2025 y en 2026.
4. IC 95 % de ΔMCC (bootstrap pareado por municipios, 1000 réplicas) con 2025 y 2026 juntos, con límite
   inferior > 0.

### E4 — Calibración y deriva (plan 1.7), sobre M0.2
- C0 isotónica en Y−1 (producción) · C1 Platt · C2 beta (logística sobre ln s y −ln(1−s)) · C3 isotónica solo
  con las últimas 26 semanas de Y−1 (ventana móvil) · C4 entrenamiento con pesos por recencia (vida media 52
  semanas) + isotónica · C5 entrenamiento solo con los 3 años más recientes + isotónica.
- Métricas: ECE (10 contenedores de igual tamaño), Brier, habilidad de Brier, PR-AUC.
- **Criterio para producción:** ECE medio de desarrollo menor que C0, ECE en 2025 y 2026 menor que C0, y
  PR-AUC sin caer más de 0.01 en ningún año. Para C4 y C5 (cambian el modelo y por tanto el IRV), además, la
  sensibilidad y el MCC de la regla 0.2 no deben caer en 2025 ni 2026.

### E5 — Pronóstico de casos con bandas (plan 1.6)
- Objetivo: casos de la semana t+h (h = 1, 2, 3), intervalo del 80 % (percentiles 10–90).
- Métodos: B1 conformal global (cuantiles de residuos log1p del modelo de casos de producción en Y−1);
  B2 conformal por nivel reciente (casos de las 4 semanas conocidas: 0, 1–9, 10–49, ≥ 50);
  B3 binomial negativa GLM (cuantiles de la predictiva).
- Métricas: cobertura del 80 %, ancho relativo, puntuación de intervalo (Gneiting–Raftery, α = 0.2).
- **Criterio para publicar las bandas:** se elige el método con menor puntuación de intervalo media en
  desarrollo entre los que tienen cobertura entre 0.72 y 0.88 en cada pliegue; se publica si su cobertura a
  +14 días en 2025 y en 2026 también está entre 0.72 y 0.88.

### E6 — Análisis de curvas de decisión (plan 3.2)
- Beneficio neto(pt) = VP/n − FP/n × pt/(1−pt), pt de 0.01 a 0.40.
- Estrategias: M0.2 y M0.3 (probabilidad calibrada ≥ pt), intervenir en todos, en ninguno, canal endémico
  (cuartil 3, regla oficial), regla 0.2 (IRV ≥ 50) y `presupuesto_5`.
- 2025, 2026 y desarrollo agrupado; +14 días principal.
- Interpretación de pt: pt = 1/(1 + B/C), con C = costo de una visita innecesaria y B = beneficio de actuar a
  tiempo ante un brote. Rango plausible fijado aquí: **pt de 0.05 a 0.20** (un brote atendido a tiempo vale
  entre 4 y 19 veces una visita innecesaria). No hay estimación local de costos; se pide validarlo con los
  servicios de salud.

## 4. Reglas generales
- Semilla 20250303. Sin cambios de hiperparámetros. Ninguna regla usa información del año evaluado.
- Todo resultado se guarda en `pipeline/reports/v040/` con commit, huella de datos y fecha.
- Se reportan todos los experimentos, incluidos los que no mejoren.

## Desviaciones
(ninguna al fijar este documento)

- 2026-12-04, antes de evaluar (aclaraciones al escribir el código, sin haber visto métricas):
  1. En M0.2 las reglas ordenan y comparan con la **puntuación cruda** (como la regla del IRV en producción);
     la isotónica es monótona, así que el orden es el mismo y solo se evitan empates. En M0.3 se usa la
     probabilidad calibrada.
  2. El criterio de calibración (E4) se evalúa en el horizonte principal (+14 días), como el de las reglas;
     los demás horizontes se reportan.
  3. La habilidad de Brier usa como referencia la prevalencia del año de calibración (Y−1).

- 2026-12-04, después de evaluar E1–E6 y antes de correrlo: **análisis adicional para el artículo (plan 3.1)**,
  descriptivo y sin decisión de producción. Con M0.2 y la regla 0.2, se comparan cuatro formas de construir
  las variables de casos: `final` (base definitiva, irreal en operación), `asof` (lo publicado en cada corte,
  sin corregir el retraso), `tiempo_real` (corrección de producción) y `tiempo_real_v3` (curva sin tope de la
  0.3). La etiqueta siempre es la de la base definitiva. Métricas: PR-AUC (puntuación cruda) y MCC a +14 días,
  por año y agrupadas (desarrollo; 2025–2026), con diferencias frente a `asof` e IC 95 % por bootstrap pareado
  de municipios (1000 réplicas). Hallazgo 1 = `final` vs `asof`; hallazgo 2 = `tiempo_real` y `tiempo_real_v3`
  vs `asof`.
- 2026-12-04, **desviación del addendum** (tras ver el primer resultado): la ΔPR-AUC "agrupada" se reporta como
  la media de las diferencias de cada año y no como una PR-AUC sobre los años juntos, porque esta última mezcla
  puntuaciones de modelos de distintos pliegues (escalas distintas) y dio un resultado opuesto al de cada año
  (+0.069 para la base definitiva en desarrollo, con diferencias por año de −0.001, −0.014 y −0.038). La ΔMCC
  agrupada no cambia (las alertas son binarias y sus conteos se suman).
