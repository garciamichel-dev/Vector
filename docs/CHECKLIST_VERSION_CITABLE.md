# Checklist para congelar la versión citable (DOI en Zenodo)

Revisión de coherencia hecha el 4 de diciembre de 2026 en `feat/v0.4-plan-mejoras`. La creación del *release* y
la conexión con Zenodo son pasos tuyos (desde esta sesión no se pueden crear releases).

## 1. Coherencia entre documentos (revisado)

| Punto | Estado |
|---|---|
| Versión: `src/version.ts`, `CITATION.cff`, `.zenodo.json`, `cita.json`, `pipeline/vigivector/__init__.py` | 0.4.0 en todos |
| Resumen de `CITATION.cff` y `.zenodo.json` | Actualizado: sin MODIS (fuera de producción) y con la capa de colonias como priorización estructural |
| Autores y ORCID | Iguales en `CITATION.cff`, `.zenodo.json` y `publicacion_default.json` (2 autores, UADY) |
| Licencias | Apache-2.0 (código, `LICENSE`) y CC BY 4.0 (datos, `DATA_LICENSE.md`); coinciden en los metadatos |
| Regla de alerta (naranja confirmado) | Igual en `modelo.py`, `MODEL_CARD.md`, `TRIPOD_AI.md`, Conóceme, glosario y borrador del artículo |
| Métricas principales (PR-AUC y MCC) | Igual en `metricas.json`, `BACKTESTING.md`, Histórico, Conóceme, `MODEL_CARD.md`, `TRIPOD_AI.md` |
| Cifras del borrador del artículo | Cada una remite a su archivo (`metricas.json`, `reports/v040/*.json`, `articulo/*.csv`) |
| Cadencia (semanal + diaria) | Igual en `datos.yml`, `pipeline/README.md`, `MODEL_CARD.md` y Conóceme |
| Fuentes (sin MODIS, hospedajes ni serotipos en producción) | Igual en `__main__.py`, `MODEL_CARD.md`, Conóceme |
| Metodología publicada = `pipeline/reports` | Sincronizada; la prueba `test_metodologia_publicada_sincronizada_con_reportes` lo exige |
| Pendientes declarados | Financiamiento y conflictos de interés (TRIPOD 17–18), referencias **[REF]** del artículo, revisión del maya |

## 2. Antes de crear el release

- [ ] Fusionar `feat/v0.4-plan-mejoras` con `main`.
- [ ] Volver a guardar `.github/workflows/datos.yml` en GitHub (para que se registren los horarios nuevos).
- [ ] Esperar una corrida `todo` completa en `main` (regenera el histórico retrospectivo con la versión 0.4,
      `CITATION.cff`, `.zenodo.json` y las releases de datos `archivo-colonias` y `descargas-historico`).
- [ ] Correr una vez Actions → «Archivar artefactos de experimentos» (crea `experimentos-v0.3-v0.4`).
- [ ] Revisar que la CI («Pruebas y compilación») esté en verde en `main`.
- [ ] Decidir el número de la versión citable. Sugerencia: `v1.0.0` para la primera con DOI. Si es así, cambiar
      `src/version.ts` a `1.0.0`; el pipeline actualiza `CITATION.cff` y `.zenodo.json` en la siguiente corrida.
- [ ] Completar en Administración → Cita y autores lo que falte (coautores, instituciones).

## 3. Zenodo (una sola vez)

- [ ] En zenodo.org, iniciar sesión con GitHub y activar el repositorio `garciamichel-dev/Vector` en
      Configuración → GitHub. Zenodo archiva cada *release* publicado **después** de activarlo.
- [ ] Las releases de datos (`archivo-colonias`, `descargas-historico`, `experimentos-v0.3-v0.4`) son
      *pre-releases* que se actualizan subiendo archivos; no crean releases nuevas en cada corrida. Si se crean
      antes de activar Zenodo, no generan DOI.

## 4. Crear el release y registrar el DOI

- [ ] En GitHub → Releases → *Draft a new release*: etiqueta `v1.0.0` (o la elegida) sobre `main`, título
      «VigiVector 1.0.0», notas con los cambios (puede usarse `docs/V040_RESULTADOS.md`). Publicar.
- [ ] Revisar en Zenodo que el registro tenga título, autores, licencia y descripción de `.zenodo.json`.
- [ ] Copiar el DOI en Administración → Cita y autores. La siguiente corrida lo escribe en `CITATION.cff`,
      `cita.json` y la cita de Conóceme.
- [ ] Agregar el DOI al borrador del artículo (sección 6) y a `TRIPOD_AI.md` (punto 20).
