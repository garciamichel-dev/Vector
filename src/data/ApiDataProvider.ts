import type { DataProvider } from "./DataProvider";
import type {
  FeatureCollection,
  PuntoInfraestructura,
  Meta,
  RiskProps,
  SeriePunto,
  SimulacionParams,
  SimulacionResultado,
} from "./types";

/**
 * Proveedor REST que conecta VigiVector Web con la API externa en Python
 * cuando se configura la variable de entorno VITE_API_BASE_URL.
 */
export class ApiDataProvider implements DataProvider {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  private async fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`${this.baseUrl}/api/v1${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      throw new Error(`Error al consultar la API epidemiológica (${response.status})`);
    }
    return (await response.json()) as T;
  }

  getMeta(): Promise<Meta> {
    return this.fetchJson<Meta>("/meta");
  }

  getMunicipios(fecha: string): Promise<FeatureCollection<RiskProps>> {
    const q = encodeURIComponent(fecha);
    return this.fetchJson<FeatureCollection<RiskProps>>(`/municipios?fecha=${q}`);
  }

  getColonias(municipioId: string, fecha: string): Promise<FeatureCollection<RiskProps>> {
    const m = encodeURIComponent(municipioId);
    const f = encodeURIComponent(fecha);
    return this.fetchJson<FeatureCollection<RiskProps>>(`/colonias?municipio=${m}&fecha=${f}`);
  }

  getInfraestructura(): Promise<PuntoInfraestructura[]> {
    return this.fetchJson<PuntoInfraestructura[]>("/infraestructura");
  }

  getSerie(id: string): Promise<SeriePunto[]> {
    const q = encodeURIComponent(id);
    return this.fetchJson<SeriePunto[]>(`/serie?id=${q}`);
  }

  simular(params: SimulacionParams): Promise<SimulacionResultado> {
    return this.fetchJson<SimulacionResultado>("/simular", {
      method: "POST",
      body: JSON.stringify(params),
    });
  }
}
