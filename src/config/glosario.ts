/**
 * Glosario de términos estadísticos y del modelo que aparecen en el Tablero, el Histórico y Conóceme.
 * Cada término explica qué es, cómo se calcula y cómo leerlo. Se muestra al pasar el ratón,
 * al enfocarlo con el teclado o al tocarlo en el celular (componente <Termino>).
 */

type Txt = { es: string; en: string };

export interface EntradaGlosario {
  titulo: Txt;
  /** Qué es, en lenguaje llano. */
  que: Txt;
  /** Cómo se calcula (opcional). */
  formula?: string | Txt;
  /** Cómo leerlo, qué valor es bueno y en qué influye. */
  lectura: Txt;
}

export const GLOSARIO = {
  n: {
    titulo: { es: "n — Pronósticos evaluados", en: "n — Forecasts scored" },
    que: {
      es: "Número de pronósticos que ya tienen resultado conocido. Cada pronóstico es un municipio, en una fecha de emisión, para un horizonte (hoy, +7, +14 o +21 días).",
      en: "Number of forecasts whose outcome is already known. Each forecast is one municipality, on one issue date, for one horizon (today, +7, +14 or +21 days).",
    },
    lectura: {
      es: "Es el tamaño de la muestra. Con n pequeño (pocas semanas o un solo municipio) los porcentajes cambian mucho con uno o dos casos y conviene no sacar conclusiones.",
      en: "It is the sample size. With a small n (few weeks or a single municipality) percentages swing with one or two cases; avoid drawing conclusions.",
    },
  },
  brotes: {
    titulo: { es: "Brotes reales (positivos)", en: "Actual outbreaks (positives)" },
    que: {
      es: "Pronósticos para los que sí hubo brote: en la ventana evaluada, el municipio alcanzó o superó su umbral de brote según los casos que publicó la Secretaría de Salud.",
      en: "Forecasts for which an outbreak did occur: within the evaluated window the municipality reached or exceeded its outbreak threshold according to Ministry of Health cases.",
    },
    formula: {
      es: "Brote = casos semanales ≥ umbral del municipio\nHoy: alguna de las 4 semanas siguientes · +7/+14/+21 días: la semana objetivo ±1",
      en: "Outbreak = weekly cases ≥ municipal threshold\nToday: any of the next 4 weeks · +7/+14/+21 days: the target week ±1",
    },
    lectura: {
      es: "Es lo que el sistema intenta anticipar. Brotes = VP + FN.",
      en: "This is what the system tries to anticipate. Outbreaks = TP + FN.",
    },
  },
  alertas: {
    titulo: { es: "Alertas", en: "Alerts" },
    que: {
      es: "Pronósticos en los que el sistema avisó riesgo: IRV igual o mayor al nivel elegido en el filtro «Alerta» (50 = naranja o roja; 70 = solo roja).",
      en: "Forecasts where the system warned of risk: IRV at or above the level chosen in the «Alert» filter (50 = orange or red; 70 = red only).",
    },
    formula: { es: "Alertas = VP + FP", en: "Alerts = TP + FP" },
    lectura: {
      es: "Subir el nivel a 70 da menos alertas y más certeras, pero se escapan más brotes.",
      en: "Raising the level to 70 gives fewer, more accurate alerts, but more outbreaks are missed.",
    },
  },
  vp: {
    titulo: { es: "VP — Verdaderos positivos (aciertos)", en: "TP — True positives (hits)" },
    que: {
      es: "Hubo alerta y sí hubo brote. Es el resultado que se busca.",
      en: "There was an alert and an outbreak did occur. This is the desired result.",
    },
    lectura: {
      es: "Entra en el numerador de «Detecta» y de «Acierta».",
      en: "It is the numerator of both «Detects» and «Correct».",
    },
  },
  fp: {
    titulo: { es: "FP — Falsos positivos (falsas alarmas)", en: "FP — False positives (false alarms)" },
    que: {
      es: "Hubo alerta pero no hubo brote.",
      en: "There was an alert but no outbreak.",
    },
    lectura: {
      es: "Cuestan recursos (brigadas que salen sin necesidad) y desgastan la confianza en las alertas. Bajan la «precisión». Parte de ellas pueden ser brotes evitados por las acciones tomadas, algo que los datos no permiten distinguir.",
      en: "They cost resources (crews sent unnecessarily) and erode trust in alerts. They lower «precision». Some may be outbreaks prevented by the actions taken, which the data cannot distinguish.",
    },
  },
  fn: {
    titulo: { es: "FN — Falsos negativos (brotes sin aviso)", en: "FN — False negatives (missed outbreaks)" },
    que: {
      es: "No hubo alerta pero sí hubo brote.",
      en: "There was no alert but an outbreak occurred.",
    },
    lectura: {
      es: "Es el error más grave en salud pública: el brote llegó sin aviso. Bajan la «sensibilidad».",
      en: "The most serious error in public health: the outbreak came unannounced. They lower «sensitivity».",
    },
  },
  vn: {
    titulo: { es: "VN — Verdaderos negativos", en: "TN — True negatives" },
    que: {
      es: "No hubo alerta y tampoco hubo brote.",
      en: "No alert and no outbreak.",
    },
    lectura: {
      es: "Suelen ser la gran mayoría porque los brotes son poco frecuentes; por eso la «exactitud» casi siempre se ve alta y no sirve sola para juzgar el modelo.",
      en: "Usually the vast majority because outbreaks are rare; that is why «accuracy» almost always looks high and is not useful on its own.",
    },
  },
  sensibilidad: {
    titulo: { es: "Detecta — Sensibilidad", en: "Detects — Sensitivity" },
    que: {
      es: "De todos los brotes que ocurrieron, qué porcentaje tuvo alerta a tiempo.",
      en: "Of all outbreaks that occurred, the share that had a timely alert.",
    },
    formula: { es: "Sensibilidad = VP / (VP + FN)", en: "Sensitivity = TP / (TP + FN)" },
    lectura: {
      es: "Más alto es mejor. 60 % significa que 6 de cada 10 brotes fueron anticipados. Sube si se baja el nivel de alerta (más alertas), a costa de más falsas alarmas.",
      en: "Higher is better. 60% means 6 of every 10 outbreaks were anticipated. It rises if the alert level is lowered (more alerts), at the cost of more false alarms.",
    },
  },
  precision: {
    titulo: { es: "Acierta — Precisión (valor predictivo positivo)", en: "Correct — Precision (positive predictive value)" },
    que: {
      es: "De todas las alertas emitidas, qué porcentaje terminó en brote real.",
      en: "Of all alerts issued, the share that ended in an actual outbreak.",
    },
    formula: { es: "Precisión = VP / (VP + FP)", en: "Precision = TP / (TP + FP)" },
    lectura: {
      es: "Más alto es mejor, pero depende de qué tan raros son los brotes: compárela con la prevalencia (lo que acertaría alertar al azar). Si la prevalencia es 3 % y la precisión 16 %, cada alerta es unas 5 veces más probable de ser brote que una semana cualquiera.",
      en: "Higher is better, but it depends on how rare outbreaks are: compare it with prevalence (what random alerting would achieve). If prevalence is 3% and precision 16%, each alert is about 5 times likelier to be an outbreak than any given week.",
    },
  },
  especificidad: {
    titulo: { es: "Especificidad", en: "Specificity" },
    que: {
      es: "De todas las situaciones sin brote, qué porcentaje quedó correctamente sin alerta.",
      en: "Of all no-outbreak situations, the share correctly left without an alert.",
    },
    formula: { es: "Especificidad = VN / (VN + FP)", en: "Specificity = TN / (TN + FP)" },
    lectura: {
      es: "Más alto es mejor. 93 % significa que solo 7 de cada 100 semanas tranquilas recibieron una alerta innecesaria.",
      en: "Higher is better. 93% means only 7 of every 100 quiet weeks received an unnecessary alert.",
    },
  },
  vpn: {
    titulo: { es: "Valor predictivo negativo (VPN)", en: "Negative predictive value (NPV)" },
    que: {
      es: "Cuando el sistema NO alertó, qué porcentaje de veces efectivamente no hubo brote.",
      en: "When the system did NOT alert, how often there was indeed no outbreak.",
    },
    formula: { es: "VPN = VN / (VN + FN)", en: "NPV = TN / (TN + FN)" },
    lectura: {
      es: "Indica cuánto se puede confiar en un municipio en verde o amarillo. Suele ser muy alto porque los brotes son raros.",
      en: "Shows how much a green or yellow municipality can be trusted. Usually very high because outbreaks are rare.",
    },
  },
  auc: {
    titulo: { es: "AUC — Área bajo la curva ROC", en: "AUC — Area under the ROC curve" },
    que: {
      es: "Probabilidad de que, al tomar al azar una situación con brote y otra sin brote, el modelo le haya dado mayor IRV a la que tuvo brote.",
      en: "Probability that, picking at random one outbreak and one non-outbreak situation, the model gave the higher IRV to the outbreak.",
    },
    formula: {
      es: "0.5 = azar · 0.7–0.8 = aceptable · 0.8–0.9 = bueno · > 0.9 = excelente · 1 = perfecto",
      en: "0.5 = chance · 0.7–0.8 = acceptable · 0.8–0.9 = good · > 0.9 = excellent · 1 = perfect",
    },
    lectura: {
      es: "Mide qué tan bien el IRV ordena el riesgo, sin depender del nivel de alerta elegido. Es la métrica más usada para comparar modelos en publicaciones.",
      en: "Measures how well the IRV ranks risk, regardless of the alert level chosen. It is the standard metric for comparing models in publications.",
    },
  },
  prAuc: {
    titulo: { es: "PR-AUC — Área bajo la curva precisión-sensibilidad", en: "PR-AUC — Area under the precision-recall curve" },
    que: {
      es: "Precisión promedio del IRV al recorrer todos los niveles de alerta posibles, de más estricto a más permisivo. Es la métrica principal de VigiVector desde la versión 0.4.",
      en: "Average precision of the IRV across every possible alert level, from strictest to most lenient. VigiVector's main metric since version 0.4.",
    },
    formula: {
      es: "PR-AUC = Σ (Sensibilidadₖ − Sensibilidadₖ₋₁) · Precisiónₖ, recorriendo el IRV de mayor a menor",
      en: "PR-AUC = Σ (Recallₖ − Recallₖ₋₁) · Precisionₖ, sweeping the IRV from high to low",
    },
    lectura: {
      es: "Va de 0 a 1; más alto es mejor. Un modelo sin información obtiene la prevalencia (la proporción de brotes), no 0.5: compárala siempre con ella. Con brotes raros es más exigente que el AUC, que puede verse alto aunque haya muchas falsas alarmas.",
      en: "Ranges 0–1; higher is better. An uninformative model scores the prevalence (share of outbreaks), not 0.5: always compare against it. With rare outbreaks it is stricter than AUC, which can look high despite many false alarms.",
    },
  },
  f1: {
    titulo: { es: "F1", en: "F1" },
    que: {
      es: "Combina en un solo número la sensibilidad y la precisión (media armónica).",
      en: "Combines sensitivity and precision into one number (harmonic mean).",
    },
    formula: {
      es: "F1 = 2 · Precisión · Sensibilidad / (Precisión + Sensibilidad)",
      en: "F1 = 2 · Precision · Sensitivity / (Precision + Sensitivity)",
    },
    lectura: {
      es: "Va de 0 a 1; más alto es mejor. Solo es alto si ambas lo son. Útil para comparar niveles de alerta o versiones del modelo.",
      en: "Ranges 0–1; higher is better. It is high only if both are. Useful to compare alert levels or model versions.",
    },
  },
  mcc: {
    titulo: { es: "MCC — Coeficiente de Matthews", en: "MCC — Matthews correlation coefficient" },
    que: {
      es: "Correlación entre las alertas y los brotes reales usando las cuatro casillas de la matriz de confusión.",
      en: "Correlation between alerts and actual outbreaks using all four confusion-matrix cells.",
    },
    formula: {
      es: "MCC = (VP·VN − FP·FN) / √((VP+FP)(VP+FN)(VN+FP)(VN+FN))",
      en: "MCC = (TP·TN − FP·FN) / √((TP+FP)(TP+FN)(TN+FP)(TN+FN))",
    },
    lectura: {
      es: "Va de −1 a 1: 0 = no mejor que el azar, 1 = perfecto. Es de las métricas más honestas cuando los brotes son raros.",
      en: "Ranges −1 to 1: 0 = no better than chance, 1 = perfect. One of the most honest metrics when outbreaks are rare.",
    },
  },
  exactitud: {
    titulo: { es: "Exactitud", en: "Accuracy" },
    que: {
      es: "Porcentaje total de pronósticos correctos (con o sin alerta).",
      en: "Overall share of correct forecasts (with or without alert).",
    },
    formula: { es: "Exactitud = (VP + VN) / n", en: "Accuracy = (TP + TN) / n" },
    lectura: {
      es: "Engañosa con eventos raros: un sistema que nunca alerta tendría exactitud de ~97 %. Úsela solo junto con sensibilidad y precisión.",
      en: "Misleading with rare events: a system that never alerts would score ~97%. Use it only alongside sensitivity and precision.",
    },
  },
  prevalencia: {
    titulo: { es: "Prevalencia de brote", en: "Outbreak prevalence" },
    que: {
      es: "Porcentaje de pronósticos que terminaron en brote, haya o no alerta.",
      en: "Share of forecasts that ended in an outbreak, with or without an alert.",
    },
    formula: { es: "Prevalencia = Brotes / n", en: "Prevalence = Outbreaks / n" },
    lectura: {
      es: "Es la precisión que tendría alertar al azar. La precisión del modelo debe ser claramente mayor que este valor.",
      en: "It is the precision that random alerting would achieve. Model precision should be clearly above this value.",
    },
  },
  mae: {
    titulo: { es: "MAE — Error absoluto medio de casos", en: "MAE — Mean absolute case error" },
    que: {
      es: "En promedio, cuántos casos por semana se equivocó el pronóstico de casos esperados (de más o de menos).",
      en: "On average, by how many weekly cases the expected-cases forecast was off (over or under).",
    },
    formula: { es: "MAE = promedio( | casos esperados − casos reales | )", en: "MAE = mean( | expected cases − actual cases | )" },
    lectura: {
      es: "Más bajo es mejor y está en casos por semana. Depende del tamaño del municipio: un MAE de 5 es mucho en un pueblo y poco en Mérida.",
      en: "Lower is better, in cases per week. It depends on municipality size: an MAE of 5 is large for a town and small for Mérida.",
    },
  },
  r2log: {
    titulo: { es: "R² log(casos)", en: "R² log(cases)" },
    que: {
      es: "Qué parte de la variación real en el número de casos explica el pronóstico, medido en escala logarítmica para que pesen igual municipios chicos y grandes.",
      en: "How much of the actual variation in case counts the forecast explains, on a log scale so small and large municipalities weigh equally.",
    },
    formula: { es: "R² = 1 − Σ(y − ŷ)² / Σ(y − ȳ)²,  y = log(1 + casos)", en: "R² = 1 − Σ(y − ŷ)² / Σ(y − ȳ)²,  y = log(1 + cases)" },
    lectura: {
      es: "1 = perfecto, 0 = no mejor que usar el promedio, negativo = peor que el promedio.",
      en: "1 = perfect, 0 = no better than using the average, negative = worse than the average.",
    },
  },
  anticipacion: {
    titulo: { es: "Anticipación 14–21 días", en: "Lead time 14–21 days" },
    que: {
      es: "De los brotes que empezaron (semana que alcanza el umbral sin brote en las 2 anteriores), qué porcentaje tuvo alerta entre 14 y 21 días antes.",
      en: "Of the outbreaks that began (week reaching the threshold with no outbreak in the previous 2), the share that had an alert 14–21 days earlier.",
    },
    lectura: {
      es: "Mide el valor práctico: 2–3 semanas es el tiempo que necesitan las brigadas para descacharrizar y fumigar antes del pico.",
      en: "Measures practical value: 2–3 weeks is the time crews need to clear breeding sites and fumigate before the peak.",
    },
  },
  lineaBase: {
    titulo: { es: "Línea base", en: "Baseline" },
    que: {
      es: "Regla simple para comparar: «habrá brote si la última semana con datos completos ya era de brote».",
      en: "A simple rule for comparison: «there will be an outbreak if the last week with complete data was already an outbreak».",
    },
    lectura: {
      es: "El modelo vale la pena si detecta claramente más brotes que la línea base. La línea base suele acertar mucho, pero solo avisa cuando el brote ya empezó.",
      en: "The model is worthwhile if it clearly detects more outbreaks than the baseline. The baseline is often accurate but only warns once the outbreak has started.",
    },
  },
  horizonte: {
    titulo: { es: "Horizonte", en: "Horizon" },
    que: {
      es: "Para cuándo es el pronóstico. «Hoy» evalúa si habrá brote en alguna de las próximas 4 semanas; «+7/+14/+21 días» evalúa la semana que cae en esa fecha (±1 semana).",
      en: "When the forecast is for. «Today» scores whether there will be an outbreak in any of the next 4 weeks; «+7/+14/+21 days» scores the week falling on that date (±1 week).",
    },
    lectura: {
      es: "Entre más lejano, más difícil: normalmente baja la precisión.",
      en: "The further out, the harder: precision usually drops.",
    },
  },
  irv: {
    titulo: { es: "IRV — Índice de Riesgo Vectorial", en: "IRV — Vector Risk Index" },
    que: {
      es: "Puntuación de 0 a 100 que resume la probabilidad de brote que calcula el modelo. 0–24 verde, 25–49 amarillo, 50–69 naranja, 70–100 rojo.",
      en: "0–100 score summarizing the outbreak probability computed by the model. 0–24 green, 25–49 yellow, 50–69 orange, 70–100 red.",
    },
    lectura: {
      es: "Los cortes están calibrados: con IRV ≥ 50 se habría detectado el 80 % de los brotes del año de calibración y con IRV ≥ 70 el 50 %. Sin casos recientes, el IRV no pasa de 49. Desde la versión 0.4 el naranja se confirma: necesita dos semanas seguidas con IRV ≥ 50 (el rojo se emite de inmediato); con una sola semana se muestra amarillo.",
      en: "Cut-offs are calibrated: IRV ≥ 50 would have caught 80% of outbreaks in the calibration year, and IRV ≥ 70, 50%. With no recent cases the IRV is capped at 49. Since version 0.4 orange is confirmed: it needs two consecutive weeks with IRV ≥ 50 (red is issued immediately); with only one week it shows as yellow.",
    },
  },
  umbral: {
    titulo: { es: "Umbral de brote", en: "Outbreak threshold" },
    que: {
      es: "Número de casos semanales a partir del cual se considera brote en cada municipio. Se basa en su propia historia, así que cada municipio tiene el suyo.",
      en: "Weekly case count from which an outbreak is declared in each municipality. It is based on its own history, so each has its own.",
    },
    formula: {
      es: "Umbral = máx( 3 , ⌈percentil 90 de sus casos semanales⌉ )",
      en: "Threshold = max( 3 , ⌈90th percentile of its weekly cases⌉ )",
    },
    lectura: {
      es: "Una semana de brote es una semana inusualmente alta para ese municipio (peor que 9 de cada 10 semanas de su historia).",
      en: "An outbreak week is an unusually high week for that municipality (worse than 9 of every 10 weeks in its history).",
    },
  },
  calibracion: {
    titulo: { es: "Calibración", en: "Calibration" },
    que: {
      es: "Agrupa los pronósticos por rango de IRV y muestra qué porcentaje de cada grupo terminó en brote real.",
      en: "Groups forecasts by IRV range and shows the share of each group that ended in an actual outbreak.",
    },
    lectura: {
      es: "Si el IRV funciona, ese porcentaje sube de izquierda a derecha. Un rango alto con pocos brotes indica que el IRV exagera el riesgo ahí.",
      en: "If the IRV works, the share rises from left to right. A high range with few outbreaks means the IRV overstates risk there.",
    },
  },
  matriz: {
    titulo: { es: "Matriz de confusión", en: "Confusion matrix" },
    que: {
      es: "Tabla de 2 × 2 que cruza lo que dijo el sistema (alerta o no) con lo que pasó (brote o no). De sus cuatro casillas (VP, FP, FN, VN) salen todas las demás métricas.",
      en: "2 × 2 table crossing what the system said (alert or not) with what happened (outbreak or not). All other metrics come from its four cells (TP, FP, FN, TN).",
    },
    lectura: {
      es: "Lo ideal es tener casi todo en la diagonal verde-gris (VP y VN) y poco en FN (brotes sin aviso).",
      en: "Ideally almost everything sits on the green-grey diagonal (TP and TN) with few FN (missed outbreaks).",
    },
  },
  retrospectivo: {
    titulo: { es: "Retrospectivo vs prospectivo", en: "Retrospective vs prospective" },
    que: {
      es: "Retrospectivo: pronósticos simulados semana a semana para años pasados con un modelo entrenado solo con datos anteriores. Prospectivo: pronósticos emitidos en vivo, guardados en GitHub antes de conocerse el resultado.",
      en: "Retrospective: forecasts simulated week by week for past years with a model trained only on earlier data. Prospective: forecasts issued live, stored on GitHub before the outcome was known.",
    },
    lectura: {
      es: "El prospectivo es la evidencia más fuerte para una publicación porque es imposible que el modelo haya «visto» el resultado.",
      en: "Prospective results are the strongest evidence for a publication because the model cannot have «seen» the outcome.",
    },
  },
  definitivo: {
    titulo: { es: "Resultados definitivos", en: "Final outcomes" },
    que: {
      es: "Un resultado es definitivo cuando ya pasaron más de 8 semanas desde la semana evaluada (contadas desde la última semana completa publicada), tiempo en que el conteo de la Secretaría de Salud casi ya no cambia. Antes es provisional: los casos todavía pueden aumentar.",
      en: "An outcome is final once more than 8 weeks have passed since the evaluated week (counted from the last complete published week), when Ministry of Health counts barely change anymore. Before that it is provisional: counts may still rise.",
    },
    lectura: {
      es: "Para reportes formales use solo definitivos; los provisionales tienden a subestimar los brotes recientes.",
      en: "For formal reports use final outcomes only; provisional ones tend to understate recent outbreaks.",
    },
  },
  compClima: {
    titulo: { es: "Componente: clima", en: "Component: weather" },
    que: {
      es: "Cuánto empujan el riesgo la lluvia de las últimas semanas, la temperatura, la humedad y la época del año, según el modelo (contribuciones SHAP de esas variables).",
      en: "How much recent rainfall, temperature, humidity and season push the risk, according to the model (SHAP contributions of those variables).",
    },
    formula: { es: "Componente = 100 / (1 + e^(−Σ contribuciones del grupo))", en: "Component = 100 / (1 + e^(−Σ group contributions))" },
    lectura: {
      es: "50 es neutro. Arriba de 50 el clima aumenta el riesgo (p. ej. lluvias de hace 2–6 semanas que dejaron criaderos); abajo de 50 lo reduce (temporada seca o fresca).",
      en: "50 is neutral. Above 50 weather raises the risk (e.g. rain 2–6 weeks ago that left breeding sites); below 50 it lowers it (dry or cool season).",
    },
  },
  compCasos: {
    titulo: { es: "Componente: casos", en: "Component: cases" },
    que: {
      es: "Cuánto empuja el riesgo la tendencia reciente de casos en el municipio y en sus vecinos (incidencia de hace 2–4 semanas, su tendencia y qué tan cerca está del umbral de brote).",
      en: "How much the recent case trend in the municipality and its neighbors pushes the risk (incidence 2–4 weeks ago, its trend and how close it is to the outbreak threshold).",
    },
    formula: { es: "Componente = 100 / (1 + e^(−Σ contribuciones del grupo))", en: "Component = 100 / (1 + e^(−Σ group contributions))" },
    lectura: {
      es: "50 es neutro. Es el componente que más pesa en el modelo (alrededor de 80 %). Sin casos recientes, el IRV no puede pasar de 49.",
      en: "50 is neutral. It is the heaviest component in the model (around 80%). With no recent cases, the IRV cannot exceed 49.",
    },
  },
  compEstructura: {
    titulo: { es: "Componente: estructura", en: "Component: structure" },
    que: {
      es: "Vulnerabilidad del lugar según el Censo 2020: viviendas sin agua entubada dentro, con tinaco, sin drenaje, con piso de tierra, escolaridad, población y densidad.",
      en: "Local vulnerability from the 2020 Census: homes without piped water inside, with water tanks, without drainage, with dirt floors, schooling, population and density.",
    },
    lectura: {
      es: "50 es neutro. En municipios es el aporte del modelo; en colonias (AGEB) además refleja qué tan vulnerable es la colonia frente al resto de su municipio. No cambia de semana a semana.",
      en: "50 is neutral. For municipalities it is the model's contribution; for neighborhoods (AGEB) it also reflects how vulnerable the neighborhood is relative to the rest of its municipality. It does not change week to week.",
    },
  },
  compReportes: {
    titulo: { es: "Componente: reportes ciudadanos", en: "Component: citizen reports" },
    que: {
      es: "Reservado para el aporte de los reportes de criaderos que envía la población.",
      en: "Reserved for the contribution of breeding-site reports sent by the public.",
    },
    lectura: {
      es: "Por ahora vale 0: los reportes se muestran en el mapa pero todavía no entran al cálculo del IRV.",
      en: "Currently 0: reports are shown on the map but do not yet enter the IRV calculation.",
    },
  },
  canalEndemico: {
    titulo: { es: "Canal endémico", en: "Endemic channel" },
    que: {
      es: "Lo que es «normal» para cada semana del año en un municipio: los cuartiles 1, 2 (mediana) y 3 de sus casos en esa misma semana durante los 5 años anteriores (semanas vecinas incluidas). Es el método que usa la vigilancia epidemiológica en México.",
      en: "What is «normal» for each week of the year in a municipality: the 1st, 2nd (median) and 3rd quartiles of its cases in that same week over the previous 5 years (neighboring weeks included). It is the method used by epidemiological surveillance in Mexico.",
    },
    formula: { es: "Zona de éxito < Q1 ≤ seguridad < Q2 ≤ alarma < Q3 ≤ epidemia", en: "Success < Q1 ≤ safety < Q2 ≤ alarm < Q3 ≤ epidemic" },
    lectura: {
      es: "Como método de alerta («avisar si la última semana conocida supera Q3») sirve de comparación: el modelo debe detectar más brotes y con más anticipación que el canal endémico.",
      en: "As an alert rule («warn if the last known week exceeds Q3») it is a benchmark: the model should detect more outbreaks, earlier, than the endemic channel.",
    },
  },
  brier: {
    titulo: { es: "Puntuación de Brier", en: "Brier score" },
    que: {
      es: "Error cuadrático medio de las probabilidades de brote: compara la probabilidad pronosticada (0 a 1) con lo que pasó (1 hubo brote, 0 no).",
      en: "Mean squared error of the outbreak probabilities: compares the forecast probability (0 to 1) with what happened (1 outbreak, 0 none).",
    },
    formula: { es: "Brier = promedio( (probabilidad − resultado)² )", en: "Brier = mean( (probability − outcome)² )" },
    lectura: {
      es: "Más bajo es mejor (0 = perfecto). Evalúa a la vez si el modelo distingue los brotes y si sus probabilidades son realistas.",
      en: "Lower is better (0 = perfect). It assesses both whether the model separates outbreaks and whether its probabilities are realistic.",
    },
  },
  brierSkill: {
    titulo: { es: "Habilidad de Brier (BSS)", en: "Brier skill score (BSS)" },
    que: {
      es: "Cuánto mejora el modelo frente a pronosticar siempre la proporción histórica de brotes (climatología).",
      en: "How much the model improves over always forecasting the historical outbreak rate (climatology).",
    },
    formula: { es: "BSS = 1 − Brier_modelo / Brier_climatología", en: "BSS = 1 − Brier_model / Brier_climatology" },
    lectura: {
      es: "Mayor que 0 = el modelo aporta información; 0 = igual que la climatología; negativo = peor. Valores de 0.2–0.4 son buenos en pronóstico epidemiológico.",
      en: "Above 0 = the model adds information; 0 = same as climatology; negative = worse. Values of 0.2–0.4 are good in epidemic forecasting.",
    },
  },
  ic95: {
    titulo: { es: "Intervalo de confianza del 95 %", en: "95% confidence interval" },
    que: {
      es: "Rango donde probablemente está el valor real de la métrica, considerando que se evaluó con una muestra finita. Se calcula por bootstrap: se remuestrean municipios completos (porque las semanas de un municipio están relacionadas) cientos de veces.",
      en: "Range that probably contains the true value of the metric, given a finite evaluation sample. Computed by bootstrap: whole municipalities are resampled (because a municipality's weeks are related) hundreds of times.",
    },
    lectura: {
      es: "Un intervalo ancho indica incertidumbre (pocos brotes o pocos municipios). Dos variantes cuyos intervalos se traslapan mucho no son claramente distintas.",
      en: "A wide interval means uncertainty (few outbreaks or municipalities). Two variants whose intervals overlap heavily are not clearly different.",
    },
  },
  curvaConfiabilidad: {
    titulo: { es: "Curva de confiabilidad", en: "Reliability curve" },
    que: {
      es: "Agrupa los pronósticos en 10 grupos según su probabilidad y compara la probabilidad promedio con la frecuencia real de brotes de cada grupo.",
      en: "Groups forecasts into 10 bins by probability and compares the average probability with the actual outbreak frequency in each bin.",
    },
    lectura: {
      es: "Si los puntos caen sobre la diagonal, las probabilidades son confiables (de los días con 20 %, hubo brote en ~20 %). Por encima: el modelo subestima; por debajo: sobreestima.",
      en: "Points on the diagonal mean reliable probabilities (of the days at 20%, ~20% had an outbreak). Above: the model underestimates; below: it overestimates.",
    },
  },
  tiempoReal: {
    titulo: { es: "Datos en tiempo real y nowcasting", en: "Real-time data and nowcasting" },
    que: {
      es: "Los casos de las semanas recientes siguen llegando durante semanas. El modelo usa lo que la Secretaría de Salud había publicado ese día y lo corrige dividiendo entre la fracción que normalmente ya está registrada (curva de retraso, estimada con años anteriores).",
      en: "Cases for recent weeks keep arriving for weeks. The model uses what the Ministry of Health had published that day and corrects it by dividing by the fraction usually already reported (delay curve, estimated from previous years).",
    },
    formula: { es: "casos corregidos = casos publicados ÷ fracción registrada(retraso)", en: "corrected cases = published cases ÷ reported fraction(delay)" },
    lectura: {
      es: "Permite usar la semana anterior (antes se descartaba) y evaluar el modelo con datos tan incompletos como los reales, sin ventajas.",
      en: "Allows using last week (previously discarded) and evaluating the model with data as incomplete as in reality, without advantages.",
    },
  },
  fpAccion: {
    titulo: { es: "Falsas alarmas con acción de brigada", en: "False alarms with crew action" },
    que: {
      es: "Alertas que no terminaron en brote pero en las que se registró alguna acción de brigada (descacharrización, nebulización…) durante la ventana del pronóstico.",
      en: "Alerts that did not become outbreaks but where a crew action (container removal, fogging…) was recorded during the forecast window.",
    },
    lectura: {
      es: "Algunas pueden ser brotes evitados por la intervención; los datos no permiten saberlo con certeza, pero conviene reportarlas aparte.",
      en: "Some may be outbreaks prevented by the intervention; the data cannot tell for sure, but they should be reported separately.",
    },
  },
} satisfies Record<string, EntradaGlosario>;

export type ClaveGlosario = keyof typeof GLOSARIO;
