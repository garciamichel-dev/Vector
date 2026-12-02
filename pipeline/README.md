# VigiVector — pipeline de datos y modelo predictivo

Descarga datos abiertos, construye un panel semanal por municipio, entrena el modelo de riesgo
de dengue, mide su desempeño con datos que no vio (backtesting) y publica los JSON que lee la app.

Corre solo en **GitHub Actions** (`.github/workflows/datos.yml`) todos los días a las 05:17 h de
Mérida, y también se puede lanzar a mano desde *Actions → VigiVector — datos y modelo → Run workflow*.

## Fuentes

| Fuente | Qué aporta | Módulo | Clave |
|---|---|---|---|
| INEGI — Marco Geoestadístico (servicio GeoJSON) | Municipios de Campeche, Quintana Roo y Yucatán; AGEB urbanas de Mérida, Kanasín, Umán y Progreso | `fuentes/inegi.py` | No |
| INEGI — Censo 2020 | Población, viviendas sin agua entubada, drenaje, piso de tierra, escolaridad | `fuentes/inegi.py` | No |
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
python -m vigivector descargar          # inegi osm dge power imerg
python -m vigivector modelo             # backtesting → reports/BACKTESTING.md
python -m vigivector predecir           # pronóstico vigente → public/data/v1/
python -m vigivector todo               # todo lo anterior
```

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
- **Colonias (AGEB):** estimación; IRV municipal ajustado ±30 puntos según la vulnerabilidad
  estructural del AGEB frente a su zona. No se puede validar con casos reales, porque la DGE
  publica casos por municipio.

## Validación (backtesting)

Entrenamiento con semanas de 2020 a 2023, calibración con 2024 y **prueba con 2025** (el modelo
nunca vio esos datos). 2026 se reporta como validación en vivo. Resultados en
[`reports/BACKTESTING.md`](reports/BACKTESTING.md) y `reports/metricas.json`, comparados contra
una línea base simple para mostrar cuánto aporta el modelo.

## Salida para la app (`public/data/v1/`)

`meta.json`, `geo/municipios.json`, `geo/colonias.json`, `riesgo/index.json`,
`riesgo/AAAA-MM-DD.json` (valores por municipio y colonia de cada semana) y `series/<id>.json`.
La app los lee con `src/data/StaticDataProvider.ts`; si no existen, vuelve a los datos de demostración.
