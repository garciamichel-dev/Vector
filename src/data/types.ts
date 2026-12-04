/** Niveles del semáforo de riesgo vectorial. */
export type Nivel = "verde" | "amarillo" | "naranja" | "rojo";

/** Propiedades epidemiológicas de cada municipio o colonia. */
export interface RiskProps {
  id: string; // municipio: clave INEGI de 5 dígitos (Mérida = "31050"); colonia: clave AGEB/CVEGEO
  nombre: string;
  tipo: "municipio" | "colonia";
  irv: number; // Índice de Riesgo Vectorial, 0 a 100
  nivel: Nivel;
  tendencia: "sube" | "estable" | "baja";
  componentes: {
    clima: number;
    casos: number;
    estructura: number;
    reportes: number;
  }; // cada uno 0-100
  casos_semana?: number; // solo municipios
  poblacion?: number;
  escuelas_cercanas?: number;
  clinicas_cercanas?: number;
  es_estimacion: boolean; // true para colonias
  /** Solo colonias: diferencia de IRV respecto a su municipio (sirve para derivar su serie). */
  ajuste_irv?: number;
  /** Solo colonias: AGEB sin datos del Censo 2020; su vulnerabilidad se estimó con las AGEB vecinas. */
  estructura_imputada?: boolean;
  pronostico: { horizonte_dias: 7 | 14 | 21; irv: number; nivel: Nivel }[];
  /** Solo municipios (0.4): casos esperados por semana; cifra aproximada y muy incierta. */
  casos_pronostico?: { horizonte_dias: 7 | 14 | 21; casos: number }[];
  /** Solo municipios (0.4): el IRV a +14 días supera en más de 5 puntos al de hoy (señal validada). */
  riesgo_sube_14d?: boolean;
  /** Solo municipios (0.4): IRV a +14 días sin la regla de confirmación; ordena «Top municipios de la semana». */
  irv_14_orden?: number | null;
}

/** Entrada del índice de búsqueda de colonias (AGEB) de toda la región. */
export interface IndiceZona {
  id: string;
  nombre: string;
  municipio_id: string;
  lng: number;
  lat: number;
}

export interface FuenteMeta {
  id: "nasa_clima" | "nasa_lluvia" | "salud" | "inegi" | "reportes" | "brigadas";
  nombre: string;
  ultima_actualizacion: string; // ISO 8601 con zona horaria
  frecuencia: "tiempo_real" | "diaria" | "semanal" | "estatica";
  estado: "al_dia" | "retrasada" | "sin_datos";
}

export interface Meta {
  generado_en: string; // ISO 8601: fecha/hora de la última actualización del mapa
  region: string;
  fuentes: FuenteMeta[];
}

export interface SeriePunto {
  fecha: string;
  irv: number;
  casos?: number;
  es_pronostico: boolean;
  /** Canal endémico de esa semana: cuartiles 1, 2 y 3 de los casos de los 5 años previos. */
  canal?: [number, number, number];
}

export interface GeoGeometry {
  type: "Polygon";
  coordinates: number[][][];
}

export interface GeoFeature<P = RiskProps> {
  type: "Feature";
  id?: string;
  properties: P;
  geometry: GeoGeometry;
}

export interface FeatureCollection<P = RiskProps> {
  type: "FeatureCollection";
  features: GeoFeature<P>[];
}

export interface SimulacionParams {
  zonaIds: string[];
  porcentajeEliminacion: number; // 0 a 100
  semanaIntervencion: 1 | 2 | 3; // +7, +14 o +21 días
}

export interface SimulacionPunto {
  semanaLabel: string;
  fecha: string;
  irvSinIntervencion: number;
  irvConIntervencion: number;
  casosSinIntervencion: number;
  casosConIntervencion: number;
}

export interface SimulacionResultado {
  es_ilustrativa: boolean;
  casos_evitados: number;
  reduccion_irv_promedio: number;
  curva: SimulacionPunto[];
}

export interface PuntoInfraestructura {
  id: string;
  nombre: string;
  tipo: "escuela" | "clinica";
  lat: number;
  lng: number;
  coloniaNombre: string;
}

export type TipoCriadero =
  | "llanta"
  | "cubeta_tambo"
  | "lote_baldio"
  | "alcantarilla"
  | "florero_panteon"
  | "otro";

export type EstadoReporte =
  | "pendiente"
  | "validado_ia"
  | "dudoso"
  | "rechazado_ia"
  | "atendido";

export interface EvaluacionIA {
  es_criadero: boolean;
  confianza: number;
  tipo_detectado: string;
  explicacion: string;
}

/** Documento completo en `reportes/{id}` (acceso restringido a municipio/admin). */
export interface ReporteCiudadano {
  id: string;
  creado_en: string;
  lat: number;
  lng: number;
  lat_publica: number;
  lng_publica: number;
  foto_url: string;
  tipo: TipoCriadero;
  comentario: string;
  estado: EstadoReporte;
  ia: EvaluacionIA;
  municipio_id: string;
  colonia_id: string;
  colonia_nombre?: string;
}

/** Proyección pública en `reportes_publicos/{id}` con ubicación redondeada ~100 m. */
export interface ReportePublico {
  id: string;
  creado_en: string;
  lat_publica: number;
  lng_publica: number;
  tipo: TipoCriadero;
  estado: EstadoReporte;
  municipio_id: string;
  colonia_id: string;
  es_nuevo?: boolean;
}

export type RolUsuario = "ciudadano" | "municipio" | "admin" | "brigadista" | "consulta";

/** sin_solicitud: se registró pero no ha pedido acceso; pendiente: espera aprobación. */
export type EstadoUsuario = "sin_solicitud" | "pendiente" | "aprobado" | "rechazado" | "suspendido" | "eliminado";

export interface UsuarioPerfil {
  uid: string;
  email: string;
  nombre: string;
  rol: RolUsuario;
  creado_en: string;
  /** Municipios que atiende un usuario municipal (reciben sus avisos). */
  municipios?: string[];
  avisos?: PreferenciasAvisos;
  tokens_push?: string[];
  telefono?: string;
  estado?: EstadoUsuario;
  institucion?: string;
  cargo?: string;
  /** Acceso que pidió al registrarse; el administrador lo confirma o lo cambia. */
  solicitud?: { rol: Exclude<RolUsuario, "ciudadano">; municipios: string[] };
  solicitado_en?: string;
  decidido_por?: string;
  decidido_en?: string;
  notas_admin?: string;
}

export interface PreferenciasAvisos {
  correo?: boolean;
  push?: boolean;
  whatsapp?: boolean;
  boletin?: boolean;
}

export type TipoAccionBrigada =
  | "descacharrizacion"
  | "nebulizacion"
  | "rociado_intradomiciliar"
  | "control_larvario"
  | "visita_casa"
  | "promocion"
  | "otro";

export interface AccionBrigada {
  id: string;
  creado_en: string;
  usuario_uid: string;
  fecha: string;
  municipio_id: string;
  ageb_id?: string;
  ageb_nombre?: string;
  tipo: TipoAccionBrigada;
  viviendas_visitadas?: number;
  criaderos_eliminados?: number;
  notas?: string;
}

export interface AutorPublicacion {
  titulo?: string;
  nombres: string;
  apellidos: string;
  institucion?: string;
  orcid?: string;
}

export interface Publicacion {
  titulo?: string;
  descripcion?: string;
  autores: AutorPublicacion[];
  palabras_clave?: string[];
  doi?: string;
}

export interface BrigadaRegistro {
  fecha: string;
  municipio_id: string;
  colonia: string;
  lat: number;
  lng: number;
  tipo_registro: "ovitrampa" | "encuesta_larvaria";
  huevos: number;
  indice_casa: number;
  indice_breteau: number;
  brigada: string;
}

export interface BrigadaCarga {
  id: string;
  creado_en: string;
  usuario_uid: string;
  usuario_email: string;
  archivo_nombre: string;
  total_registros: number;
  registros: BrigadaRegistro[];
}
