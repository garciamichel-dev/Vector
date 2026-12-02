import { ApiDataProvider } from "./ApiDataProvider";
import { MockDataProvider } from "./MockDataProvider";
import { StaticDataProvider } from "./StaticDataProvider";
import type {
  FeatureCollection,
  IndiceZona,
  PuntoInfraestructura,
  Meta,
  RiskProps,
  SeriePunto,
  SimulacionParams,
  SimulacionResultado,
} from "./types";

/**
 * Interfaz única de acceso a datos epidemiológicos.
 * Toda la aplicación debe consumir datos exclusivamente a través de este contrato.
 */
export interface DataProvider {
  getMeta(): Promise<Meta>;
  getMunicipios(fecha: string): Promise<FeatureCollection<RiskProps>>;
  getColonias(municipioId: string, fecha: string): Promise<FeatureCollection<RiskProps>>;
  /** Índice de todas las colonias para el buscador (opcional: solo datos reales). */
  getIndiceColonias?(): Promise<IndiceZona[]>;
  /** Escuelas y clínicas para la capa de infraestructura del mapa. */
  getInfraestructura(): Promise<PuntoInfraestructura[]>;
  getSerie(id: string): Promise<SeriePunto[]>;
  simular(params: SimulacionParams): Promise<SimulacionResultado>;
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").trim();
/**
 * Datos reales en archivos estáticos generados por el pipeline (public/data/v1).
 * VITE_DATOS_URL permite apuntar a otra ubicación; "demo" fuerza los datos de demostración.
 */
const datosUrl = (import.meta.env.VITE_DATOS_URL ?? "").trim();

const staticProvider =
  !apiBaseUrl && datosUrl !== "demo" ? new StaticDataProvider(datosUrl || undefined) : null;

/** Indica si la aplicación está operando con datos de demostración locales. */
export function isMockDataMode(): boolean {
  if (apiBaseUrl) return false;
  return staticProvider ? staticProvider.enRespaldo : true;
}

/**
 * Instancia única: API externa si existe VITE_API_BASE_URL; si no, datos reales estáticos
 * del pipeline (con respaldo automático a demostración); o demostración si VITE_DATOS_URL=demo.
 */
export const dataProvider: DataProvider = apiBaseUrl
  ? new ApiDataProvider(apiBaseUrl)
  : staticProvider ?? new MockDataProvider();
