# VigiVector — Backtesting 2025

Generado: 2026-12-04T13:59:39. Región de entrenamiento: Península de Yucatán (130 municipios).
Entrenamiento: semanas de 2020 a 2023; calibración: 2024; prueba: 2025 (datos que el modelo nunca vio).

**Brote** = semana en que un municipio alcanza al menos max(3, percentil 90 de sus casos semanales históricos). **Alerta** = IRV ≥ 50 (naranja); **roja** = IRV ≥ 70. Sin casos en las 4 semanas con datos más recientes no se emite alerta (máximo amarillo). Las variables de casos usan rezago de 2 semanas para simular el retraso real de notificación.

**Qué cuenta como acierto:** *hoy* = brote en algún momento del próximo mes (7 a 28 días); *+7, +14 y +21 días* = brote en esa semana con tolerancia de ±7 días.

**Naranja confirmado (0.4):** se necesita IRV ≥ 50 dos semanas seguidas, o IRV ≥ 70 (rojo) en una sola. **Métricas principales: PR-AUC y MCC** (con brotes raros el AUC se ve alto aunque haya muchas falsas alarmas; la PR-AUC de un modelo sin información es igual a la prevalencia).

| Horizonte | PR-AUC (prevalencia) | MCC (IC 95 %) | Detecta (sensibilidad) | Acierta (precisión) | Rojas que aciertan | Especificidad | AUC | Sin confirmación: detecta / acierta / MCC | Línea base: detecta / acierta |
|---|---|---|---|---|---|---|---|---|---|
| hoy (próximo mes) | 0.312 (2.0%) | 0.351 (0.22–0.46) | 62% | 22% | 29% | 95% | 0.919 | 68% / 19% / 0.338 | 15% / 41% |
| +7 días | 0.339 (1.7%) | 0.339 (0.20–0.46) | 65% | 20% | 24% | 95% | 0.93 | 73% / 18% / 0.342 | 23% / 51% |
| +14 días | 0.287 (1.7%) | 0.313 (0.19–0.41) | 67% | 16% | 20% | 94% | 0.916 | 72% / 14% / 0.301 | 16% / 36% |
| +21 días | 0.265 (1.7%) | 0.293 (0.17–0.39) | 69% | 14% | 19% | 93% | 0.901 | 74% / 13% / 0.283 | 13% / 30% |

**Desglose a +14 días** (con menos de 15 brotes el resultado es poco fiable, marcado con *):

| Grupo | Municipios | Brotes | PR-AUC | MCC | Detecta | Acierta |
|---|---|---|---|---|---|---|
| Campeche | 11 | 42 | 0.259 | 0.387 | 81% | 27% |
| Quintana Roo | 11 | 22 | 0.696 | 0.281 | 86% | 14% |
| Yucatán | 106 | 37 | 0.078 | 0.194 | 40% | 10% |
| intermedio (20–100 mil) | 29 | 57 | 0.356 | 0.277 | 70% | 16% |
| grande (≥ 100 mil hab.) * | 7 | 13 | 0.376 | 0.235 | 69% | 13% |
| pequeño (< 20 mil) | 92 | 31 | 0.169 | 0.357 | 61% | 22% |

**Anticipación:** de 22 inicios de brote en 2025, el modelo emitió alerta 14–21 días antes en 16 (72.7%).

**Pronóstico de casos:** R² de log(casos) a +14 días = 0.723; en Mérida, R² = -0.89. El modelo de casos pronostica el cambio respecto al nivel de las últimas 4 semanas con datos completos, para no repetir la magnitud de la epidemia de 2023.

La *línea base* supone que habrá brote si la última semana con datos completos ya era de brote; sirve para medir cuánto aporta el modelo frente a una regla simple.

**Peso de cada grupo de variables (ganancia, horizonte +14 días):** casos 81.8%, clima 12.0%, estructura 6.2%

**2026 en vivo (+14 días, preliminar):** sensibilidad 54%, precisión 10%, AUC 0.934. Las últimas semanas aún pueden cambiar por notificación tardía.

![Mérida](backtesting_merida.png)

![Península](backtesting_peninsula.png)
