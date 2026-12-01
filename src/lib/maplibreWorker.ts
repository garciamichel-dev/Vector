/**
 * MapLibre 6 carga su Web Worker desde un archivo separado (maplibre-gl-worker.mjs)
 * que calcula relativo a su propio import.meta.url. Al empaquetar con Vite ese archivo
 * no se emite y el mapa queda en blanco ("Worker failed to load"): sin el worker no se
 * dibujan ni los mosaicos del mapa base ni los polígonos GeoJSON.
 * Aquí le decimos a Vite que copie el worker como asset y le pasamos su URL a MapLibre.
 * Este módulo debe importarse antes de crear cualquier mapa (ver src/main.tsx).
 */
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

setWorkerUrl(workerUrl);
