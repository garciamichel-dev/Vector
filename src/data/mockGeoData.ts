import type { PuntoInfraestructura } from "./types";

export interface ZonaSeed {
  id: string;
  nombre: string;
  tipo: "municipio" | "colonia";
  municipioPadre?: string;
  centro: [number, number]; // [lng, lat]
  radioLng: number;
  radioLat: number;
  baseIrv: number;
  baseClima: number;
  baseCasos: number;
  baseEstructura: number;
  baseReportes: number;
  sensibilidadLluvia: number; // 0.5 a 1.8
  poblacion: number;
  escuelas: number;
  clinicas: number;
  coordinates: number[][][];
}

/** Crea un polígono orgánico hexagonal/heptagonal determinista alrededor de un centro. */
function crearPoligonoZona(
  centro: [number, number],
  radioLng: number,
  radioLat: number,
  seed: number
): number[][][] {
  const vertices = 7;
  const ring: number[][] = [];
  for (let i = 0; i < vertices; i++) {
    const angulo = (i / vertices) * Math.PI * 2 + (seed % 7) * 0.14;
    const variacion = 0.86 + (((seed * (i + 3)) % 17) / 17) * 0.24;
    const lng = Number((centro[0] + Math.cos(angulo) * radioLng * variacion).toFixed(5));
    const lat = Number((centro[1] + Math.sin(angulo) * radioLat * variacion).toFixed(5));
    ring.push([lng, lat]);
  }
  ring.push([...ring[0]]);
  return [ring];
}

/** Los 10 municipios principales de Yucatán para el piloto de demostración. */
const MUNICIPIOS_BASE: ZonaSeed[] = [
  {
    id: "31050",
    nombre: "Mérida",
    tipo: "municipio",
    centro: [-89.622, 20.975],
    radioLng: 0.145,
    radioLat: 0.128,
    baseIrv: 64,
    baseClima: 74,
    baseCasos: 62,
    baseEstructura: 58,
    baseReportes: 61,
    sensibilidadLluvia: 1.35,
    poblacion: 995129,
    escuelas: 486,
    clinicas: 84,
    coordinates: [],
  },
  {
    id: "31041",
    nombre: "Kanasín",
    tipo: "municipio",
    centro: [-89.515, 20.935],
    radioLng: 0.068,
    radioLat: 0.062,
    baseIrv: 74,
    baseClima: 76,
    baseCasos: 75,
    baseEstructura: 78,
    baseReportes: 66,
    sensibilidadLluvia: 1.5,
    poblacion: 141939,
    escuelas: 68,
    clinicas: 11,
    coordinates: [],
  },
  {
    id: "31101",
    nombre: "Umán",
    tipo: "municipio",
    centro: [-89.765, 20.885],
    radioLng: 0.088,
    radioLat: 0.078,
    baseIrv: 56,
    baseClima: 70,
    baseCasos: 51,
    baseEstructura: 60,
    baseReportes: 44,
    sensibilidadLluvia: 1.3,
    poblacion: 69147,
    escuelas: 42,
    clinicas: 8,
    coordinates: [],
  },
  {
    id: "31059",
    nombre: "Progreso",
    tipo: "municipio",
    centro: [-89.665, 21.265],
    radioLng: 0.115,
    radioLat: 0.055,
    baseIrv: 48,
    baseClima: 66,
    baseCasos: 41,
    baseEstructura: 52,
    baseReportes: 36,
    sensibilidadLluvia: 1.25,
    poblacion: 66008,
    escuelas: 39,
    clinicas: 9,
    coordinates: [],
  },
  {
    id: "31038",
    nombre: "Hunucmá",
    tipo: "municipio",
    centro: [-89.895, 21.022],
    radioLng: 0.095,
    radioLat: 0.085,
    baseIrv: 38,
    baseClima: 62,
    baseCasos: 31,
    baseEstructura: 44,
    baseReportes: 22,
    sensibilidadLluvia: 1.1,
    poblacion: 35137,
    escuelas: 24,
    clinicas: 5,
    coordinates: [],
  },
  {
    id: "31052",
    nombre: "Motul",
    tipo: "municipio",
    centro: [-89.283, 21.095],
    radioLng: 0.092,
    radioLat: 0.082,
    baseIrv: 44,
    baseClima: 64,
    baseCasos: 38,
    baseEstructura: 46,
    baseReportes: 29,
    sensibilidadLluvia: 1.15,
    poblacion: 37804,
    escuelas: 28,
    clinicas: 6,
    coordinates: [],
  },
  {
    id: "31089",
    nombre: "Ticul",
    tipo: "municipio",
    centro: [-89.534, 20.398],
    radioLng: 0.105,
    radioLat: 0.088,
    baseIrv: 53,
    baseClima: 68,
    baseCasos: 49,
    baseEstructura: 54,
    baseReportes: 41,
    sensibilidadLluvia: 1.35,
    poblacion: 40495,
    escuelas: 31,
    clinicas: 6,
    coordinates: [],
  },
  {
    id: "31079",
    nombre: "Tekax",
    tipo: "municipio",
    centro: [-89.285, 20.203],
    radioLng: 0.125,
    radioLat: 0.105,
    baseIrv: 61,
    baseClima: 73,
    baseCasos: 58,
    baseEstructura: 62,
    baseReportes: 49,
    sensibilidadLluvia: 1.45,
    poblacion: 45062,
    escuelas: 35,
    clinicas: 7,
    coordinates: [],
  },
  {
    id: "31102",
    nombre: "Valladolid",
    tipo: "municipio",
    centro: [-88.202, 20.69],
    radioLng: 0.135,
    radioLat: 0.11,
    baseIrv: 71,
    baseClima: 79,
    baseCasos: 69,
    baseEstructura: 66,
    baseReportes: 64,
    sensibilidadLluvia: 1.55,
    poblacion: 85460,
    escuelas: 57,
    clinicas: 12,
    coordinates: [],
  },
  {
    id: "31096",
    nombre: "Tizimín",
    tipo: "municipio",
    centro: [-88.151, 21.142],
    radioLng: 0.145,
    radioLat: 0.115,
    baseIrv: 23,
    baseClima: 52,
    baseCasos: 18,
    baseEstructura: 30,
    baseReportes: 14,
    sensibilidadLluvia: 0.85,
    poblacion: 80672,
    escuelas: 52,
    clinicas: 10,
    coordinates: [],
  },
];

export const MUNICIPIOS_SEED: ZonaSeed[] = MUNICIPIOS_BASE.map((m, idx) => ({
  ...m,
  coordinates: crearPoligonoZona(m.centro, m.radioLng, m.radioLat, idx + 11),
}));

interface ColoniaDefinicion {
  id: string;
  nombre: string;
  lng: number;
  lat: number;
  baseIrv: number;
  estructura: number;
  reportes: number;
  sensibilidad: number;
  poblacion: number;
  escuelas: number;
  clinicas: number;
}

const COLONIAS_MERIDA_RAW: ColoniaDefinicion[] = [
  { id: "31050-001", nombre: "Centro", lng: -89.6238, lat: 20.9674, baseIrv: 58, estructura: 62, reportes: 64, sensibilidad: 1.2, poblacion: 34200, escuelas: 18, clinicas: 6 },
  { id: "31050-002", nombre: "García Ginerés", lng: -89.6395, lat: 20.9852, baseIrv: 46, estructura: 41, reportes: 49, sensibilidad: 1.1, poblacion: 19800, escuelas: 9, clinicas: 3 },
  { id: "31050-003", nombre: "Francisco de Montejo", lng: -89.6442, lat: 21.0285, baseIrv: 41, estructura: 34, reportes: 46, sensibilidad: 1.05, poblacion: 38500, escuelas: 14, clinicas: 3 },
  { id: "31050-004", nombre: "Chuburná de Hidalgo", lng: -89.6365, lat: 21.0085, baseIrv: 54, estructura: 52, reportes: 57, sensibilidad: 1.25, poblacion: 29400, escuelas: 11, clinicas: 2 },
  { id: "31050-005", nombre: "Pacabtún", lng: -89.5675, lat: 20.9712, baseIrv: 72, estructura: 74, reportes: 71, sensibilidad: 1.45, poblacion: 24100, escuelas: 8, clinicas: 2 },
  { id: "31050-006", nombre: "Ciudad Caucel", lng: -89.7015, lat: 20.9965, baseIrv: 63, estructura: 55, reportes: 68, sensibilidad: 1.4, poblacion: 68400, escuelas: 21, clinicas: 4 },
  { id: "31050-007", nombre: "Mulsay", lng: -89.6625, lat: 20.9555, baseIrv: 68, estructura: 71, reportes: 65, sensibilidad: 1.38, poblacion: 31200, escuelas: 10, clinicas: 2 },
  { id: "31050-008", nombre: "Emiliano Zapata Sur", lng: -89.6225, lat: 20.9225, baseIrv: 82, estructura: 86, reportes: 79, sensibilidad: 1.65, poblacion: 36900, escuelas: 12, clinicas: 2 },
  { id: "31050-009", nombre: "Altabrisa", lng: -89.5855, lat: 21.0165, baseIrv: 24, estructura: 18, reportes: 26, sensibilidad: 0.8, poblacion: 14500, escuelas: 7, clinicas: 4 },
  { id: "31050-010", nombre: "Cholul", lng: -89.5695, lat: 21.0395, baseIrv: 36, estructura: 32, reportes: 38, sensibilidad: 1.15, poblacion: 18700, escuelas: 6, clinicas: 1 },
  { id: "31050-011", nombre: "Las Américas", lng: -89.6585, lat: 21.0595, baseIrv: 44, estructura: 35, reportes: 51, sensibilidad: 1.2, poblacion: 41200, escuelas: 11, clinicas: 2 },
  { id: "31050-012", nombre: "Pensiones", lng: -89.6495, lat: 20.9885, baseIrv: 39, estructura: 36, reportes: 42, sensibilidad: 1.0, poblacion: 21600, escuelas: 8, clinicas: 3 },
  { id: "31050-013", nombre: "Itzimná", lng: -89.6115, lat: 20.9915, baseIrv: 33, estructura: 29, reportes: 35, sensibilidad: 0.95, poblacion: 16400, escuelas: 8, clinicas: 2 },
  { id: "31050-014", nombre: "Bojórquez", lng: -89.6575, lat: 20.9715, baseIrv: 61, estructura: 64, reportes: 58, sensibilidad: 1.3, poblacion: 17300, escuelas: 6, clinicas: 1 },
  { id: "31050-015", nombre: "Yucalpetén", lng: -89.6695, lat: 20.9785, baseIrv: 53, estructura: 56, reportes: 50, sensibilidad: 1.22, poblacion: 22800, escuelas: 7, clinicas: 2 },
  { id: "31050-016", nombre: "Juan Pablo II", lng: -89.6775, lat: 20.9615, baseIrv: 75, estructura: 76, reportes: 74, sensibilidad: 1.5, poblacion: 39600, escuelas: 12, clinicas: 2 },
  { id: "31050-017", nombre: "Vergel", lng: -89.5745, lat: 20.9465, baseIrv: 78, estructura: 81, reportes: 73, sensibilidad: 1.55, poblacion: 33800, escuelas: 11, clinicas: 2 },
  { id: "31050-018", nombre: "Fidel Velázquez", lng: -89.5785, lat: 20.9685, baseIrv: 65, estructura: 66, reportes: 63, sensibilidad: 1.35, poblacion: 20400, escuelas: 7, clinicas: 1 },
  { id: "31050-019", nombre: "San Antonio Xluch", lng: -89.6295, lat: 20.9105, baseIrv: 84, estructura: 88, reportes: 76, sensibilidad: 1.68, poblacion: 28900, escuelas: 9, clinicas: 1 },
  { id: "31050-020", nombre: "Los Héroes", lng: -89.5435, lat: 20.9855, baseIrv: 51, estructura: 48, reportes: 54, sensibilidad: 1.25, poblacion: 27100, escuelas: 8, clinicas: 1 },
  { id: "31050-021", nombre: "Dzityá", lng: -89.6695, lat: 21.0445, baseIrv: 29, estructura: 26, reportes: 31, sensibilidad: 1.0, poblacion: 13200, escuelas: 5, clinicas: 1 },
  { id: "31050-022", nombre: "Temozón Norte", lng: -89.6075, lat: 21.0535, baseIrv: 21, estructura: 17, reportes: 24, sensibilidad: 0.75, poblacion: 12900, escuelas: 6, clinicas: 1 },
  { id: "31050-023", nombre: "Montes de Amé", lng: -89.6115, lat: 21.0285, baseIrv: 22, estructura: 19, reportes: 22, sensibilidad: 0.8, poblacion: 15100, escuelas: 7, clinicas: 2 },
  { id: "31050-024", nombre: "Campestre", lng: -89.6195, lat: 21.0065, baseIrv: 28, estructura: 24, reportes: 29, sensibilidad: 0.9, poblacion: 11800, escuelas: 5, clinicas: 2 },
  { id: "31050-025", nombre: "México", lng: -89.6095, lat: 20.9995, baseIrv: 31, estructura: 27, reportes: 33, sensibilidad: 0.92, poblacion: 14700, escuelas: 6, clinicas: 1 },
  { id: "31050-026", nombre: "Miguel Alemán", lng: -89.5965, lat: 20.9885, baseIrv: 42, estructura: 39, reportes: 44, sensibilidad: 1.08, poblacion: 16200, escuelas: 6, clinicas: 2 },
  { id: "31050-027", nombre: "Gustavo Díaz Ordaz", lng: -89.5895, lat: 20.9995, baseIrv: 47, estructura: 43, reportes: 48, sensibilidad: 1.12, poblacion: 18100, escuelas: 7, clinicas: 1 },
  { id: "31050-028", nombre: "Las Brisas", lng: -89.5815, lat: 20.9885, baseIrv: 56, estructura: 54, reportes: 55, sensibilidad: 1.24, poblacion: 21900, escuelas: 7, clinicas: 2 },
  { id: "31050-029", nombre: "Nora Quintana", lng: -89.6545, lat: 20.9945, baseIrv: 49, estructura: 47, reportes: 51, sensibilidad: 1.18, poblacion: 15900, escuelas: 5, clinicas: 1 },
  { id: "31050-030", nombre: "Xoclán", lng: -89.6565, lat: 20.9465, baseIrv: 66, estructura: 69, reportes: 61, sensibilidad: 1.36, poblacion: 23700, escuelas: 8, clinicas: 1 },
  { id: "31050-031", nombre: "Melchor Ocampo", lng: -89.5665, lat: 20.9615, baseIrv: 69, estructura: 72, reportes: 64, sensibilidad: 1.42, poblacion: 19400, escuelas: 6, clinicas: 1 },
  { id: "31050-032", nombre: "Santa Rosa", lng: -89.6155, lat: 20.9445, baseIrv: 62, estructura: 65, reportes: 59, sensibilidad: 1.32, poblacion: 24500, escuelas: 9, clinicas: 2 },
  { id: "31050-033", nombre: "Cinco Colonias", lng: -89.6175, lat: 20.9335, baseIrv: 73, estructura: 77, reportes: 69, sensibilidad: 1.48, poblacion: 26300, escuelas: 8, clinicas: 2 },
  { id: "31050-034", nombre: "San José Tecoh", lng: -89.6075, lat: 20.9185, baseIrv: 79, estructura: 83, reportes: 72, sensibilidad: 1.58, poblacion: 31400, escuelas: 10, clinicas: 2 },
  { id: "31050-035", nombre: "Roble Agrícola", lng: -89.6445, lat: 20.9225, baseIrv: 71, estructura: 74, reportes: 66, sensibilidad: 1.46, poblacion: 22100, escuelas: 7, clinicas: 1 },
  { id: "31050-036", nombre: "Cordemex", lng: -89.6245, lat: 21.0315, baseIrv: 35, estructura: 31, reportes: 37, sensibilidad: 0.98, poblacion: 17600, escuelas: 8, clinicas: 2 },
  { id: "31050-037", nombre: "Sodzil Norte", lng: -89.6185, lat: 21.0415, baseIrv: 24, estructura: 21, reportes: 26, sensibilidad: 0.85, poblacion: 14100, escuelas: 5, clinicas: 1 },
  { id: "31050-038", nombre: "Jardines del Norte", lng: -89.6045, lat: 21.0115, baseIrv: 32, estructura: 28, reportes: 34, sensibilidad: 0.92, poblacion: 13800, escuelas: 5, clinicas: 1 },
  { id: "31050-039", nombre: "Lindavista", lng: -89.6465, lat: 21.0035, baseIrv: 43, estructura: 38, reportes: 45, sensibilidad: 1.06, poblacion: 15200, escuelas: 6, clinicas: 1 },
  { id: "31050-040", nombre: "Wallis", lng: -89.5875, lat: 20.9615, baseIrv: 59, estructura: 61, reportes: 56, sensibilidad: 1.28, poblacion: 18600, escuelas: 6, clinicas: 1 },
];

export const COLONIAS_MERIDA_SEED: ZonaSeed[] = COLONIAS_MERIDA_RAW.map((c, idx) => ({
  id: c.id,
  nombre: c.nombre,
  tipo: "colonia",
  municipioPadre: "31050",
  centro: [c.lng, c.lat],
  radioLng: 0.0085,
  radioLat: 0.0072,
  baseIrv: c.baseIrv,
  baseClima: Math.min(95, Math.round(58 + c.sensibilidad * 14)),
  baseCasos: Math.max(10, Math.round(c.baseIrv * 0.9)),
  baseEstructura: c.estructura,
  baseReportes: c.reportes,
  sensibilidadLluvia: c.sensibilidad,
  poblacion: c.poblacion,
  escuelas: c.escuelas,
  clinicas: c.clinicas,
  coordinates: crearPoligonoZona([c.lng, c.lat], 0.0086, 0.0073, idx + 41),
}));

/** Escuelas y clínicas de referencia para la capa de infraestructura vulnerable. */
export const PUNTOS_INFRAESTRUCTURA: PuntoInfraestructura[] = [
  { id: "inf-1", nombre: "Hospital General Agustín O'Horán", tipo: "clinica", lat: 20.9665, lng: -89.6358, coloniaNombre: "Centro" },
  { id: "inf-2", nombre: "IMSS UMF 59 Pacabtún", tipo: "clinica", lat: 20.9718, lng: -89.5662, coloniaNombre: "Pacabtún" },
  { id: "inf-3", nombre: "Centro de Salud Emiliano Zapata Sur", tipo: "clinica", lat: 20.9234, lng: -89.6211, coloniaNombre: "Emiliano Zapata Sur" },
  { id: "inf-4", nombre: "Clínica ISSSTE Lindavista", tipo: "clinica", lat: 21.0031, lng: -89.6458, coloniaNombre: "Lindavista" },
  { id: "inf-5", nombre: "Hospital Regional de Alta Especialidad", tipo: "clinica", lat: 21.0158, lng: -89.5842, coloniaNombre: "Altabrisa" },
  { id: "inf-6", nombre: "IMSS UMF 20 Ciudad Caucel", tipo: "clinica", lat: 20.9968, lng: -89.6992, coloniaNombre: "Ciudad Caucel" },
  { id: "inf-7", nombre: "Centro de Salud Vergel", tipo: "clinica", lat: 20.9469, lng: -89.5754, coloniaNombre: "Vergel" },
  { id: "inf-8", nombre: "IMSS UMF 57 Juan Pablo II", tipo: "clinica", lat: 20.9612, lng: -89.6761, coloniaNombre: "Juan Pablo II" },
  { id: "inf-9", nombre: "Esc. Prim. Eligio Ancona", tipo: "escuela", lat: 20.9688, lng: -89.6215, coloniaNombre: "Centro" },
  { id: "inf-10", nombre: "Sec. Fed. No. 5 Chuburná", tipo: "escuela", lat: 21.0089, lng: -89.6351, coloniaNombre: "Chuburná de Hidalgo" },
  { id: "inf-11", nombre: "Esc. Prim. Benito Juárez Mulsay", tipo: "escuela", lat: 20.9558, lng: -89.6612, coloniaNombre: "Mulsay" },
  { id: "inf-12", nombre: "Esc. Prim. Revolución San Antonio Xluch", tipo: "escuela", lat: 20.9112, lng: -89.6288, coloniaNombre: "San Antonio Xluch" },
  { id: "inf-13", nombre: "Sec. Téc. 66 San José Tecoh", tipo: "escuela", lat: 20.9191, lng: -89.6082, coloniaNombre: "San José Tecoh" },
  { id: "inf-14", nombre: "Esc. Prim. Francisco de Montejo", tipo: "escuela", lat: 21.0291, lng: -89.6438, coloniaNombre: "Francisco de Montejo" },
  { id: "inf-15", nombre: "Preparatoria Estatal No. 3 Kanasín", tipo: "escuela", lat: 20.9355, lng: -89.5568, coloniaNombre: "Kanasín" },
  { id: "inf-16", nombre: "Centro de Salud Kanasín", tipo: "clinica", lat: 20.9341, lng: -89.5542, coloniaNombre: "Kanasín" },
];
