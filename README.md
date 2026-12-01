# VigiVector Web v0.1

Aplicación Web Progresiva (PWA) de vigilancia epidemiológica para visualizar el riesgo de brotes de **dengue, zika y chikungunya** por municipio y colonia, con piloto en **Mérida, Yucatán, México**.

## Requisitos e inicio rápido

1. Instala las dependencias:
   ```bash
   npm install
   ```
2. Configura tus variables de entorno (opcionales en modo demostración; consulta `.env.example`):
   - `GEMINI_API_KEY`: clave del servidor para analizar fotografías de criaderos con `@google/genai`.
   - `VITE_API_BASE_URL`: URL base de la futura API epidemiológica en Python. Si no está definida, la app usa automáticamente `MockDataProvider` y muestra la etiqueta `"DATOS DE DEMOSTRACIÓN"`.
   - Configuración de Firebase en `firebase-applet-config.json`.
3. Inicia el servidor de desarrollo (Express + Vite en puerto 3000):
   ```bash
   npm run dev
   ```
4. Compila para producción:
   ```bash
   npm run build
   npm start
   ```

## Arquitectura y contrato de datos (`src/data/DataProvider.ts`)

Toda la aplicación consume datos exclusivamente mediante la interfaz `DataProvider`:
- `getMeta(): Promise<Meta>` → `GET /api/v1/meta`
- `getMunicipios(fecha: string): Promise<FeatureCollection<RiskProps>>` → `GET /api/v1/municipios?fecha=`
- `getColonias(municipioId: string, fecha: string): Promise<FeatureCollection<RiskProps>>` → `GET /api/v1/colonias?municipio=&fecha=`
- `getSerie(id: string): Promise<SeriePunto[]>` → `GET /api/v1/serie?id=`
- `simular(params: SimulacionParams): Promise<SimulacionResultado>` → `POST /api/v1/simular`

### Tipos principales (`src/data/types.ts`)
- `Nivel`: `"verde" | "amarillo" | "naranja" | "rojo"` (definido en `src/config/semaforo.ts`).
- `RiskProps`: `id`, `nombre`, `tipo`, `irv` (0–100), `nivel`, `tendencia`, `componentes` (`clima`, `casos`, `estructura`, `reportes`), `casos_semana?`, `poblacion?`, `escuelas_cercanas?`, `clinicas_cercanas?`, `es_estimacion`, `pronostico`.
- `Meta`: `generado_en`, `region`, `fuentes[]`.
- `SeriePunto`: `fecha`, `irv`, `casos?`, `es_pronostico`.

## Estructura de Firestore (`firestore.rules` y `storage.rules`)

- `reportes/{id}`: reporte ciudadano completo (`creado_en, lat, lng, lat_publica, lng_publica, foto_url, tipo, comentario, estado, ia {es_criadero, confianza, tipo_detectado, explicacion}, municipio_id, colonia_id`). Lectura y actualización restringidas a roles `municipio` y `admin`.
- `reportes_publicos/{id}`: proyección pública con coordenadas redondeadas a ~100 m (`lat_publica`, `lng_publica`) para visualización en tiempo real en el mapa sin exponer ubicaciones exactas de viviendas.
- `usuarios/{uid}`: perfil y rol (`ciudadano`, `municipio`, `admin`).
- `brigadas_cargas/{id}`: cargas validadas de ovitrampas y encuestas larvarias en formato CSV/XLSX (acceso `municipio` y `admin`).

> Nota sobre el futuro backend en Python: este repositorio reserva los nombres de carpeta `pipeline/`, `api/` y `.github/` sin crearlos en el frontend.
