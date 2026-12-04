# VigiVector 0.3 — Resultados ejecutivos

**Dictamen: mejora parcial.** El modelo 0.3 reduce las falsas alarmas en 81 %, duplica la precisión y está mejor
calibrado, pero en la prueba 2025 detectó la mitad de brotes que 0.2 y su capacidad de ordenar riesgos no es
estadísticamente mejor. **El modelo 0.2 sigue siendo el de producción.** 0.3 queda como candidato para una
validación prospectiva en modo sombra.

## 1. ¿Qué tan bueno era realmente el modelo 0.2?

Las cifras publicadas son correctas: las reproduje exactamente. A +14 días en 2025: sensibilidad 72.3 %
(IC 95 % 56–84 %), precisión 14.5 % (7–22 %), especificidad 92.7 %, AUC 0.916 (0.86–0.96), MCC 0.301.
Ordena bien los municipios por riesgo (AUC > 0.9 en todos los horizontes y en 2026), pero por cada brote acertado
emite unas 6 falsas alarmas, y anticipó 77 % de los inicios de brote con 14–21 días de antelación.

## 2. ¿Cuáles eran sus principales problemas?

1. **Falsas alarmas sin actividad** (47 %): alertas en municipios pequeños en temporada de lluvias, arrastradas
   por la incidencia de los vecinos y la estación.
2. **Definición de brote inestable:** el umbral P90 depende de la historia; tras la epidemia de 2023 las ciudades
   necesitan cientos de casos para "tener brote" (Benito Juárez: 240/semana) y los municipios pequeños solo 3.
   La proporción de brotes va de 1.7 % a 37 % según el año, y eso impide trasladar umbrales de un año a otro.
3. **27 % de las falsas alarmas son casi-aciertos** (brote desfasado 1–3 semanas, casi brote o cola de brote).
4. Probabilidades sobreestimadas en las semanas de mayor riesgo (curva de calibración por debajo de la diagonal).
5. Detalles de partición que permitían que pocas etiquetas cruzaran de año (sin efecto en las conclusiones).

## 3. ¿Qué cambios se implementaron?

En la rama `feat/v0.3-predictive-improvement`, sin tocar producción (`pipeline/vigivector/v030/`):

- Validación temporal progresiva con embargo, registro reproducible de cada experimento (JSON y CSV con commit,
  huella de datos, semilla, variables, hiperparámetros, umbrales, métricas y tiempo) y pre-registro del protocolo.
- Cuatro definiciones de brote (vigente, umbral histórico móvil, canal endémico, anomalía sostenida tipo Farrington).
- 27 variables nuevas sin información futura (ventanas de 2–8 semanas, pendiente, persistencia, desviación
  histórica, semanas desde el último brote, nowcast de la semana actual, vecinos ponderados y estado, clima
  acumulado 7–30 días con rezagos de 1–8 semanas, anomalías, sequía→lluvia, interacciones).
- Nowcasting con curva de retraso sin tope (corrige el exceso de casos probables) y comparación con lo publicado
  sin corregir y con la base definitiva.
- Siete algoritmos y dos ensambles; calibración isotónica y de Platt; cinco estrategias de umbral; IC por
  municipios y por bloques de 4 semanas; comparación pareada; análisis de falsas alarmas; 12 pruebas nuevas.

## 4. ¿Qué experimentos se ejecutaron?

59 configuraciones en los pliegues de desarrollo 2022–2024 y una sola evaluación final en 2025 (más 2026
prospectivo). Detalle en `V030_EXPERIMENTOS_PREDICTIVOS.md`.

## 5. ¿Cuánto mejoraron las métricas?

| +14 días, 2025 | 0.2 | 0.3 | Diferencia (IC 95 %, por municipios) |
|---|---:|---:|---|
| Precisión | 13.6 % | 29.5 % | +15.9 pts (+3.9 a +25.0) |
| Falsas alarmas | 458 | 86 | −81 % (−6.2 por 100 municipio-semanas; −8.5 a −4.2) |
| Especificidad | 92.3 % | 98.6 % | +6.3 pts |
| ECE (error de calibración) | 0.0103 | 0.0045 | −56 % |
| MCC | 0.288 | 0.312 | +0.024 (−0.115 a +0.150), no significativo |
| PR-AUC | 0.248 | 0.262 | +0.013 (−0.055 a +0.082), no significativo |
| AUC | 0.914 | 0.919 | +0.005 (−0.029 a +0.042), no significativo |

Mismo patrón en +7 días (precisión 17 % → 36 %), +21 días (13 % → 21 %) y 28 días (16 % → 30 %).
En 2026 (preliminar) la mejora es más clara: PR-AUC 0.096 → 0.242, AUC 0.928 → 0.958, precisión 5.9 % → 11.6 %
con sensibilidad 63 % (0.2: 72 %).

## 6. ¿Qué métricas empeoraron?

- **Sensibilidad:** 71 % → 36 % a +14 días (IC de la diferencia −55 a −19 pts). Es el problema principal.
- **Anticipación:** inicios de brote alertados con 14–21 días: 77 % → 36 %.
- **A igual sensibilidad (70 %)** 0.3 es menos preciso que 0.2 en 2025 (10 % frente a 17 %): la ganancia de
  precisión viene sobre todo de un umbral más exigente, no de ordenar mejor.
- Pérdida concentrada en Yucatán (46 % → 8 % de brotes detectados) y Campeche (86 % → 36 %).

## 7. ¿Cuál es el mejor modelo obtenido?

Ensamble de binomial negativa + regresión logística + GAM, calibrado con Platt, con 23 variables (las de casos
y estructura de 0.2, sin clima, más desviación histórica, semanas desde el último brote y nowcast de la semana
actual). En desarrollo duplicó la PR-AUC de 0.2 (0.34 → 0.66) en los tres pliegues; en 2025 la ventaja de
ordenamiento se redujo a +0.013.

## 8. ¿Cuál es la mejora en precisión y reducción de falsas alarmas?

Precisión de 13.6 % a 29.5 % y falsas alarmas de 458 a 86 en 2025 (+14 días). Las falsas alarmas restantes son
casi todas brotes reales desfasados en el tiempo o colas de brote; las alertas "sin actividad" bajaron de 214 a 15.

## 9. ¿Se conservó la capacidad de detectar brotes?

**No con el umbral pre-registrado.** El umbral elegido en 2024 (año con 5.6 % de brotes) para tener 70 % de
sensibilidad dio 36 % en 2025 (1.7 % de brotes). En 2026, calibrado con 2025, sí se conservó (63 %).
Con un presupuesto fijo de alertas, 0.3 detecta en 2025 lo mismo o algo menos que 0.2 (5 alertas por 100: 54 %
frente a 55 %) y en 2026 bastante más (65 % frente a 50 %).

## 10. ¿La nueva versión está lista para producción?

**No.** No cumple el criterio pre-registrado (sensibilidad ≥ 65 % y mejora de MCC con IC que excluya 0).
Recomendación: mantener 0.2; correr 0.3 en **modo sombra** durante la temporada 2027 con un umbral pre-registrado
por presupuesto de alertas (p. ej. 5 por cada 100 municipio-semanas, que en 2025–2026 equivale a ~55–65 % de
sensibilidad) y comparar ambas prospectivamente antes de decidir. Mientras tanto, **sí es recomendable adoptar
en 0.2 la partición con embargo** y documentar las ventanas de las etiquetas.

## 11. ¿Qué limitaciones siguen sin resolverse?

1. Solo seis años de datos, con una epidemia excepcional (2023): pocos años para aprender y para validar.
2. La definición de brote (P90 dependiente de la historia) mezcla regímenes; conviene acordar con los servicios
   de salud una definición estable (p. ej. canal endémico oficial o tasa por 100 mil con umbral fijo).
3. Sin datos entomológicos, de movilidad ni de hospitalización en el modelo; el módulo de brigadas existe pero no
   tiene registros (requiere el secreto `FIREBASE_SERVICE_ACCOUNT` y uso operativo).
4. Riesgo por colonia no validado (no hay casos por AGEB).
5. El papel del clima no está resuelto: empeoró los pliegues de desarrollo, pero quitarlo empeoró al XGBoost en 2025.

## Próximos pasos que requieren colaboración externa

- Casos por AGEB y semana (anonimizados) de los servicios estatales de salud, para validar el riesgo por colonia.
- Registros entomológicos (ovitrampas, índices larvarios) de los programas estatales de vectores.
- Hospitalizaciones y positividad por laboratorio (están en la base de la DGE; falta integrarlas y evaluarlas).
- Un piloto operativo en 2–3 jurisdicciones sanitarias con registro de acciones, para medir utilidad real.
