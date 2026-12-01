import { ApiDataProvider } from "./ApiDataProvider";
import { MockDataProvider } from "./MockDataProvider";
import type {
  FeatureCollection,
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
  getSerie(id: string): Promise<SeriePunto[]>;
  simular(params: SimulacionParams): Promise<SimulacionResultado>;
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").trim();

/** Indica si la aplicación está operando con datos de demostración locales. */
export function isMockDataMode(): boolean {
  return apiBaseUrl.length === 0;
}

/** Instancia única seleccionada automáticamente según exista VITE_API_BASE_URL. */
export const dataProvider: DataProvider = apiBaseUrl
  ? new ApiDataProvider(apiBaseUrl)
  : new MockDataProvider();
