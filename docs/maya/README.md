# Revisión de la traducción al maya yucateco

La traducción actual al maya (`src/i18n/yua.json`) **no ha sido revisada por hablantes nativos**. Este paquete
sirve para que una persona hablante nativa (de preferencia con experiencia en comunicación en salud) la revise.
Ni el equipo ni Claude pueden sustituir esa revisión.

## Qué se entrega al revisor

- `docs/traduccion_maya.csv`: una fila por texto de la aplicación (298 textos), ordenadas por prioridad.
  Se abre en Excel o Google Sheets (UTF-8, separado por comas).

| Columna | Qué contiene |
|---|---|
| `clave` | Identificador interno del texto. **No modificar.** |
| `prioridad` | `sanitaria` (96 textos: nivel de riesgo, avisos, salud, instrucciones a la población) o `normal`. |
| `cambio` | `v0.4` si el texto en español cambió en la versión 0.4 (el maya actual puede decir otra cosa). |
| `espanol`, `ingles` | Texto de referencia. |
| `maya_actual` | Lo que la aplicación muestra hoy en maya (vacío = hoy se muestra en español). |
| `estado` | `actualizar` (cambió el español), `falta` (sin traducción) o `revisar`. |
| `maya_revisado` | **Lo llena el revisor.** Vacío = se conserva el texto actual. |
| `comentario` | Dudas, variantes regionales o términos que convenga discutir. |

## Orden sugerido

1. Las filas `sanitaria` con `cambio = v0.4`: explican que la capa de colonias **no es un pronóstico por
   colonia**, sino una priorización dentro del municipio en alerta. Un error aquí cambia lo que la gente entiende.
2. El resto de las filas `sanitaria`: niveles del semáforo, avisos, la ficha de cada zona y el formulario de
   reporte ciudadano.
3. Las filas `falta` y después las demás.

## Criterios para el revisor

- Que el mensaje de riesgo se entienda igual que en español: verde, amarillo (vigilancia), naranja
  (precaución) y rojo (alerta) no deben sonar más ni menos graves que el original.
- Que las instrucciones (qué hacer, a quién avisar) sean claras para alguien que lee poco español.
- Mantener sin traducir: `VigiVector`, siglas (`IRV`, `AGEB`, `DGE`, `INEGI`) y lo que está entre llaves dobles,
  como `{{fecha}}` o `{{count}}` (la aplicación los reemplaza por números o fechas).
- Si un término médico no tiene equivalente de uso común, anotarlo en `comentario` en lugar de inventarlo.

## Cómo se aplica la revisión

En la plataforma: **Administración → Traducción maya → Elegir CSV revisado**. Se muestra un resumen y, al
confirmar, los textos revisados se aplican al instante, sin publicar una versión nueva. Lo que no tenga
`maya_revisado` sigue con la traducción actual. También puede incorporarse al código con
`npm run traducciones:importar docs/traduccion_maya_revisada.csv`.

Para regenerar la hoja después de cambiar textos en español: `npm run traducciones:exportar` (las claves que
cambian en cada versión se listan en `docs/maya/claves_cambiadas_v040.json`).

## Reconocimiento

Se sugiere registrar el nombre de quienes revisen (con su consentimiento) en `CITATION.cff` y en Conóceme, y
anotar la fecha y la variante regional revisada.
