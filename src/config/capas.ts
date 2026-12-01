/** Configuración de mapa base, umbrales de zoom y capas temáticas de VigiVector. */

export const MAPA_CONFIG = {
  /** Estilo cartográfico claro y gratuito de OpenFreeMap (sin API key). */
  baseStyleUrl: "https://tiles.openfreemap.org/styles/liberty",
  /** Atribución visible requerida por OpenFreeMap / OpenStreetMap. */
  atribucion: "© OpenFreeMap · © OpenStreetMap contributors",
  /** Centro del piloto: Mérida, Yucatán, México. */
  centroMerida: [-89.5926, 20.9674] as [number, number],
  /** Vista inicial de Yucatán centrada en la zona metropolitana de Mérida. */
  zoomInicial: 9.1,
  /** Zoom de detalle al enfocar una colonia específica. */
  zoomColonia: 13.4,
  /** Umbral de cambio automático de municipios a colonias. */
  zoomCambioColonias: 12,
  municipioPilotoId: "31050",
  zonaHoraria: "America/Merida",
} as const;

export type CapaId = "riesgo" | "reportes" | "infraestructura" | "lluvia";

export interface CapaConfig {
  id: CapaId;
  labelKey: string;
  descKey: string;
  activaPorDefecto: boolean;
  /** Plantilla de tiles raster para capas satelitales externas como NASA GIBS. */
  tileUrlTemplate?: string;
  atribucion?: string;
}

/**
 * Capas configurables del mapa público.
 * La capa de lluvia satelital NASA GIBS utiliza IMERG Precipitation Rate (Web Mercator).
 */
export const CAPAS_CONFIG: CapaConfig[] = [
  {
    id: "riesgo",
    labelKey: "capas.riesgo",
    descKey: "capas.riesgoDesc",
    activaPorDefecto: true,
  },
  {
    id: "reportes",
    labelKey: "capas.reportes",
    descKey: "capas.reportesDesc",
    activaPorDefecto: true,
  },
  {
    id: "infraestructura",
    labelKey: "capas.infraestructura",
    descKey: "capas.infraestructuraDesc",
    activaPorDefecto: false,
  },
  {
    id: "lluvia",
    labelKey: "capas.lluvia",
    descKey: "capas.lluviaDesc",
    activaPorDefecto: false,
    tileUrlTemplate:
      "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/{date}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png",
    atribucion: "NASA GIBS / GPM IMERG",
  },
];

/** Construye la URL de mosaicos NASA GIBS para una fecha ISO YYYY-MM-DD (o ayer si es futuro). */
export function buildNasaGibsRainUrl(fechaIso: string): string {
  const capa = CAPAS_CONFIG.find((c) => c.id === "lluvia");
  const template =
    capa?.tileUrlTemplate ??
    "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/{date}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png";
  const hoy = new Date();
  const seleccionada = new Date(`${fechaIso}T12:00:00Z`);
  // Si la fecha seleccionada es hoy o pronóstico futuro, usamos el día previo más reciente disponible en GIBS.
  const fechaEfectiva =
    Number.isNaN(seleccionada.getTime()) || seleccionada >= hoy
      ? new Date(hoy.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      : fechaIso;
  return template.replace("{date}", fechaEfectiva);
}
