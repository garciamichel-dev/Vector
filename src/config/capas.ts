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
    // Capa diaria (promedio del día). Ojo: no acepta hora; la de 30 minutos es IMERG_Precipitation_Rate_30min.
    tileUrlTemplate:
      "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/{date}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png",
    atribucion: "NASA GIBS / GPM IMERG",
  },
];

const TILE_PRUEBA_YUCATAN = { z: 5, y: 14, x: 8 }; // mosaico que cubre la Península
const cacheFechasGibs = new Map<string, Promise<string | null>>();

function restarDias(fechaIso: string, dias: number): string {
  const d = new Date(`${fechaIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
}

/**
 * NASA GIBS publica la lluvia diaria de IMERG con 1–2 días de retraso y con algunos días faltantes;
 * si se pide un día sin imagen, GIBS responde 404 y la capa queda vacía. Esta función busca el día
 * disponible más cercano (hasta 7 días antes) probando un mosaico de la Península.
 */
export function resolverFechaLluviaGibs(fechaIso: string): Promise<string | null> {
  const ayer = restarDias(new Date().toISOString().slice(0, 10), 1);
  const objetivo = fechaIso > ayer ? ayer : fechaIso;
  if (!cacheFechasGibs.has(objetivo)) {
    const capa = CAPAS_CONFIG.find((c) => c.id === "lluvia");
    const plantilla = capa?.tileUrlTemplate ?? "";
    const { z, y, x } = TILE_PRUEBA_YUCATAN;
    const buscar = async (): Promise<string | null> => {
      for (let k = 0; k <= 7; k++) {
        const fecha = restarDias(objetivo, k);
        const url = plantilla
          .replace("{date}", fecha)
          .replace("{z}", String(z))
          .replace("{y}", String(y))
          .replace("{x}", String(x));
        try {
          const r = await fetch(url);
          if (r.ok && (r.headers.get("content-type") ?? "").startsWith("image/")) return fecha;
        } catch {
          // sin red o bloqueado: probar el día anterior
        }
      }
      return null;
    };
    const promesa = buscar();
    promesa.then((f) => {
      if (f === null) cacheFechasGibs.delete(objetivo); // reintentar después
    });
    cacheFechasGibs.set(objetivo, promesa);
  }
  return cacheFechasGibs.get(objetivo)!;
}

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
