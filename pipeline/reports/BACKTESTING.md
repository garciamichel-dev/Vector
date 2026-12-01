# VigiVector — Backtesting 2025

Generado: 2026-12-01T23:54:21. Región de entrenamiento: Península de Yucatán (130 municipios).
Entrenamiento: semanas de 2020 a 2023; calibración: 2024; prueba: 2025 (datos que el modelo nunca vio).

**Brote** = semana en que un municipio alcanza al menos max(3, percentil 90 de sus casos semanales históricos). **Alerta** = IRV ≥ 50. Las variables de casos usan rezago de 2 semanas para simular el retraso real de notificación.

| Horizonte | Sensibilidad | Especificidad | Precisión | AUC | R² log(casos) | Línea base: sensibilidad / precisión |
|---|---|---|---|---|---|---|
| hoy | 81% | 93% | 8% | 0.96 | 0.741 | 38% / 38% |
| +7 días | 74% | 91% | 6% | 0.915 | 0.707 | 29% / 28% |
| +14 días | 78% | 88% | 5% | 0.915 | 0.626 | 14% / 14% |
| +21 días | 80% | 82% | 3% | 0.895 | 0.64 | 14% / 13% |

**Anticipación:** de 22 inicios de brote en 2025, el modelo emitió alerta 14–21 días antes en 19 (86.4%).

La *línea base* supone que habrá brote si la última semana con datos completos ya era de brote; sirve para medir cuánto aporta el modelo frente a una regla simple.

**Peso de cada grupo de variables (ganancia, horizonte +14 días):** casos 84.1%, clima 11.0%, estructura 5.0%

**2026 en vivo (+14 días, preliminar):** sensibilidad 79%, precisión 4%, AUC 0.926. Las últimas semanas aún pueden cambiar por notificación tardía.

![Mérida](backtesting_merida.png)

![Península](backtesting_peninsula.png)
