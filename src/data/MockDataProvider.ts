import { irvANivel } from "../config/semaforo";
import { getHoyMeridaIso } from "../utils/fechas";
import type { DataProvider } from "./DataProvider";
import { COLONIAS_MERIDA_SEED, MUNICIPIOS_SEED, PUNTOS_INFRAESTRUCTURA, type ZonaSeed } from "./mockGeoData";
import type {
  FeatureCollection,
  Meta,
  PuntoInfraestructura,
  RiskProps,
  SeriePunto,
  SimulacionParams,
  SimulacionResultado,
} from "./types";

/** Desplazamientos temporales respecto a Hoy para calcular variación coherente tras lluvias. */
function calcularDeltaLluvia(diasDesdeHoy: number, sensibilidad: number, seedHash: number): number {
  // Onda estacional simulada: lluvias intensas hace 14 días y repunte proyectado a +14/+21 días.
  const semana = diasDesdeHoy / 7;
  const ondaLluvia =
    Math.sin((semana + 2.4) * 0.65) * 9.5 +
    (semana >= 1 ? semana * 3.2 : 0) +
    (semana === -2 ? 5.5 : 0);
  const variacionZona = ((seedHash % 5) - 2) * 1.4;
  return ondaLluvia * sensibilidad + variacionZona;
}

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) % 997;
  }
  return h;
}

function clamp(n: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function construirPropsParaFecha(seed: ZonaSeed, diasDesdeHoy: number): RiskProps {
  const h = hashId(seed.id);
  const delta = calcularDeltaLluvia(diasDesdeHoy, seed.sensibilidadLluvia, h);
  const irv = clamp(seed.baseIrv + delta, 5, 98);
  const irvPrev = clamp(seed.baseIrv + calcularDeltaLluvia(diasDesdeHoy - 7, seed.sensibilidadLluvia, h), 5, 98);
  const diff = irv - irvPrev;
  const tendencia: RiskProps["tendencia"] = diff >= 3 ? "sube" : diff <= -3 ? "baja" : "estable";

  const pronostico: RiskProps["pronostico"] = ([7, 14, 21] as const).map((horizonte) => {
    const futuroIrv = clamp(
      seed.baseIrv + calcularDeltaLluvia(diasDesdeHoy + horizonte, seed.sensibilidadLluvia, h),
      5,
      98
    );
    return {
      horizonte_dias: horizonte,
      irv: futuroIrv,
      nivel: irvANivel(futuroIrv),
    };
  });

  const esMunicipio = seed.tipo === "municipio";
  return {
    id: seed.id,
    nombre: seed.nombre,
    tipo: seed.tipo,
    irv,
    nivel: irvANivel(irv),
    tendencia,
    componentes: {
      clima: clamp(seed.baseClima + delta * 0.7, 10, 99),
      casos: clamp(seed.baseCasos + delta * 0.85, 5, 98),
      estructura: seed.baseEstructura,
      reportes: clamp(seed.baseReportes + delta * 0.5, 5, 96),
    },
    casos_semana: esMunicipio
      ? Math.max(1, Math.round((irv / 100) * (seed.poblacion / 14000)))
      : undefined,
    poblacion: seed.poblacion,
    escuelas_cercanas: seed.escuelas,
    clinicas_cercanas: seed.clinicas,
    es_estimacion: !esMunicipio,
    pronostico,
  };
}

function calcularDiasDesdeHoy(fechaIso: string): number {
  const hoyIso = getHoyMeridaIso();
  const msHoy = new Date(`${hoyIso}T12:00:00Z`).getTime();
  const msTarget = new Date(`${fechaIso}T12:00:00Z`).getTime();
  if (Number.isNaN(msTarget)) return 0;
  return Math.round((msTarget - msHoy) / (24 * 60 * 60 * 1000));
}

export class MockDataProvider implements DataProvider {
  async getMeta(): Promise<Meta> {
    const ahora = new Date();
    const hace3h = new Date(ahora.getTime() - 3 * 60 * 60 * 1000).toISOString();
    const hace6h = new Date(ahora.getTime() - 6 * 60 * 60 * 1000).toISOString();
    const hace4d = new Date(ahora.getTime() - 4 * 24 * 60 * 60 * 1000).toISOString();
    const hace12m = new Date(ahora.getTime() - 12 * 60 * 1000).toISOString();
    const hace18h = new Date(ahora.getTime() - 18 * 60 * 60 * 1000).toISOString();

    return {
      generado_en: hace3h,
      region: "Mérida y Yucatán (Piloto)",
      fuentes: [
        {
          id: "nasa_clima",
          nombre: "NASA POWER (Temperatura y humedad)",
          ultima_actualizacion: hace6h,
          frecuencia: "diaria",
          estado: "al_dia",
        },
        {
          id: "nasa_lluvia",
          nombre: "NASA GPM IMERG (Lluvia satelital)",
          ultima_actualizacion: hace6h,
          frecuencia: "diaria",
          estado: "al_dia",
        },
        {
          id: "salud",
          nombre: "Secretaría de Salud / Sinave (Semana epidemiológica)",
          ultima_actualizacion: hace4d,
          frecuencia: "semanal",
          estado: "al_dia",
        },
        {
          id: "inegi",
          nombre: "INEGI (Marco geoestadístico y vivienda)",
          ultima_actualizacion: "2025-01-15T12:00:00-06:00",
          frecuencia: "estatica",
          estado: "al_dia",
        },
        {
          id: "reportes",
          nombre: "Reportes ciudadanos (VigiVector)",
          ultima_actualizacion: hace12m,
          frecuencia: "tiempo_real",
          estado: "al_dia",
        },
        {
          id: "brigadas",
          nombre: "Ovitrampas y brigadas municipales",
          ultima_actualizacion: hace18h,
          frecuencia: "diaria",
          estado: "al_dia",
        },
      ],
    };
  }

  async getMunicipios(fecha: string): Promise<FeatureCollection<RiskProps>> {
    const dias = calcularDiasDesdeHoy(fecha);
    return {
      type: "FeatureCollection",
      features: MUNICIPIOS_SEED.map((seed) => ({
        type: "Feature",
        id: seed.id,
        properties: construirPropsParaFecha(seed, dias),
        geometry: {
          type: "Polygon",
          coordinates: seed.coordinates,
        },
      })),
    };
  }

  async getColonias(municipioId: string, fecha: string): Promise<FeatureCollection<RiskProps>> {
    const dias = calcularDiasDesdeHoy(fecha);
    const filtradas =
      municipioId === "31050"
        ? COLONIAS_MERIDA_SEED
        : COLONIAS_MERIDA_SEED.filter((c) => c.municipioPadre === municipioId);

    return {
      type: "FeatureCollection",
      features: filtradas.map((seed) => ({
        type: "Feature",
        id: seed.id,
        properties: construirPropsParaFecha(seed, dias),
        geometry: {
          type: "Polygon",
          coordinates: seed.coordinates,
        },
      })),
    };
  }

  async getSerie(id: string): Promise<SeriePunto[]> {
    const seed =
      COLONIAS_MERIDA_SEED.find((c) => c.id === id) ??
      MUNICIPIOS_SEED.find((m) => m.id === id) ??
      COLONIAS_MERIDA_SEED[0];

    const hoyIso = getHoyMeridaIso();
    const baseMs = new Date(`${hoyIso}T12:00:00Z`).getTime();
    const offsets = [-56, -49, -42, -35, -28, -21, -14, -7, 0, 7, 14, 21];

    return offsets.map((dias) => {
      const dt = new Date(baseMs + dias * 24 * 60 * 60 * 1000);
      const fecha = dt.toISOString().slice(0, 10);
      const props = construirPropsParaFecha(seed, dias);
      return {
        fecha,
        irv: props.irv,
        casos: Math.max(1, Math.round((props.irv / 100) * (seed.poblacion / 12000))),
        es_pronostico: dias > 0,
      };
    });
  }

  async getInfraestructura(): Promise<PuntoInfraestructura[]> {
    return PUNTOS_INFRAESTRUCTURA;
  }

  async simular(params: SimulacionParams): Promise<SimulacionResultado> {
    const seleccionadas = COLONIAS_MERIDA_SEED.filter((c) =>
      params.zonaIds.includes(c.id)
    );
    const zonas =
      seleccionadas.length > 0 ? seleccionadas : COLONIAS_MERIDA_SEED.slice(0, 10);

    const hoyIso = getHoyMeridaIso();
    const baseMs = new Date(`${hoyIso}T12:00:00Z`).getTime();
    const horizontes = [0, 7, 14, 21, 28];
    const factorEliminacion = Math.max(0, Math.min(1, params.porcentajeEliminacion / 100));
    const poblacionTotal = zonas.reduce((acc, z) => acc + z.poblacion, 0);

    let casosEvitadosTotal = 0;
    let sumaReduccionIrv = 0;

    const curva = horizontes.map((dias, idx) => {
      const dt = new Date(baseMs + dias * 24 * 60 * 60 * 1000);
      const fecha = dt.toISOString().slice(0, 10);
      const semanaLabel = dias === 0 ? "Hoy" : `+${dias}d`;

      const irvBasePromedio =
        zonas.reduce((acc, z) => acc + construirPropsParaFecha(z, dias).irv, 0) /
        zonas.length;

      // Efecto progresivo a partir de la semana de intervención elegida (1=+7d, 2=+14d, 3=+21d).
      const semanasActivas = Math.max(0, idx - params.semanaIntervencion + 1);
      const factorDescuento =
        semanasActivas > 0
          ? factorEliminacion * Math.min(0.62, 0.24 * semanasActivas + 0.16)
          : 0;

      const irvCon = Math.max(8, Math.round(irvBasePromedio * (1 - factorDescuento)));
      const irvSin = Math.round(irvBasePromedio);

      const casosSin = Math.max(
        1,
        Math.round((irvSin / 100) * (poblacionTotal / 6200))
      );
      const casosCon = Math.max(
        1,
        Math.round((irvCon / 100) * (poblacionTotal / 6200))
      );

      casosEvitadosTotal += Math.max(0, casosSin - casosCon);
      sumaReduccionIrv += Math.max(0, irvSin - irvCon);

      return {
        semanaLabel,
        fecha,
        irvSinIntervencion: irvSin,
        irvConIntervencion: irvCon,
        casosSinIntervencion: casosSin,
        casosConIntervencion: casosCon,
      };
    });

    return {
      es_ilustrativa: true,
      casos_evitados: casosEvitadosTotal,
      reduccion_irv_promedio: Math.round(sumaReduccionIrv / horizontes.length),
      curva,
    };
  }
}
