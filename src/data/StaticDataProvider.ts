import { baseDatos, CANDIDATAS_DATOS } from "../config/datos";
import { irvANivel } from "../config/semaforo";
import { getHoyMeridaIso } from "../utils/fechas";
import type { DataProvider } from "./DataProvider";
import { MockDataProvider } from "./MockDataProvider";
import type {
  FeatureCollection,
  GeoFeature,
  IndiceZona,
  Meta,
  PuntoInfraestructura,
  RiskProps,
  SeriePunto,
  SimulacionParams,
  SimulacionResultado,
} from "./types";

/**
 * Proveedor de datos reales generados por el pipeline de Python (carpeta pipeline/).
 * GitHub Actions publica archivos JSON estáticos en public/data/v1/ cada día:
 *   meta.json · geo/municipios.json · geo/colonias/<mun>.json · geo/indice.json ·
 *   riesgo/index.json · riesgo/AAAA-MM-DD/municipios.json · riesgo/AAAA-MM-DD/colonias/<mun>.json ·
 *   series/<municipio>.json (la serie de una colonia = serie municipal + ajuste_irv)
 * Si los archivos no están disponibles, cae a MockDataProvider y la app vuelve a mostrar
 * la etiqueta "DATOS DE DEMOSTRACIÓN".
 */

interface IndiceRiesgo {
  vigente: string;
  fechas: string[];
}

type ValoresRiesgo = Record<string, RiskProps>;

type GeoProps = { id: string; nombre: string; municipio_id?: string };

const DIA_MS = 24 * 60 * 60 * 1000;
const LOCAL = CANDIDATAS_DATOS[CANDIDATAS_DATOS.length - 1];
const MUNICIPIO_PREDETERMINADO = "31050"; // Mérida

function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DIA_MS);
}

export class StaticDataProvider implements DataProvider {
  /** Ubicación fija (VITE_DATOS_URL); si no hay, se usa la que resuelva baseDatos(). */
  private readonly baseFija: string | null;
  private readonly cache = new Map<string, Promise<unknown>>();
  private readonly respaldo = new MockDataProvider();
  /** true si no se encontraron los datos reales y se está usando el respaldo de demostración. */
  enRespaldo = false;

  constructor(base?: string) {
    this.baseFija = base ? base.replace(/\/+$/, "") : null;
  }

  private async leer<T>(base: string, ruta: string): Promise<T> {
    const r = await fetch(`${base}/${ruta}`);
    if (!r.ok) throw new Error(`No se encontró ${ruta} en ${base} (${r.status})`);
    return (await r.json()) as T;
  }

  private json<T>(ruta: string): Promise<T> {
    if (!this.cache.has(ruta)) {
      const p = (async () => {
        const base = this.baseFija ?? (await baseDatos());
        try {
          return await this.leer<T>(base, ruta);
        } catch (e) {
          // Falla puntual del repositorio remoto (p. ej. límite de solicitudes): usar la copia del sitio
          if (base !== LOCAL) {
            try {
              return await this.leer<T>(LOCAL, ruta);
            } catch {
              /* sin copia local: se reporta el error original */
            }
          }
          throw e;
        }
      })();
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

  /** Semana registrada que corresponde a una fecha de la línea de tiempo y, si es futura, el horizonte. */
  private async resolverFecha(fecha: string): Promise<{ semana: string; horizonte: number }> {
    const indice = await this.json<IndiceRiesgo>("riesgo/index.json");
    const diff = diasEntre(getHoyMeridaIso(), fecha);
    if (diff > 0) {
      const horizonte = [7, 14, 21].reduce((m, h) => (Math.abs(h - diff) < Math.abs(m - diff) ? h : m), 7);
      return { semana: indice.vigente, horizonte };
    }
    const candidatas = indice.fechas.filter((f) => f <= fecha && f <= indice.vigente);
    const semana = candidatas.length ? candidatas[candidatas.length - 1] : indice.fechas[0];
    return { semana, horizonte: 0 };
  }

  /** Colonias de un municipio en una semana; si el municipio no tiene archivo, colección vacía. */
  private async coloniasDe(municipioId: string, semana: string): Promise<{ geo: FeatureCollection<GeoProps>; valores: ValoresRiesgo }> {
    const vacio = { geo: { type: "FeatureCollection" as const, features: [] }, valores: {} };
    try {
      const [geo, valores] = await Promise.all([
        this.json<FeatureCollection<GeoProps>>(`geo/colonias/${municipioId}.json`),
        this.json<ValoresRiesgo>(`riesgo/${semana}/colonias/${municipioId}.json`),
      ]);
      return { geo, valores };
    } catch {
      return vacio;
    }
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
      // El nombre vigente viene de la geometría (las semanas congeladas pueden traer nombres anteriores)
      const props = { ...this.aplicarHorizonte(v, horizonte), nombre: f.properties.nombre || v.nombre };
      features.push({ type: "Feature", id: f.properties.id, geometry: f.geometry, properties: props });
    }
    return { type: "FeatureCollection", features };
  }

  getMeta(): Promise<Meta> {
    return this.conRespaldo(() => this.json<Meta>("meta.json"), () => this.respaldo.getMeta());
  }

  getMunicipios(fecha: string): Promise<FeatureCollection<RiskProps>> {
    return this.conRespaldo(
      async () => {
        const [geo, { semana, horizonte }] = await Promise.all([
          this.json<FeatureCollection<GeoProps>>("geo/municipios.json"),
          this.resolverFecha(fecha),
        ]);
        const valores = await this.json<ValoresRiesgo>(`riesgo/${semana}/municipios.json`);
        return this.unir(geo, valores, horizonte);
      },
      () => this.respaldo.getMunicipios(fecha)
    );
  }

  getColonias(municipioId: string, fecha: string): Promise<FeatureCollection<RiskProps>> {
    return this.conRespaldo(
      async () => {
        const { semana, horizonte } = await this.resolverFecha(fecha);
        const { geo, valores } = await this.coloniasDe(municipioId, semana);
        return this.unir(geo, valores, horizonte);
      },
      () => this.respaldo.getColonias(municipioId, fecha)
    );
  }

  getSerie(id: string): Promise<SeriePunto[]> {
    return this.conRespaldo(
      async () => {
        const municipioId = id.slice(0, 5); // la clave de toda AGEB inicia con la del municipio
        const serie = await this.json<SeriePunto[]>(`series/${municipioId}.json`);
        if (id.length <= 5) return serie;
        const indice = await this.json<IndiceRiesgo>("riesgo/index.json");
        const { valores } = await this.coloniasDe(municipioId, indice.vigente);
        const ajuste = valores[id]?.ajuste_irv ?? 0;
        return serie.map((p) => ({
          ...p,
          irv: Math.max(0, Math.min(100, Math.round(p.irv + ajuste))),
          casos: undefined,
        }));
      },
      () => this.respaldo.getSerie(id)
    );
  }

  getInfraestructura(): Promise<PuntoInfraestructura[]> {
    return this.conRespaldo(
      async () => {
        const filas = await this.json<[string, string, number, number, string][]>("geo/infraestructura.json");
        return filas.map(([tipo, nombre, lng, lat, municipio], i) => ({
          id: `osm-${i}`,
          nombre: nombre || (tipo === "escuela" ? "Escuela" : "Clínica"),
          tipo: tipo === "escuela" ? "escuela" : "clinica",
          lat,
          lng,
          coloniaNombre: municipio,
        }));
      },
      () => this.respaldo.getInfraestructura()
    );
  }

  async getIndiceColonias(): Promise<IndiceZona[]> {
    if (this.enRespaldo) return [];
    try {
      const filas = await this.json<[string, string, string, number, number][]>("geo/indice.json");
      return filas.map(([id, nombre, municipio_id, lng, lat]) => ({ id, nombre, municipio_id, lng, lat }));
    } catch {
      return [];
    }
  }

  /**
   * Simulación ilustrativa sobre el pronóstico real: eliminar criaderos reduce el riesgo de las
   * zonas elegidas de forma progresiva a partir de la semana de intervención.
   */
  simular(params: SimulacionParams): Promise<SimulacionResultado> {
    return this.conRespaldo(
      async () => {
        const indice = await this.json<IndiceRiesgo>("riesgo/index.json");
        const municipios = await this.json<ValoresRiesgo>(`riesgo/${indice.vigente}/municipios.json`);
        const munIds = [...new Set(params.zonaIds.map((id) => id.slice(0, 5)))];
        const colonias: ValoresRiesgo = {};
        for (const m of munIds.length ? munIds : [MUNICIPIO_PREDETERMINADO]) {
          Object.assign(colonias, (await this.coloniasDe(m, indice.vigente)).valores);
        }
        const todas = { ...municipios, ...colonias };
        let zonas = params.zonaIds.map((id) => todas[id]).filter(Boolean) as RiskProps[];
        if (!zonas.length) {
          zonas = Object.values(colonias).sort((a, b) => b.irv - a.irv).slice(0, 10);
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
