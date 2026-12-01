# Prompt para Google AI Studio — VigiVector Web v0.1

> Cómo usarlo: copia el \*\*PROMPT PRINCIPAL\*\* completo en Google AI Studio (modo Build).
> Si AI Studio deja alguna pantalla incompleta, continúa con los \*\*PROMPTS DE SEGUIMIENTO\*\* del final, uno por uno.

\---

## PROMPT PRINCIPAL

Construye **VigiVector Web**, una aplicación web progresiva (PWA) de vigilancia epidemiológica que muestra, en un mapa muy visual, el riesgo de brotes de dengue, zika y chikungunya por municipio y por colonia. El piloto es **Mérida, Yucatán, México**. Debe ser extremadamente visual y fácil de usar: en menos de 3 segundos cualquier persona debe identificar dónde hay alerta, dónde hay precaución y cuándo se actualizó la información.

### 1\. Stack técnico (obligatorio)

* React + TypeScript (modo estricto) + Vite + Tailwind CSS.
* Mapa: **MapLibre GL JS** con mapa base claro, gratuito y sin clave, de aspecto similar a Google Maps: estilo `https://tiles.openfreemap.org/styles/liberty`, con su atribución visible. **No uses la API de Google Maps.**
* Firebase Authentication + Firestore (para usuarios, reportes ciudadanos y cargas de brigadas). Firebase Storage para las fotos.
* Gemini para revisar las fotos de criaderos (sección 6). Nunca escribas claves de API en el código; usa las variables de entorno y el mecanismo estándar de AI Studio.
* Gráficas: Recharts. PDF: jsPDF + html2canvas (o equivalente).
* PWA instalable: manifest, service worker y funcionamiento offline del flujo de reporte.
* Crea `src/version.ts` con `export const APP\_VERSION = "0.1.0";` y muestra la versión en el pie de página.

### 2\. Arquitectura de datos (muy importante)

Los datos reales (NASA, INEGI, Secretaría de Salud) los entregará después una API externa en Python que todavía no existe. Por eso:

1. Crea una interfaz `DataProvider` en `src/data/DataProvider.ts` con estos métodos:

   * `getMeta(): Promise<Meta>`
   * `getMunicipios(fecha: string): Promise<FeatureCollection<RiskProps>>`
   * `getColonias(municipioId: string, fecha: string): Promise<FeatureCollection<RiskProps>>`
   * `getSerie(id: string): Promise<SeriePunto\[]>`
   * `simular(params: SimulacionParams): Promise<SimulacionResultado>`
2. Implementa dos proveedores:

   * `MockDataProvider`: datos de demostración realistas generados localmente.
   * `ApiDataProvider`: llama a `${VITE\_API\_BASE\_URL}/api/v1/...` con los mismos tipos (endpoints: `/meta`, `/municipios?fecha=`, `/colonias?municipio=\&fecha=`, `/serie?id=`, `/simular` por POST).
3. Selección automática: si existe `VITE\_API\_BASE\_URL`, usa `ApiDataProvider`; si no, usa `MockDataProvider`.
4. Mientras se usen datos de demostración, muestra en todo momento una etiqueta discreta pero visible: **"DATOS DE DEMOSTRACIÓN"**.
5. Toda la app debe consumir datos **solo** a través de `DataProvider`, nunca con datos fijos dentro de los componentes.

**Tipos exactos (en `src/data/types.ts`):**

```ts
type Nivel = "verde" | "amarillo" | "naranja" | "rojo";

interface RiskProps {
  id: string;              // municipio: clave INEGI de 5 dígitos (Mérida = "31050"); colonia: clave AGEB/CVEGEO
  nombre: string;
  tipo: "municipio" | "colonia";
  irv: number;             // Índice de Riesgo Vectorial, 0 a 100
  nivel: Nivel;
  tendencia: "sube" | "estable" | "baja";
  componentes: { clima: number; casos: number; estructura: number; reportes: number }; // cada uno 0-100
  casos\_semana?: number;   // solo municipios
  poblacion?: number;
  escuelas\_cercanas?: number;
  clinicas\_cercanas?: number;
  es\_estimacion: boolean;  // true para colonias
  pronostico: { horizonte\_dias: 7 | 14 | 21; irv: number; nivel: Nivel }\[];
}

interface FuenteMeta {
  id: "nasa\_clima" | "nasa\_lluvia" | "salud" | "inegi" | "reportes" | "brigadas";
  nombre: string;
  ultima\_actualizacion: string;  // ISO 8601 con zona horaria
  frecuencia: "tiempo\_real" | "diaria" | "semanal" | "estatica";
  estado: "al\_dia" | "retrasada" | "sin\_datos";
}

interface Meta {
  generado\_en: string;     // ISO 8601: fecha/hora de la última actualización del mapa
  region: string;
  fuentes: FuenteMeta\[];
}

interface SeriePunto { fecha: string; irv: number; casos?: number; es\_pronostico: boolean; }
```

**Datos de demostración:** genera polígonos aproximados para los municipios principales de Yucatán (al menos Mérida, Kanasín, Umán, Progreso, Valladolid, Tizimín, Motul, Tekax, Ticul y Hunucmá) y unas 40 colonias aproximadas dentro de Mérida (nombres reales de colonias como Centro, García Ginerés, Francisco de Montejo, Chuburná, Pacabtún, Caucel, Mulsay, Emiliano Zapata Sur, etc.). Las formas pueden ser aproximadas; después se reemplazarán con la cartografía oficial del INEGI. Incluye 8 semanas de historia y pronóstico a +7, +14 y +21 días, con variación coherente (zonas que suben de nivel tras lluvias). No inventes cifras presentadas como reales.

### 3\. Semáforo de riesgo (4 niveles)

|Nivel|Rango IRV|Color|Etiqueta|Icono|
|-|-|-|-|-|
|Verde|0–24|`#2E9E5B`|Sin riesgo relevante|✓|
|Amarillo|25–49|`#F2C230`|Vigilancia|ojo|
|Naranja|50–69|`#F07C1E`|Precaución|!|
|Rojo|70–100|`#D7263D`|Alerta|⚠|

* Define el semáforo en un solo archivo (`src/config/semaforo.ts`) y úsalo en toda la app.
* Nunca comuniques el nivel solo con color: acompáñalo siempre de icono y texto (accesibilidad para daltonismo).
* Polígonos con relleno semitransparente (≈55 %) y borde del mismo color más oscuro; las zonas rojas con un pulso o brillo suave para llamar la atención.
* Leyenda fija y compacta en el mapa.

### 4\. Indicador de actualización (obligatorio y muy visible)

* En la barra superior: **"Actualizado: mar 1 dic 2026, 06:15 h (hora de Mérida)"** más un texto relativo: **"hace 3 h"**. Usa la zona horaria `America/Merida` y el formato del idioma activo.
* Un punto de estado: verde si los datos están al día, ámbar si alguna fuente está retrasada.
* Al tocar el indicador, abre un panel **"Fuentes de datos"** con cada fuente, su última actualización, su frecuencia (tiempo real / diaria / semanal) y su estado. Explica en una línea que los datos satelitales se actualizan a diario, los casos de salud cada semana y los reportes ciudadanos al instante.
* Los reportes ciudadanos nuevos aparecen en el mapa en tiempo real (listener de Firestore) con una animación breve.

### 5\. Pantalla 1 — Mapa público de riesgo (inicio, sin login)

* Mapa a pantalla completa, centrado en Mérida (lat 20.9674, lng -89.5926). Vista inicial con municipios coloreados; al acercar (zoom ≥ 12) cambia automáticamente a colonias. Transición suave.
* **Resumen superior en chips:** "3 colonias en alerta · 9 en precaución · 14 en vigilancia". Al tocar un chip, el mapa se centra en esas zonas.
* **Buscador** de colonia o municipio.
* **Botón "Mi ubicación"**: muestra el semáforo del lugar donde está la persona.
* **Línea de tiempo inferior:** 8 semanas pasadas, "Hoy", y +7, +14, +21 días. La parte de pronóstico se distingue visualmente (tramado o línea punteada y la etiqueta "Pronóstico"). Botón ▶ para animar la evolución.
* **Ficha de zona** al tocar un polígono (hoja inferior en móvil, panel lateral en escritorio):

  * Nivel grande con color, icono y texto; IRV; flecha de tendencia.
  * "¿Por qué este nivel?": barras de los 4 componentes (clima satelital, casos recientes, condiciones de vivienda, reportes ciudadanos) en lenguaje sencillo.
  * Mini gráfica de la serie (historia + pronóstico).
  * Escuelas y clínicas cercanas.
  * Recomendaciones: "Lava, Tapa, Voltea y Tira".
  * Botón **"Reportar criadero aquí"**.
  * En colonias, nota: "Estimación por colonia a partir de datos satelitales y municipales".
* **Selector de capas:** riesgo (por defecto), reportes ciudadanos, escuelas y clínicas, y una capa opcional de lluvia satelital de NASA GIBS configurable en `src/config/capas.ts` (deja la URL como configuración).
* Los reportes ciudadanos se muestran públicamente con ubicación aproximada (redondeada a \~100 m) para proteger la privacidad de las viviendas.
* Pie de página: "Herramienta de apoyo preventivo. No sustituye la información oficial de la Secretaría de Salud." y la versión.

### 6\. Pantalla 2 — Reportar criadero (PWA, móvil primero, sin login)

Flujo de 3 pasos con botones grandes:

1. **Foto:** abre la cámara del celular (`<input accept="image/\*" capture="environment">`). Comprime a máx. 1280 px y vuelve a codificar la imagen para eliminar los metadatos EXIF.
2. **Ubicación:** GPS automático con un pin que se puede ajustar en el mapa.
3. **Tipo:** iconos grandes (llanta, cubeta o tambo, lote baldío, alcantarilla tapada, florero o panteón, otro) y comentario opcional.
* Al enviar, guarda el reporte en Firestore (`reportes`) y la foto en Storage.
* Revisión con Gemini: pide una respuesta JSON estructurada `{ es\_criadero: boolean, confianza: number (0-1), tipo\_detectado: string, explicacion: string }`. Estados del reporte: `pendiente` → `validado\_ia` / `dudoso` / `rechazado\_ia` → `atendido` (este último lo marca el municipio).
* **Offline:** si no hay conexión, guarda el reporte en IndexedDB, muestra "Se enviará cuando tengas señal" y envíalo automáticamente al recuperar conexión.
* No pidas datos personales. Muestra un aviso breve de privacidad.
* Pantalla final amable: "¡Gracias! Tu reporte ayuda a proteger a tu colonia", más la lista semanal "Lava, Tapa, Voltea y Tira".

Estructura del documento `reportes/{id}`: `creado\_en, lat, lng, lat\_publica, lng\_publica, foto\_url, tipo, comentario, estado, ia {es\_criadero, confianza, tipo\_detectado, explicacion}, municipio\_id, colonia\_id`.

### 7\. Pantalla 3 — Tablero municipal (con login)

* Login con Firebase (correo/contraseña y Google). Roles en `usuarios/{uid}.rol`: `municipio` o `admin`. El mapa y los reportes son públicos; el tablero y la administración requieren rol.
* **KPIs grandes:** colonias en alerta, en precaución, reportes nuevos (24 h), reportes atendidos, población en zonas rojas.
* **Ranking de colonias** ordenable por IRV, con tendencia y botón "ver en mapa".
* **Optimizador de rutas de brigadas:** selecciona automáticamente el 15 % de colonias más críticas (priorizando las que tienen escuelas o clínicas), ordénalas por vecino más cercano desde un punto de salida elegible, dibuja la ruta en el mapa y permite exportarla a Google Maps (enlaces en tramos de hasta 9 paradas) y a PDF.
* **Bandeja de reportes ciudadanos:** foto, resultado de la IA y botones Validar / Rechazar / Marcar atendido.
* **Carga de datos de brigadas (CSV/XLSX):** botón para descargar plantilla, vista previa con validación por fila (errores resaltados) y confirmación antes de guardar en Firestore (`brigadas\_cargas`). Columnas: `fecha, municipio\_id, colonia, lat, lng, tipo\_registro (ovitrampa | encuesta\_larvaria), huevos, indice\_casa, indice\_breteau, brigada`.

### 8\. Pantalla 4 — Simulador "¿Qué pasa si…?" y reportes PDF (con login)

* **Simulador:** el usuario elige colonias en el mapa (o "las 10 más críticas"), un porcentaje de criaderos eliminados (deslizador) y la semana de intervención. Muestra una gráfica de la curva proyectada sin intervención frente a con intervención, y el número estimado de casos evitados. Usa `DataProvider.simular`; en modo demostración, una fórmula simple y la etiqueta "Simulación ilustrativa".
* **Reporte mensual PDF:** portada con logo, captura del mapa, KPIs, ranking de colonias, reportes atendidos y la fecha/hora de los datos. Botón "Descargar PDF".

### 9\. Idiomas: español, inglés y maya yucateco

* i18n con archivos separados: `src/i18n/es.json`, `en.json`, `yua.json`. Español por defecto; selector ES / EN / MAYA visible en la barra superior; recuerda la elección.
* Ningún texto fijo en componentes: todo desde i18n.
* El maya solo es obligatorio en el portal ciudadano (mapa público, ficha de zona, reporte de criadero y recomendaciones). Marca en `yua.json` las traducciones con `"\_revision": "pendiente de revisión por hablante nativo"`. Si una clave no existe en maya, usa el español como respaldo.

### 10\. Diseño visual

* Estilo limpio y claro tipo Google Maps: tarjetas blancas con esquinas redondeadas y sombras suaves, tipografía Inter, mucho espacio y jerarquía clara.
* El color debe usarse para el riesgo; el resto de la interfaz en neutros (blanco, grises) con un color de marca azul petróleo `#0E5A6B` para botones y logo.
* Logo simple: escudo o pin de mapa con un mosquito estilizado y el texto "VigiVector".
* **Móvil primero**: botones de al menos 44 px, hojas inferiores deslizables, navegación inferior en móvil (Mapa · Reportar · Tablero) y barra lateral en escritorio.
* Animaciones sutiles (cambio de nivel, aparición de reportes, línea de tiempo). Estados de carga con esqueletos, nunca pantallas en blanco. Mensajes de error amables.
* Responsivo y probado en Chrome, Safari y Firefox, en celular y escritorio.

### 11\. Reglas de organización del código

* Estructura: `src/components`, `src/pages`, `src/data`, `src/config`, `src/i18n`, `src/services` (firebase, gemini), `src/hooks`, `src/utils`.
* Componentes pequeños, tipados y comentados en español.
* No crees carpetas llamadas `pipeline/`, `api/` ni `.github/`: están reservadas para el backend en Python que se agregará después en el mismo repositorio.
* Incluye un `README.md` con: cómo correr el proyecto, variables de entorno (`VITE\_API\_BASE\_URL`, configuración de Firebase), los tipos del contrato de datos y la estructura de Firestore.
* Incluye reglas de seguridad de Firestore y Storage en `firestore.rules` y `storage.rules`: cualquiera puede crear reportes (con validación de campos y tamaño de foto), solo `municipio`/`admin` pueden cambiar su estado o leer datos completos; el público solo lee los campos públicos.

### 12\. Orden de construcción

Construye en este orden y deja cada parte funcionando antes de seguir: (1) tipos, `DataProvider` y datos de demostración; (2) mapa público con semáforo, indicador de actualización y línea de tiempo; (3) reporte de criadero; (4) login y tablero municipal; (5) simulador y PDF; (6) i18n completo y PWA. No dejes pantallas vacías ni botones sin función.

\---

## 

