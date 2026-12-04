# VigiVector 0.3 — Análisis de falsas alarmas

Datos: `pipeline/reports/v030/falsos_positivos_2025_h14.csv` (cada falsa alarma de 0.2 con su causa),
`auditoria.json` y `causas_falsas_2025_h14.json` (0.2 frente a 0.3 con las mismas reglas).

## 1. Cómo se clasificó cada falsa alarma

Una falsa alarma es una semana con alerta (IRV ≥ 50) sin brote en la ventana del horizonte. Se asigna la primera
causa que aplica:

| Causa | Regla | Qué significa |
|---|---|---|
| desfase temporal | hubo brote 1–3 semanas antes o después de la ventana | acierto "casi" en el tiempo |
| cola de brote | el municipio tuvo brote en t-4..t-1 y ya bajó | el modelo sigue la inercia |
| casi brote | los casos de la ventana llegaron a ≥ 60 % del umbral | problema de umbral más que de predicción |
| sobreestimación del nowcast | los casos corregidos de t-1 fueron > 1.5 × (+2) los definitivos | error de corrección por retraso |
| aumento estacional | subieron los casos (≥ 2) frente a las 4 semanas previas sin llegar al umbral | temporada de lluvias |
| sin actividad | menos de 2 casos en la ventana | falsa alarma "pura" |

## 2. Modelo 0.2 en 2025 (+14 días): 432 falsas alarmas de 505 alertas

| Causa | Falsas | % |
|---|---:|---:|
| Sin actividad | 201 | 46.5 |
| Desfase temporal | 82 | 19.0 |
| Aumento estacional | 81 | 18.8 |
| Sobreestimación del nowcast | 32 | 7.4 |
| Casi brote | 22 | 5.1 |
| Cola de brote | 14 | 3.2 |

Otros horizontes, misma estructura: "sin actividad" 42–48 %, desfase 16–23 %, aumento estacional 16–22 %.

**Concentración.** 50 municipios tuvieron falsas alarmas; **12 explican la mitad**. Los que más:

| Municipio | Falsas | Alertas | Semanas con brote en 2025 | Umbral (casos/sem.) | Patrón |
|---|---:|---:|---:|---:|---|
| Isla Mujeres (Q. Roo) | 36 | 36 | 0 | 4 | 1 caso aislado con alerta, 13 aumentos estacionales |
| Benito Juárez (Q. Roo) | 23 | 23 | 0 | 240 | 35–46 casos/semana nunca llegan al umbral de 240 (fijado por 2023); 13 por nowcast |
| Chemax (Yuc.) | 23 | 25 | 3 | 3 | casi siempre 0–1 casos |
| Palizada (Camp.) | 19 | 31 | 14 | 3 | 14 de 19 son brotes desfasados en el tiempo |
| Umán (Yuc.) | 19 | 19 | 0 | 9 | aumentos estacionales |
| Tenabo (Camp.) | 17 | 17 | 0 | 3 | sin actividad |
| Cozumel (Q. Roo) | 16 | 33 | 19 | 6 | 13 de 16 son desfases |
| Motul (Yuc.) | 15 | 18 | 6 | 4 | mixto |
| Bacalar (Q. Roo) | 15 | 15 | 0 | 7 | aumento estacional y casi brote |
| Carmen (Camp.) | 14 | 14 | 0 | 46 | aumentos estacionales sin llegar al umbral |

**Por estado (falsas por cada 100 municipio-semanas):** Quintana Roo 28.4, Campeche 21.9, Yucatán 3.5.
Yucatán tiene muchos municipios pequeños sin casos; Quintana Roo y Campeche tienen pocos municipios con mucha actividad.

**Por tipo de municipio (precisión de las alertas):** rural 17 %, intermedio 15 %, turístico 14 %, urbano 12 %.
Las ciudades (≥ 100 mil hab.) tienen la tasa más alta de falsas alarmas (23 por 100) porque sus umbrales quedaron
muy altos después de 2023.

**Por temporada:** 63 % de las falsas alarmas ocurrieron en julio–septiembre (semanas epidemiológicas 28–38),
cuando suben los casos en toda la península; 5 % en enero–marzo.

**Umbral mínimo:** 40 % de las falsas alarmas están en municipios con umbral 3 (pocos casos históricos), donde un
brote es raro y un par de casos dispara el riesgo relativo.

## 3. ¿Errores de predicción o de definición?

- **~27 % no son errores del modelo en sentido estricto:** desfase temporal (19 %), casi brote (5 %) y cola de
  brote (3 %). La etiqueta de ventana ±7 días y el umbral fijo convierten predicciones razonables en "falsas".
- **El umbral P90 hace que la definición cambie entre municipios y años** (hallazgo H3 de la auditoría): en
  ciudades como Benito Juárez o Carmen, semanas con decenas de casos no cuentan como brote porque 2023 subió el
  umbral; en municipios con umbral 3, un par de casos sí. Esto produce falsas alarmas "por definición".
- **~47 % sí son errores del modelo** (alerta sin actividad), sobre todo por el arrastre de vecinos y de la
  temporada: las variables de vecinos explican 29 % de la ganancia del modelo 0.2.
- **7 % por nowcast:** la corrección por retraso sobreestima la semana t-1 en ~2.4 % de las semanas (sesgo +0.38
  casos); en Benito Juárez explica 13 falsas alarmas.

## 4. Qué cambió con 0.3 (2025, +14 días, mismas filas)

| Causa | 0.2 re-entrenado | 0.3 |
|---|---:|---:|
| Sin actividad | 214 | 15 |
| Aumento estacional | 90 | 3 |
| Desfase temporal | 83 | 44 |
| Sobreestimación del nowcast | 32 | 2 |
| Casi brote | 25 | 2 |
| Cola de brote | 14 | 20 |
| **Total** | **458** | **86** (−81 %) |

- 0.3 elimina casi todas las falsas alarmas "puras" y estacionales: **74 % de sus falsas alarmas restantes son
  brotes reales desfasados en el tiempo o colas de brote.**
- Las falsas alarmas por 100 municipio-semanas bajan de 7.6 a 1.4 (IC 95 % de la diferencia: −8.5 a −4.2).
- **El costo:** 0.3 emite 122 alertas en vez de 530 y detecta 36 de 101 semanas de brote en vez de 72. La pérdida
  de sensibilidad se concentra en Yucatán (de 46 % a 8 %) y Campeche (de 86 % a 36 %); en Quintana Roo se mantiene
  (86 % → 82 %) con precisión de 11 % → 45 %.
- Municipios con más falsas alarmas en 0.3: Cozumel (17, casi todas desfases de un brote largo), Motul (8),
  Calkiní, Palizada y Champotón (7 cada uno).

## 5. Conclusiones operativas

1. La mitad de las falsas alarmas de 0.2 son alertas sin actividad en municipios pequeños durante la temporada de
   lluvias. Un modelo menos dependiente de vecinos y clima (0.3) las reduce, pero también pierde brotes.
2. Una parte importante es de **definición**, no de predicción. Para el uso operativo conviene reportar el
   resultado con la "ventana ampliada" (±3 semanas) además de la ventana estricta, y revisar el umbral de las
   ciudades fijado por la epidemia de 2023 (ver `V030_MODEL_CARD.md`, recomendaciones).
3. Para reducir falsas alarmas sin perder sensibilidad, el umbral de alerta debe elegirse con un año de
   calibración parecido al que se va a predecir, o fijarse como **presupuesto de alertas** (p. ej. 5 por cada 100
   municipio-semanas), que es estable aunque cambie la proporción de brotes (ver informe ejecutivo).
