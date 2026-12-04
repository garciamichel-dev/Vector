# Qué está en Git y qué está en GitHub Releases

Para frenar el crecimiento del repositorio (plan 5), lo pesado que el sitio no necesita para funcionar se publica
en **GitHub Releases** en lugar de versionarse en cada corrida.

| Contenido | Dónde | Cómo se actualiza |
|---|---|---|
| IRV municipal de cada semana (`public/data/v1/riesgo/<fecha>/municipios.json`) | Git | Cada corrida |
| Mapas por colonia de las **últimas 9 semanas** (línea de tiempo del mapa) | Git | Cada corrida |
| Mapas por colonia de semanas anteriores, en Parquet (una fila por colonia) | Release [`archivo-colonias`](https://github.com/garciamichel-dev/Vector/releases/tag/archivo-colonias) | Un archivo por semana, cuando sale de la línea de tiempo |
| Pronósticos vs. casos reales por año y último corte de casos (`*.csv.gz`) | Release [`descargas-historico`](https://github.com/garciamichel-dev/Vector/releases/tag/descargas-historico) | Se reemplazan en cada corrida |
| Diccionario de datos y ajustes por colonia | Git (`public/data/v1/historico/descargas/`) | Cada corrida |
| Resultados detallados de cada experimento 0.3 y 0.4 | Release [`experimentos-v0.3-v0.4`](https://github.com/garciamichel-dev/Vector/releases/tag/experimentos-v0.3-v0.4) | Una vez (flujo «Archivar artefactos de experimentos») |
| Protocolos, resúmenes, figuras y métricas de los experimentos | Git (`pipeline/reports/v030`, `v040`, `v050`) | Al correr los experimentos |

Detalles:

- El paso «Publicar archivos pesados en GitHub Releases» de `datos.yml` crea las releases si no existen y sube
  los archivos de `pipeline/.archivo/` (no se versiona). Solo corre en `main`; si falla, la corrida continúa.
- Las releases de datos se marcan como *pre-release* y se actualizan subiendo archivos (no se crea una release
  nueva por corrida), así no interfieren con la versión citable ni con Zenodo.
- **El historial de Git no se reescribe:** lo que ya se versionó sigue ahí (27.5 MB comprimidos al 4 de
  diciembre de 2026). Esto frena el crecimiento hacia adelante; reducir el tamaño actual exigiría reescribir el
  historial (punto 2.2d, que decidiste no hacer).
- El navegador no puede leer archivos de Releases directamente (GitHub no lo permite desde otros sitios), por eso
  la línea de tiempo del mapa se queda con sus 9 semanas en Git; lo archivado es para descarga e investigación.
