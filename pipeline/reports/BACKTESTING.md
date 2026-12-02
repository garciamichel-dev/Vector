# VigiVector — Backtesting 2025

Generado: 2026-12-02T21:45:44. Región de entrenamiento: Península de Yucatán (130 municipios).
Entrenamiento: semanas de 2020 a 2023; calibración: 2024; prueba: 2025 (datos que el modelo nunca vio).

**Brote** = semana en que un municipio alcanza al menos max(3, percentil 90 de sus casos semanales históricos). **Alerta** = IRV ≥ 50 (naranja); **roja** = IRV ≥ 70. Sin casos en las 4 semanas con datos más recientes no se emite alerta (máximo amarillo). Las variables de casos usan rezago de 2 semanas para simular el retraso real de notificación.

**Qué cuenta como acierto:** *hoy* = brote en algún momento del próximo mes (7 a 28 días); *+7, +14 y +21 días* = brote en esa semana con tolerancia de ±7 días.

| Horizonte | Brotes detectados (naranja) | Alertas naranja que aciertan | Brotes detectados (roja) | Alertas rojas que aciertan | Especificidad | AUC | Línea base: detecta / acierta |
|---|---|---|---|---|---|---|---|
| hoy (próximo mes) | 62% | 17% | 35% | 22% | 94% | 0.899 | 14% / 39% |
| +7 días | 70% | 15% | 34% | 19% | 93% | 0.923 | 22% / 48% |
| +14 días | 67% | 12% | 40% | 18% | 92% | 0.898 | 16% / 33% |
| +21 días | 69% | 12% | 48% | 16% | 91% | 0.889 | 11% / 22% |

**Anticipación:** de 22 inicios de brote en 2025, el modelo emitió alerta 14–21 días antes en 16 (72.7%).

**Pronóstico de casos:** R² de log(casos) a +14 días = 0.745; en Mérida, R² = -0.169. El modelo de casos pronostica el cambio respecto al nivel de las últimas 4 semanas con datos completos, para no repetir la magnitud de la epidemia de 2023.

La *línea base* supone que habrá brote si la última semana con datos completos ya era de brote; sirve para medir cuánto aporta el modelo frente a una regla simple.

**Peso de cada grupo de variables (ganancia, horizonte +14 días):** casos 81.4%, clima 12.3%, estructura 6.2%

**2026 en vivo (+14 días, preliminar):** sensibilidad 69%, precisión 9%, AUC 0.928. Las últimas semanas aún pueden cambiar por notificación tardía.

![Mérida](backtesting_merida.png)

![Península](backtesting_peninsula.png)
