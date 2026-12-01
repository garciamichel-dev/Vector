import { irvANivel } from "../config/semaforo";
import { getHoyMeridaIso } from "../utils/fechas";
import type { DataProvider } from "./DataProvider";
import { MockDataProvider } from "./MockDataProvider";
import type {
  FeatureCollection,
  GeoFeature,
  Meta,
  RiskProps,
  SeriePunto,
  SimulacionParams,
  SimulacionResultado,
} from "./types";

/**
 * Proveedor de datos reales generados por el pipeline de Python (carpeta pipeline/).
 * GitHub Actions publica archivos JSON estáticos en public/data/v1/ cada día:
 *   meta.json · geo/municipios.json · geo/colonias.json · riesgo/index.json ·
 *   riesgo/AAAA-MM-DD.json · series/<id>.json
 * Si los archivos no están disponibles, cae a MockDataProvider y la app vuelve a mostrar
 * la etiqueta "DATOS DE DEMOSTRACIÓN".
 */

interface IndiceRiesgo {
  vigente: string;
  fechas: string[];
}

interface ArchivoRiesgo {
  fecha: string;
  municipios: Record<string, RiskProps>;
  colonias: Record<string, RiskProps & { municipio_id?: string }>;
}

type GeoProps = { id: string; nombre: string; municipio_id?: string };

const DIA_MS = 24 * 60 * 60 * 1000;

function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DIA_MS);
}

export class StaticDataProvider implements DataProvider {
  private readonly base: string;
  private readonly cache = new Map<string, Promise<unknown>>();
  private readonly respaldo = new MockDataProvider();
  /** true si no se encontraron los datos reales y se está usando el respaldo de demostración. */
  enRespaldo = false;

  constructor(base: string) {
    this.base = base.replace(/\/+$/, "");
  }

  private json<T>(ruta: string): Promise<T> {
    if (!this.cache.has(ruta)) {
      const p = fetch(`${this.base}/${ruta}`).then((r) => {
        if (!r.ok) throw new Error(`No se encontró ${ruta} (${r.status})`);
        return r.json();
      });
      p.catch(() => this.cache.delete(ruta));
      this.cache.set(ruta, p);
    }
    return this.cache.get(ruta) as Promise<T>;
  }

  /** Ejecuta con datos reales; si fallan, usa el proveedor de demostración. */
  private async conRespaldo<T>(real: () => Promise<T>, demo: () => Promise<T>): Promise<T> {
    if (this.enRespaldo) return demo();
    try {
      return await real();
    } catch (e) {
      console.warn("[VigiVector] Datos reales no disponibles; usando datos de demostración.", e);
      this.enRespaldo = true;
      return demo();
    }
  }

  /** Archivo de riesgo para una fecha de la línea de tiempo y, si es futura, el horizonte a usar. */
  private async resolverFecha(fecha: string): Promise<{ archivo: ArchivoRiesgo; horizonte: number }> {
    const indice = await this.json<IndiceRiesgo>("riesgo/index.json");
    const diff = diasEntre(getHoyMeridaIso(), fecha);
    if (diff > 0) {
      const horizonte = [7, 14, 21].reduce((m, h) => (Math.abs(h - diff) < Math.abs(m - diff) ? h : m), 7);
      return { archivo: await this.json<ArchivoRiesgo>(`riesgo/${indice.vigente}.json`), horizonte };
    }
    const candidatas = indice.fechas.filter((f) => f <= fecha);
    const elegida = candidatas.length ? candidatas[candidatas.length - 1] : indice.fechas[0];
    return { archivo: await this.json<ArchivoRiesgo>(`riesgo/${elegida}.json`), horizonte: 0 };
  }

  private aplicarHorizonte(p: RiskProps, horizonte: number): RiskProps {
    if (!horizonte) return p;
    const f = p.pronostico.find((x) => x.horizonte_dias === horizonte);
    return f ? { ...p, irv: f.irv, nivel: irvANivel(f.irv) } : p;
  }

  private unir(
    geo: FeatureCollection<GeoProps>,
    valores: Record<string, RiskProps>,
    horizonte: number,
    filtro?: (p: GeoProps) => boolean
  ): FeatureCollection<RiskProps> {
    const features: GeoFeature<RiskProps>[] = [];
    for (const f of geo.features) {
      if (filtro && !filtro(f.properties)) continue;
      const v = valores[f.properties.id];
      if (!v) continue;
      features.push({ type: "Feature", id: f.properties.id, geometry: f.geometry, properties: this.aplicarHorizonte(v, horizonte) });
    }
    return { type: "FeatureCollection", features };
  }

  getMeta(): Promise<Meta> {
    return this.conRespaldo(() => this.json<Meta>("meta.json"), () => this.respaldo.getMeta());
  }

  getMunicipios(fecha: string): Promise<FeatureCollection<RiskProps>> {
    return this.conRespaldo(
      async () => {
        const [geo, { archivo, horizonte }] = await Promise.all([
          this.json<FeatureCollection<GeoProps>>("geo/municipios.json"),
          this.resolverFecha(fecha),
        ]);
        return this.unir(geo, archivo.municipios, horizonte);
      },
      () => this.respaldo.getMunicipios(fecha)
    );
  }

  getColonias(municipioId: string, fecha: string): Promise<FeatureCollection<RiskProps>> {
    return this.conRespaldo(
      async () => {
        const [geo, { archivo, horizonte }] = await Promise.all([
          this.json<FeatureCollection<GeoProps>>("geo/colonias.json"),
          this.resolverFecha(fecha),
        ]);
        // Para el municipio piloto se muestran todas las colonias de la zona metropolitana
        const todas = municipioId === "31050";
        return this.unir(geo, archivo.colonias, horizonte, (p) => todas || p.municipio_id === municipioId);
      },
      () => this.respaldo.getColonias(municipioId, fecha)
    );
  }

  getSerie(id: string): Promise<SeriePunto[]> {
    return this.conRespaldo(
      () => this.json<SeriePunto[]>(`series/${encodeURIComponent(id)}.json`),
      () => this.respaldo.getSerie(id)
    );
  }

  /**
   * Simulación ilustrativa sobre el pronóstico real: eliminar criaderos reduce el riesgo de las
   * zonas elegidas de forma progresiva a partir de la semana de intervención.
   */
  simular(params: SimulacionParams): Promise<SimulacionResultado> {
    return this.conRespaldo(
      async () => {
        const indice = await this.json<IndiceRiesgo>("riesgo/index.json");
        const archivo = await this.json<ArchivoRiesgo>(`riesgo/${indice.vigente}.json`);
        const todas = { ...archivo.municipios, ...archivo.colonias };
        let zonas = params.zonaIds.map((id) => todas[id]).filter(Boolean) as RiskProps[];
        if (!zonas.length) {
          zonas = Object.values(archivo.colonias).sort((a, b) => b.irv - a.irv).slice(0, 10);
        }
        const hoy = getHoyMeridaIso();
        const factor = Math.max(0, Math.min(1, params.porcentajeEliminacion / 100));
        const poblacion = zonas.reduce((s, z) => s + (z.poblacion ?? 0), 0) || 10000;
        // Tasa base aproximada: con IRV 100 se esperan ~25 casos semanales por cada 100 mil habitantes
        const casosPorPunto = (poblacion / 1e5) * 0.25;
        let evitados = 0;
        let sumaReduccion = 0;
        const curva = [0, 7, 14, 21].map((dias, idx) => {
          const irvSin =
            zonas.reduce((s, z) => s + (dias === 0 ? z.irv : z.pronostico.find((p) => p.horizonte_dias === dias)?.irv ?? z.irv), 0) /
            zonas.length;
          const activas = Math.max(0, idx - params.semanaIntervencion + 1);
          const descuento = activas > 0 ? factor * Math.min(0.6, 0.22 * activas + 0.15) : 0;
          const irvCon = irvSin * (1 - descuento);
          const casosSin = Math.round(irvSin * casosPorPunto);
          const casosCon = Math.round(irvCon * casosPorPunto);
          evitados += casosSin - casosCon;
          sumaReduccion += irvSin - irvCon;
          const fecha = new Date(Date.parse(`${hoy}T12:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10);
          return {
            semanaLabel: dias === 0 ? "Hoy" : `+${dias}d`,
            fecha,
            irvSinIntervencion: Math.round(irvSin),
            irvConIntervencion: Math.round(irvCon),
            casosSinIntervencion: casosSin,
            casosConIntervencion: casosCon,
          };
        });
        return {
          es_ilustrativa: true,
          casos_evitados: Math.max(0, evitados),
          reduccion_irv_promedio: Math.round((sumaReduccion / curva.length) * 10) / 10,
          curva,
        };
      },
      () => this.respaldo.simular(params)
    );
  }
}
