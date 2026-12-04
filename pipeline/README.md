# VigiVector — pipeline de datos y modelo predictivo

Descarga datos abiertos, construye un panel semanal por municipio, entrena el modelo de riesgo
de dengue, mide su desempeño con datos que no vio (backtesting) y publica los JSON que lee la app.

Corre solo en **GitHub Actions** (`.github/workflows/datos.yml`) todos los días a las 05:17 h de
Mérida, y también se puede lanzar a mano desde *Actions → VigiVector — datos y modelo → Run workflow*.

## Fuentes

| Fuente | Qué aporta | Módulo | Clave |
|---|---|---|---|
| INEGI — Marco Geoestadístico (servicio GeoJSON) | Municipios y AGEB urbanas y rurales de Campeche, Quintana Roo y Yucatán (~3,900 AGEB) | `fuentes/inegi.py` | No |
| INEGI — Censo 2020 | Población, agua entubada, drenaje, piso de tierra y escolaridad por municipio, por AGEB urbana y (sumando localidades) por AGEB rural | `fuentes/inegi.py` | No |
| Secretaría de Salud — DGE, datos abiertos de dengue | Casos por municipio de residencia y semana epidemiológica (sin descartados) | `fuentes/dge.py` | No |
| NASA POWER | Temperatura, humedad y lluvia diarias | `fuentes/power.py` | No |
| NASA GPM IMERG (GES DISC, OPeNDAP) | Lluvia satelital diaria (~10 km) | `fuentes/imerg.py` | **Earthdata** |
| OpenStreetMap (Overpass) | Escuelas, clínicas y nombres de colonias | `fuentes/osm.py` | No |

Secretos del repositorio (Settings → Secrets and variables → Actions): `EARTHDATA_USER`, `EARTHDATA_PASS`.
En el perfil de Earthdata debe estar autorizada la aplicación **NASA GESDISC DATA ARCHIVE**.

## Etapas

```bash
cd pipeline
pip install -r requirements.txt
python -m vigivector descargar          # inegi osm dge dge_cortes power imerg app
python -m vigivector modelo             # backtesting → reports/BACKTESTING.md
python -m vigivector predecir           # pronóstico vigente → public/data/v1/
python -m vigivector todo               # corrida semanal: todo lo anterior, reentrenando el modelo
python -m vigivector diario             # corrida diaria ligera: datos y pronóstico con el modelo de la semana
python -m vigivector modis osm_hospedaje serotipos   # fuentes experimentales (fuera de «todo» desde la 0.4)
```

**Archivo (0.4):** los mapas por colonia que salen de la línea de tiempo (9 semanas) y las descargas grandes del
histórico se publican en GitHub Releases, no en Git (`vigivector/archivo.py`, `docs/ARCHIVO.md`).

**Cadencia (0.4):** el viernes a las 11:47 de Mérida corre `todo` (la DGE publica su corte casi siempre los
jueves) y reentrena; a las 05:17 y 17:47 corre `diario`, que reutiliza el modelo guardado en la caché
(`.cache/modelos_vigentes.pkl`) y lo reentrena solo si tiene más de 8 días o cambió la versión del modelo.

Cada etapa es independiente: si una fuente falla, las demás continúan y el estado queda en
`data/processed/estado_fuentes.json` (de ahí sale el panel "Fuentes de datos" de la app).

## Modelo

- **Unidad:** municipio × semana epidemiológica (domingo a sábado).
- **Brote:** semana con casos ≥ max(3, percentil 90 histórico del municipio).
- **Variables:** casos con 2 semanas de rezago (retraso real de notificación), casos de municipios
  vecinos, lluvia acumulada (0–2, 2–6 y 6–10 semanas atrás), temperatura, días en rango térmico
  favorable (25–32 °C), humedad, estacionalidad y condiciones de vivienda del Censo.
- **Qué pronostica:** *hoy* = ¿habrá brote en el próximo mes (7 a 28 días)?; *+7, +14 y +21 días* =
  ¿habrá brote alrededor de esa semana (±7 días)? Calificar con una ventana, en lugar de la semana
  exacta, reduce las falsas alarmas a una cuarta parte.
- **Modelos:** XGBoost por horizonte para la probabilidad de brote, y otro para el cambio de casos
  respecto al nivel de las últimas 4 semanas (así no repite la magnitud de la epidemia de 2023).
- **IRV (0–100):** escala anclada al año de calibración: IRV 25/50/70 son los umbrales que detectan
  95/80/50 % de los brotes. Si un municipio no tuvo casos en las 4 semanas con datos completos, su
  IRV se limita a 49 (amarillo): no se emiten alertas sin casos recientes.
- Los "componentes" que muestra la app son la contribución de cada grupo de variables (clima,
  casos, estructura) al pronóstico.
- **Colonias (AGEB urbanas y rurales de toda la Península):** estimación; IRV municipal ajustado
  ±30 puntos según la vulnerabilidad estructural del AGEB frente a las demás de su municipio. No se
  puede validar con casos reales, porque la DGE publica casos por municipio.

## Validación (backtesting)

Entrenamiento con semanas de 2020 a 2023, calibración con 2024 y **prueba con 2025** (el modelo
nunca vio esos datos). 2026 se reporta como validación en vivo. Resultados en
[`reports/BACKTESTING.md`](reports/BACKTESTING.md) y `reports/metricas.json`, comparados contra
una línea base simple para mostrar cuánto aporta el modelo.

## Salida para la app (`public/data/v1/`)

`meta.json`, `geo/municipios.json`, `geo/colonias/<municipio>.json`, `geo/indice.json` (buscador),
`geo/infraestructura.json` (escuelas y clínicas), `riesgo/index.json`,
`riesgo/AAAA-MM-DD/municipios.json`, `riesgo/AAAA-MM-DD/colonias/<municipio>.json` y
`series/<municipio>.json`. La app carga las colonias solo de los municipios que se ven en pantalla.

**Historial congelado:** cada semana se recalcula solo mientras es la vigente; las semanas pasadas
conservan lo que se pronosticó en su momento. `VV_RECALCULAR_HISTORIAL=1` las regenera.
La app los lee con `src/data/StaticDataProvider.ts`; si no existen, vuelve a los datos de demostración.

## Histórico Predicción vs Real (`historico.py`)

Cada corrida guarda en `pipeline/historico/` (solo se agregan archivos; la fecha del commit en
GitHub certifica cuándo se emitió cada pronóstico):

- `prospectivo/municipios/AAAA/AAAA-MM-DD.csv.gz` y `prospectivo/colonias/…`: lo que el sistema
  pronosticó ese día (130 municipios y ~3,950 AGEB × 4 horizontes).
- `retrospectivo/municipios_AAAA.csv.gz`: pronósticos simulados semana a semana desde 2022 con
  origen móvil (modelo entrenado con años previos y calibrado con el año anterior al pronosticado).
  Se regeneran solo si cambia la versión del modelo.
- `observados/corte_AAAA-MM-DD.csv.gz`: casos tal como los publicó la DGE en cada corte.

La etapa `historico` compara cada pronóstico con los casos reales más recientes y publica en
`public/data/v1/historico/` los datos del panel "Predicción vs Real" del Tablero y las descargas
para análisis científico (con `DICCIONARIO.md`).

## Versión 0.3 experimental (`vigivector/v030/`)

Marco de auditoría y experimentación que **no cambia la producción** (el pipeline sigue usando 0.2). Reconstruye
variables y etiquetas con validación temporal progresiva y embargo, compara definiciones de brote, variables,
nowcasting, algoritmos, calibración y umbrales, y registra cada experimento en `reports/v030/`.

```bash
pip install -r requirements-v030.txt
PYTHONPATH=. python -m vigivector.v030 auditoria    # reproduce 0.2 y analiza falsas alarmas
PYTHONPATH=. python -m vigivector.v030 desarrollo   # pliegues 2022–2024 → reports/v030/seleccion.json
PYTHONPATH=. python -m vigivector.v030 final        # evaluación única 2025 + prospectiva 2026
```

Protocolo: `reports/v030/PREREGISTRO.md`. Resultados y dictamen: `docs/V030_RESULTADOS_EJECUTIVOS.md`.

## Versión 0.4 (`vigivector/v040/`)

Experimentos pre-registrados sobre reglas de alerta (presupuesto semanal, precisión mínima, confirmación, umbral
por estrato), calibración (Platt, beta, ventanas, pesos por recencia), bandas para el pronóstico de casos y
curvas de decisión, más el análisis de nowcasting del artículo. Solo pasa a producción lo que cumple el criterio
fijado antes de correr (en esta versión: el naranja confirmado).

```bash
pip install -r requirements-v030.txt
PYTHONPATH=. python -m vigivector.v040            # generar predicciones + evaluar (≈ 3 min)
PYTHONPATH=. python -m vigivector.v040.articulo   # tablas y figuras del borrador del artículo
```

Protocolo: `reports/v040/PREREGISTRO.md`. Resultados: `docs/V040_RESULTADOS.md`; borrador del artículo:
`docs/ARTICULO_BORRADOR.md`.
