# Datos manuales

Archivos que no se pueden descargar automáticamente y que el pipeline usa si existen.

## casos_colonia.csv (validación del riesgo por colonia)

Casos de dengue por AGEB (colonia) y semana, entregados por los Servicios de Salud. Formato igual a
`PLANTILLA_casos_colonia.csv`:

| columna | descripción |
|---|---|
| `ageb_id` | clave INEGI de 13 caracteres: entidad (2) + municipio (3) + localidad (4) + AGEB (4) |
| `semana` | domingo de la semana epidemiológica, `AAAA-MM-DD` |
| `casos` | casos con residencia en el AGEB esa semana |

No incluya datos personales. Con este archivo, la etapa `validacion_colonias` calcula la correlación
entre el IRV por colonia y la incidencia observada (ver `pipeline/vigivector/validacion_colonias.py`).
