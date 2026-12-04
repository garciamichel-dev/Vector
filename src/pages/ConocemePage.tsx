import {
  BookOpen,
  Database,
  Download,
  ExternalLink,
  FlaskConical,
  Layers,
  LineChart,
  ShieldAlert,
  Sigma,
  Workflow,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { leerConfigPublica, type ConfigPublica } from "../services/configuracion";
import { SEMAFORO } from "../config/semaforo";
import type { Meta } from "../data/types";
import { useI18n } from "../i18n";
import { Termino } from "../components/Termino";
import { baseDatos } from "../config/datos";
import { formatearFechaMerida } from "../utils/fechas";
import { APP_VERSION } from "../version";

/**
 * /conoceme — Qué hace VigiVector, de dónde salen sus datos y cómo se calculan sus pronósticos,
 * con el detalle suficiente para que un equipo científico pueda revisar y reproducir los resultados.
 * Las cifras del modelo (métricas, anclas del IRV, hiperparámetros) se leen en vivo de
 * /data/v1/metodologia/, que el pipeline regenera cada día.
 */


type L = "es" | "en";
type Txt = Record<L, string>;

interface DesgloseGrupo {
  municipios: number;
  filas: number;
  brotes: number;
  poco_fiable: boolean;
  pr_auc: number | null;
  mcc: number | null;
  sensibilidad: number | null;
  precision: number | null;
}
interface MetricaHorizonte {
  dias: number;
  filas: number;
  semanas_brote: number;
  pr_auc?: number | null;
  prevalencia?: number;
  sin_confirmacion?: { sensibilidad: number | null; precision: number | null; mcc: number | null };
  desglose?: { estado: Record<string, DesgloseGrupo>; estrato: Record<string, DesgloseGrupo> };
  auc: number | null;
  sensibilidad: number;
  especificidad: number;
  precision: number;
  rojo_sensibilidad?: number;
  rojo_precision?: number;
  base_sensibilidad: number;
  base_precision: number;
  r2_log_casos: number;
  r2_casos_merida: number | null;
  f1?: number | null;
  mcc?: number | null;
  brier_skill?: number | null;
  canal_sensibilidad?: number | null;
  canal_precision?: number | null;
  canal_mcc?: number | null;
  casos_en_tiempo_real?: number;
  ic95?: Record<string, [number, number]>;
}
interface Evaluacion {
  anio: number;
  horizontes: Record<string, MetricaHorizonte>;
  brotes: { inicios: number; anticipados_14_21_dias: number; porcentaje_anticipado: number; adelanto_mediano_dias: number | null };
}
interface Metricas {
  generado_en: string;
  municipios: number;
  prueba: Evaluacion;
  en_vivo?: Evaluacion;
  importancia: Record<string, Record<string, number>>;
}
interface ModeloInfo {
  generado_en: string;
  periodo_datos: { inicio: string; semana_vigente: string };
  region: { municipios: number };
  anio_calibracion_modelo_vigente: number;
  variables: Record<string, string[]>;
  xgboost_clasificador: Record<string, unknown>;
  xgboost_casos: Record<string, unknown>;
  anclas_probabilidad: Record<string, number[]>;
  sensibilidad_por_ancla_irv: Record<string, number>;
  opciones?: string[];
  modo_casos?: string;
}
interface Experimentos {
  generado_en: string;
  regla: string;
  anios_seleccion: number[];
  elegido: string;
  variantes: Record<string, {
    opciones: string[];
    modo_casos: string;
    puntaje_seleccion: number;
    prueba_2025?: Record<string, { auc?: number | null; sensibilidad?: number | null; precision?: number | null; mcc?: number | null; brier_skill?: number | null }>;
  }>;
}
interface Cita {
  titulo: string;
  autores: { titulo?: string; nombres: string; apellidos: string; institucion?: string; orcid?: string }[];
  licencia_codigo: string;
  licencia_datos: string;
  doi?: string;
  repositorio: string;
  version: string;
  cita: string;
}

const pct = (x: number | null | undefined) => (x == null ? "—" : `${Math.round(x * 100)} %`);
const ic = (r?: [number, number], fmt: (x: number) => string = (x) => `${Math.round(x * 100)}`) =>
  r ? ` (${fmt(r[0])}–${fmt(r[1])})` : "";

// ---------------------------------------------------------------- Contenido

const T = {
  titulo: { es: "Conóceme: cómo funciona VigiVector", en: "About: how VigiVector works" },
  intro: {
    es: "VigiVector estima, cada día, el riesgo de brotes de dengue en los 130 municipios de la Península de Yucatán (Campeche, Quintana Roo y Yucatán) y prioriza sus ~3,900 colonias y zonas rurales (AGEB) según su vulnerabilidad estructural. Combina casos oficiales, clima y lluvia de satélites de la NASA, el Censo 2020 del INEGI y reportes ciudadanos. Aquí explicamos de dónde sale cada dato, qué fórmulas usamos y qué tan bien ha funcionado, para que cualquier persona o equipo científico pueda revisarlo y reproducirlo.",
    en: "Every day VigiVector estimates the risk of dengue outbreaks in the 130 municipalities of the Yucatán Peninsula (Campeche, Quintana Roo and Yucatán) and prioritizes their ~3,900 neighborhoods and rural areas (AGEB) by structural vulnerability. It combines official case data, NASA satellite weather and rainfall, INEGI's 2020 Census and citizen reports. This page explains where each piece of data comes from, which formulas we use and how well the model has performed, so anyone — including scientific teams — can review and reproduce it.",
  },
  aviso: {
    es: "Herramienta de apoyo preventivo. No sustituye la información oficial de la Secretaría de Salud ni el juicio de las autoridades sanitarias.",
    en: "A preventive support tool. It does not replace official Ministry of Health information or the judgment of health authorities.",
  },
} satisfies Record<string, Txt>;

const SECCIONES: { id: string; icono: React.ReactNode; titulo: Txt }[] = [
  { id: "que-hace", icono: <BookOpen className="w-4 h-4" />, titulo: { es: "Qué hace", en: "What it does" } },
  { id: "flujo", icono: <Workflow className="w-4 h-4" />, titulo: { es: "Cómo funciona", en: "How it works" } },
  { id: "fuentes", icono: <Database className="w-4 h-4" />, titulo: { es: "Fuentes de datos", en: "Data sources" } },
  { id: "definiciones", icono: <BookOpen className="w-4 h-4" />, titulo: { es: "Definiciones", en: "Definitions" } },
  { id: "variables", icono: <Layers className="w-4 h-4" />, titulo: { es: "Variables", en: "Variables" } },
  { id: "modelo", icono: <Sigma className="w-4 h-4" />, titulo: { es: "Modelo y fórmulas", en: "Model and formulas" } },
  { id: "colonias", icono: <Layers className="w-4 h-4" />, titulo: { es: "Colonias (AGEB): priorización estructural", en: "Neighborhoods (AGEB): structural prioritization" } },
  { id: "validacion", icono: <LineChart className="w-4 h-4" />, titulo: { es: "Validación", en: "Validation" } },
  { id: "limitaciones", icono: <ShieldAlert className="w-4 h-4" />, titulo: { es: "Limitaciones", en: "Limitations" } },
  { id: "reproducir", icono: <FlaskConical className="w-4 h-4" />, titulo: { es: "Datos abiertos y descargas", en: "Open data and downloads" } },
];

const QUE_HACE: Txt[] = [
  {
    es: "Muestra en un mapa el riesgo de brote de dengue por municipio con un semáforo de 4 colores, para hoy y a +7, +14 y +21 días, y la prioridad estructural de cada colonia dentro de su municipio.",
    en: "Maps dengue outbreak risk by municipality and neighborhood with a 4-color traffic light, for today and +7, +14 and +21 days.",
  },
  {
    es: "Explica por qué cada zona tiene ese nivel: clima, casos recientes, condiciones de vivienda y reportes ciudadanos.",
    en: "Explains why each area has its level: weather, recent cases, housing conditions and citizen reports.",
  },
  {
    es: "Recibe reportes ciudadanos de criaderos con foto y ubicación; una IA (Gemini) revisa si la foto muestra un criadero.",
    en: "Receives citizen reports of breeding sites with photo and location; an AI (Gemini) checks whether the photo shows a breeding site.",
  },
  {
    es: "Ayuda a los municipios a priorizar brigadas: ranking de colonias, rutas optimizadas, carga de datos de ovitrampas y reportes en PDF.",
    en: "Helps municipalities prioritize field teams: neighborhood ranking, optimized routes, ovitrap data upload and PDF reports.",
  },
];

const PASOS: { titulo: Txt; texto: Txt }[] = [
  {
    titulo: { es: "1. Descarga diaria", en: "1. Daily download" },
    texto: {
      es: "Un proceso automático en GitHub Actions (05:17 h de Mérida) descarga casos de la Secretaría de Salud, clima de NASA POWER, lluvia de NASA GPM IMERG, cartografía y Censo del INEGI y escuelas/clínicas de OpenStreetMap.",
      en: "An automated GitHub Actions job (05:17 Mérida time) downloads Ministry of Health cases, NASA POWER weather, NASA GPM IMERG rainfall, INEGI maps and census, and OpenStreetMap schools/clinics.",
    },
  },
  {
    titulo: { es: "2. Panel semanal", en: "2. Weekly panel" },
    texto: {
      es: "Se arma una tabla municipio × semana epidemiológica (domingo a sábado) desde 2020 con casos, incidencia, clima, lluvia, estacionalidad y condiciones de vivienda.",
      en: "A municipality × epidemiological week (Sunday–Saturday) table is built from 2020 onward with cases, incidence, weather, rainfall, seasonality and housing conditions.",
    },
  },
  {
    titulo: { es: "3. Modelo", en: "3. Model" },
    texto: {
      es: "Modelos XGBoost estiman la probabilidad de brote para cada horizonte y el cambio esperado de casos. Se entrenan con años anteriores y se calibran con el último año completo.",
      en: "XGBoost models estimate the outbreak probability for each horizon and the expected change in cases. They are trained on previous years and calibrated on the last full year.",
    },
  },
  {
    titulo: { es: "4. Índice de Riesgo Vectorial (IRV)", en: "4. Vector Risk Index (IRV)" },
    texto: {
      es: "La probabilidad se convierte en una escala 0–100 anclada a puntos de operación medidos (ver fórmulas) y se asigna un color. En las colonias el valor municipal se ajusta por vulnerabilidad para ordenar dónde actuar primero (priorización estructural, no pronóstico).",
      en: "The probability is mapped to a 0–100 scale anchored to measured operating points (see formulas) and assigned a color. Neighborhoods adjust the municipal value by their vulnerability.",
    },
  },
  {
    titulo: { es: "5. Publicación", en: "5. Publication" },
    texto: {
      es: "Los resultados se publican como archivos abiertos que lee esta app. Las semanas pasadas quedan congeladas: conservan lo que se pronosticó en su momento, como registro auditable.",
      en: "Results are published as open files that this app reads. Past weeks are frozen: they keep what was forecast at the time, as an auditable record.",
    },
  },
];

const FUENTES: { nombre: string; url: string; aporta: Txt; resolucion: Txt; frecuencia: Txt; acceso: Txt }[] = [
  {
    nombre: "Secretaría de Salud — DGE/SINAVE, datos abiertos de dengue",
    url: "https://datosabiertos.salud.gob.mx/gobmx/salud/datos_abiertos/etv/",
    aporta: {
      es: "Un registro por caso: municipio de residencia, fecha de inicio de síntomas, estatus (probable, confirmado, descartado).",
      en: "One record per case: municipality of residence, symptom onset date, status (probable, confirmed, discarded).",
    },
    resolucion: { es: "Municipio × día", en: "Municipality × day" },
    frecuencia: {
      es: "Semanal. Se usan la última base de cada año (2020 en adelante) y además cada corte semanal publicado: con ellos se mide el retraso de notificación y se reconstruye lo que se sabía cada semana. RESULTADO_PCR indica el serotipo según el catálogo oficial de la DGE (1–4 = DENV-1 a DENV-4; 5 = sin serotipo aislado).",
      en: "Weekly. The last release of each year (2020 onward) is used, plus every weekly release: they measure the reporting delay and reconstruct what was known each week. RESULTADO_PCR gives the serotype per the DGE's official catalog (1–4 = DENV-1 to DENV-4; 5 = no serotype isolated).",
    },
    acceso: { es: "Abierto, sin clave", en: "Open, no key" },
  },
  {
    nombre: "NASA POWER (MERRA-2)",
    url: "https://power.larc.nasa.gov/",
    aporta: {
      es: "Temperatura media, máxima y mínima a 2 m (T2M, T2M_MAX, T2M_MIN), humedad relativa (RH2M) y lluvia corregida (PRECTOTCORR).",
      en: "Mean, maximum and minimum 2 m temperature (T2M, T2M_MAX, T2M_MIN), relative humidity (RH2M) and corrected precipitation (PRECTOTCORR).",
    },
    resolucion: { es: "Malla ~0.5° × 0.625°, diaria", en: "~0.5° × 0.625° grid, daily" },
    frecuencia: { es: "Diaria, 1–3 días de retraso", en: "Daily, 1–3 days latency" },
    acceso: { es: "Abierto, sin clave", en: "Open, no key" },
  },
  {
    nombre: "NASA GPM IMERG V07 (GES DISC) — Final (GPM_3IMERGDF) y Late (GPM_3IMERGDL)",
    url: "https://disc.gsfc.nasa.gov/datasets/GPM_3IMERGDF_07/summary",
    aporta: {
      es: "Lluvia diaria estimada por satélite; se promedian las celdas dentro de cada municipio.",
      en: "Daily satellite rainfall estimate; cells inside each municipality are averaged.",
    },
    resolucion: { es: "0.1° (~10 km), diaria", en: "0.1° (~10 km), daily" },
    frecuencia: {
      es: "Final (ajustado con pluviómetros) hasta el 30-sep-2025, cuando NASA cerró el registro V07; desde el 1-oct-2025, Late (~14 h de retraso). Cuando NASA publique el Final V08 se usará automáticamente.",
      en: "Final (gauge-adjusted) through 30 Sep 2025, when NASA closed the V07 record; from 1 Oct 2025, Late (~14 h latency). The Final V08 will be used automatically once NASA releases it.",
    },
    acceso: { es: "Cuenta gratuita NASA Earthdata", en: "Free NASA Earthdata account" },
  },
  {
    nombre: "INEGI — Marco Geoestadístico (servicio GeoJSON)",
    url: "https://www.inegi.org.mx/servicios/catalogounico.html",
    aporta: {
      es: "Límites de municipios y de AGEB urbanas y rurales.",
      en: "Boundaries of municipalities and urban and rural AGEBs.",
    },
    resolucion: { es: "Municipio y AGEB", en: "Municipality and AGEB" },
    frecuencia: { es: "Estática", en: "Static" },
    acceso: { es: "Abierto", en: "Open" },
  },
  {
    nombre: "INEGI — Censo de Población y Vivienda 2020 (ITER y AGEB urbana)",
    url: "https://www.inegi.org.mx/programas/ccpv/2020/#datos_abiertos",
    aporta: {
      es: "Población, viviendas sin agua entubada dentro, sin drenaje, con piso de tierra, con tinaco o cisterna y escolaridad.",
      en: "Population, homes without indoor piped water, without drainage, with dirt floors, with water tanks, and schooling.",
    },
    resolucion: { es: "Municipio, AGEB urbana y localidad", en: "Municipality, urban AGEB and locality" },
    frecuencia: { es: "Estática (2020)", en: "Static (2020)" },
    acceso: { es: "Abierto", en: "Open" },
  },
  {
    nombre: "OpenStreetMap (Overpass API)",
    url: "https://www.openstreetmap.org/copyright",
    aporta: {
      es: "Escuelas, clínicas y nombres de colonias.",
      en: "Schools, clinics and neighborhood names.",
    },
    resolucion: { es: "Puntos", en: "Points" },
    frecuencia: { es: "Diaria", en: "Daily" },
    acceso: { es: "Abierto (licencia ODbL)", en: "Open (ODbL license)" },
  },
  {
    nombre: "NASA GIBS — IMERG_Precipitation_Rate",
    url: "https://nasa-gibs.github.io/gibs-api-docs/",
    aporta: {
      es: "Solo la capa visual de lluvia del mapa (no entra al modelo).",
      en: "Only the map's visual rainfall layer (not used by the model).",
    },
    resolucion: { es: "Imágenes diarias", en: "Daily imagery" },
    frecuencia: { es: "Diaria, 1–2 días de retraso", en: "Daily, 1–2 days latency" },
    acceso: { es: "Abierto", en: "Open" },
  },
  {
    nombre: "Reportes ciudadanos (VigiVector) + Gemini",
    url: "#",
    aporta: {
      es: "Criaderos reportados con foto y ubicación (pública redondeada a ~100 m). Los confirmados (por la IA o por el municipio) suman al IRV con una regla experta: 1 punto por cada 2 reportes por 10 000 habitantes en 2 semanas (máximo 5).",
      en: "Breeding sites reported with photo and location (public location rounded to ~100 m). Confirmed ones (by AI or the municipality) add to the IRV via an expert rule: 1 point per 2 reports per 10,000 inhabitants over 2 weeks (max 5).",
    },
    resolucion: { es: "Punto", en: "Point" },
    frecuencia: { es: "Tiempo real (el modelo los lee cada día)", en: "Real time (read by the model daily)" },
    acceso: { es: "Datos propios", en: "Own data" },
  },
  {
    nombre: "Brigadas municipales (VigiVector)",
    url: "#",
    aporta: {
      es: "Ovitrampas y encuestas larvarias (índice de casa, índice de Breteau) cargadas por los municipios, y registro de acciones de campo. Las ovitrampas con huevos (> 50 %) suman 5 puntos al IRV y el índice de casa ≥ 5 % / ≥ 10 % suma 5 / 10 (umbrales provisionales). Las acciones se usan para analizar las falsas alarmas.",
      en: "Ovitraps and larval surveys (house index, Breteau index) uploaded by municipalities, plus a field action log. Ovitraps with eggs (> 50%) add 5 IRV points and a house index ≥ 5% / ≥ 10% adds 5 / 10 (provisional thresholds). Actions are used to analyze false alarms.",
    },
    resolucion: { es: "Municipio y colonia", en: "Municipality and neighborhood" },
    frecuencia: { es: "Cuando se cargan", en: "When uploaded" },
    acceso: { es: "Datos propios (solo agregados se publican)", en: "Own data (only aggregates are published)" },
  },
  {
    nombre: "NASA MODIS vía ORNL DAAC — MOD13Q1 (NDVI) y MOD11A2 (temperatura nocturna de superficie)",
    url: "https://modis.ornl.gov/data/modis_webservice.html",
    aporta: {
      es: "Vegetación y temperatura nocturna de la superficie, en una ventana de 11 × 11 km por celda de ~0.5°. Solo se usó en experimentos: no mejoró al modelo y desde la versión 0.4 no se descarga en producción.",
      en: "Vegetation and night-time land surface temperature, in an 11 × 11 km window per ~0.5° cell. Used only in experiments: it did not improve the model and since version 0.4 it is not downloaded in production.",
    },
    resolucion: { es: "250 m (NDVI) y 1 km (LST), compuestos de 16 y 8 días", en: "250 m (NDVI) and 1 km (LST), 16- and 8-day composites" },
    frecuencia: { es: "Solo experimentos (compuestos de 8–16 días)", en: "Experiments only (8–16-day composites)" },
    acceso: { es: "Abierto, sin clave", en: "Open, no key" },
  },
  {
    nombre: "OpenStreetMap — hospedajes (indicador de turismo)",
    url: "https://www.openstreetmap.org/copyright",
    aporta: {
      es: "Hoteles, hostales y casas de huéspedes por cada 1 000 habitantes: indicador fijo de población flotante. La ocupación hotelera mensual de SECTUR/DataTur no permite descarga automática.",
      en: "Hotels, hostels and guesthouses per 1,000 inhabitants: a fixed indicator of floating population. SECTUR/DataTur monthly hotel occupancy cannot be downloaded automatically.",
    },
    resolucion: { es: "Municipio", en: "Municipality" },
    frecuencia: { es: "Diaria", en: "Daily" },
    acceso: { es: "Abierto (licencia ODbL)", en: "Open (ODbL license)" },
  },
];

const DEFINICIONES: { termino: Txt; def: Txt; formula?: string }[] = [
  {
    termino: { es: "Semana epidemiológica", en: "Epidemiological week" },
    def: { es: "De domingo a sábado; se identifica por la fecha de su domingo.", en: "Sunday to Saturday; identified by its Sunday's date." },
  },
  {
    termino: { es: "Caso", en: "Case" },
    def: {
      es: "Registro probable o confirmado de dengue (se excluyen los descartados), asignado al municipio de residencia y a la semana de inicio de síntomas.",
      en: "Probable or confirmed dengue record (discarded ones excluded), assigned to municipality of residence and week of symptom onset.",
    },
  },
  {
    termino: { es: "Incidencia", en: "Incidence" },
    def: { es: "Casos por cada 100 mil habitantes (población del Censo 2020).", en: "Cases per 100,000 inhabitants (2020 Census population)." },
    formula: "inc(m,t) = casos(m,t) / población(m) × 100 000",
  },
  {
    termino: { es: "Umbral de brote", en: "Outbreak threshold" },
    def: {
      es: "Propio de cada municipio: el percentil 90 de sus casos semanales en los años de entrenamiento, con mínimo de 3 casos (canal endémico simplificado).",
      en: "Specific to each municipality: the 90th percentile of its weekly cases in training years, with a minimum of 3 cases (simplified endemic channel).",
    },
    formula: "U(m) = max( 3 , ⌈ P90{ casos(m,t) : año(t) ≤ año de calibración } ⌉ )",
  },
  {
    termino: { es: "Semana de brote", en: "Outbreak week" },
    def: { es: "Semana en la que los casos alcanzan el umbral.", en: "A week in which cases reach the threshold." },
    formula: "B(m,t) = 1  si  casos(m,t) ≥ U(m);   0 en otro caso",
  },
  {
    termino: { es: "Retraso de notificación y nowcasting", en: "Reporting delay and nowcasting" },
    def: {
      es: "Los casos de las semanas recientes siguen llegando durante semanas. Con los cortes semanales de la DGE se estima, por estado, qué fracción de los casos finales ya está registrada d semanas después (solo con años anteriores al pronosticado). Para cada semana de referencia se usan los casos que había publicado el corte de ese momento, divididos entre esa fracción. Así el modelo usa también la semana t−1 y se evalúa con datos tan incompletos como los reales.",
      en: "Cases for recent weeks keep arriving for weeks. Using the DGE weekly releases, the fraction of final cases already reported d weeks later is estimated per state (only from years before the forecast year). For each reference week, the cases published in the release available at that time are divided by that fraction. The model can thus also use week t−1 and is evaluated with data as incomplete as in reality.",
    },
    formula: "casos_corregidos(w) = casos_publicados(w, corte) / F_entidad(d),   d = semanas entre w y el corte",
  },
  {
    termino: { es: "Municipios combinados", en: "Combined municipalities" },
    def: {
      es: "Seybaplaya y Dzitbalché no tienen casos propios en la base de la DGE: se registran en Champotón y Calkiní, de los que se separaron. Su riesgo se calcula con los casos del par sobre la población sumada, y los casos mostrados se reparten por población (marcados como estimación). Si la DGE empieza a registrarlos por separado, la combinación se desactiva sola.",
      en: "Seybaplaya and Dzitbalché have no cases of their own in the DGE data: they are recorded under Champotón and Calkiní, from which they split. Their risk uses the pair's cases over the combined population, and displayed cases are split by population (marked as estimates). If the DGE starts recording them separately, the combination turns off automatically.",
    },
  },
];

const VARIABLES: Record<string, { nombre: Txt; items: [string, Txt][] }> = {
  casos: {
    nombre: { es: "Casos (rezago ≥ 2 semanas)", en: "Cases (lag ≥ 2 weeks)" },
    items: [
      ["inc_l2, inc_l3, inc_l4", { es: "Incidencia de hace 2, 3 y 4 semanas", en: "Incidence 2, 3 and 4 weeks ago" }],
      ["inc_4s", { es: "Suma de incidencia de las semanas t−2 a t−5", en: "Sum of incidence weeks t−2 to t−5" }],
      ["inc_tend", { es: "Tendencia: inc_l2 − inc_l5", en: "Trend: inc_l2 − inc_l5" }],
      ["vec_inc_l2, vec_inc_4s", { es: "Lo mismo, promedio de los municipios vecinos (contagio espacial)", en: "Same, averaged over neighboring municipalities (spatial spread)" }],
      ["casos_4s_log", { es: "log(1 + casos de t−2 a t−5)", en: "log(1 + cases t−2 to t−5)" }],
      ["razon_umbral_l2, razon_umbral_4s", { es: "Casos recientes divididos entre el umbral de brote del municipio", en: "Recent cases divided by the municipality's outbreak threshold" }],
      ["log_umbral", { es: "log(1 + U(m))", en: "log(1 + U(m))" }],
    ],
  },
  clima: {
    nombre: { es: "Clima y lluvia (hasta la semana t)", en: "Weather and rainfall (up to week t)" },
    items: [
      ["lluvia_2s", { es: "Lluvia acumulada de las últimas 2 semanas (IMERG; POWER si falta)", en: "Rainfall over the last 2 weeks (IMERG; POWER if missing)" }],
      ["lluvia_l2_4s, lluvia_l6_4s", { es: "Lluvia acumulada 2–6 y 6–10 semanas atrás (huevos que eclosionan tras lluvias)", en: "Rainfall 2–6 and 6–10 weeks earlier (eggs hatching after rains)" }],
      ["dias_lluvia_4s, lluvia_max_4s", { es: "Días con lluvia > 1 mm y lluvia diaria máxima en 4 semanas", en: "Days with rain > 1 mm and max daily rain over 4 weeks" }],
      ["t_media_4s, t_min_4s", { es: "Temperatura media y mínima promedio de 4 semanas", en: "4-week mean and minimum temperature" }],
      ["dias_optimos_4s", { es: "Días con temperatura media entre 25 y 32 °C (rango favorable para Aedes aegypti)", en: "Days with mean temperature between 25 and 32 °C (favorable for Aedes aegypti)" }],
      ["hr_media_4s", { es: "Humedad relativa promedio de 4 semanas", en: "4-week mean relative humidity" }],
      ["sen_sem, cos_sem", { es: "Estacionalidad: seno y coseno de la semana del año", en: "Seasonality: sine and cosine of week of year" }],
    ],
  },
  estructura: {
    nombre: { es: "Estructura (Censo 2020)", en: "Structure (2020 Census)" },
    items: [
      ["log_poblacion, log_densidad", { es: "Población y habitantes por km² (log10)", en: "Population and inhabitants per km² (log10)" }],
      ["pct_sin_agua_dentro", { es: "Viviendas sin agua entubada dentro (almacenan agua: criaderos)", en: "Homes without indoor piped water (store water: breeding sites)" }],
      ["pct_tinaco, pct_sin_drenaje, pct_piso_tierra", { es: "Viviendas con tinaco, sin drenaje y con piso de tierra", en: "Homes with water tanks, without drainage, with dirt floors" }],
      ["escolaridad", { es: "Grado promedio de escolaridad", en: "Average years of schooling" }],
    ],
  },
};

const VARIABLES_OPCIONALES: Record<string, { nombre: Txt; items: [string, Txt][] }> = {
  tiempo_real: {
    nombre: { es: "Casos en tiempo real (nowcasting)", en: "Real-time cases (nowcasting)" },
    items: [
      ["nc_inc_l1", { es: "Incidencia corregida por retraso de la semana t−1", en: "Delay-corrected incidence of week t−1" }],
      ["nc_razon_l1", { es: "Casos corregidos de t−1 entre el umbral de brote", en: "Corrected t−1 cases over the outbreak threshold" }],
    ],
  },
  serotipo: {
    nombre: { es: "Virus (serotipos, por estado)", en: "Virus (serotypes, by state)" },
    items: [
      ["pcr_positivos_8s_log", { es: "log(1 + PCR positivos de las últimas 8 semanas)", en: "log(1 + positive PCRs over the last 8 weeks)" }],
      ["serotipo_nuevo", { es: "Fracción de PCR positivos de serotipos que casi no circularon el año previo (< 15 %)", en: "Share of positive PCRs from serotypes that barely circulated the previous year (< 15%)" }],
    ],
  },
  entorno: {
    nombre: { es: "Entorno (satélite y turismo)", en: "Environment (satellite and tourism)" },
    items: [
      ["ndvi", { es: "Índice de vegetación MODIS más reciente", en: "Latest MODIS vegetation index" }],
      ["lst_noche_4s", { es: "Temperatura nocturna de la superficie, promedio de 4 semanas", en: "Night land surface temperature, 4-week mean" }],
      ["log_hospedajes_1000hab", { es: "Hospedajes por 1 000 habitantes (OpenStreetMap)", en: "Lodgings per 1,000 inhabitants (OpenStreetMap)" }],
    ],
  },
  entidad: {
    nombre: { es: "Estado", en: "State" },
    items: [["ent_campeche, ent_quintana_roo", { es: "Indicadores del estado (Yucatán es la referencia)", en: "State indicators (Yucatán is the reference)" }]],
  },
  anclas_entidad: {
    nombre: { es: "Colores del IRV calibrados por estado", en: "IRV colors calibrated by state" },
    items: [["anclas", { es: "Los cortes de amarillo, naranja y rojo se calibran con los brotes de cada estado", en: "Yellow, orange and red cut-offs are calibrated with each state's outbreaks" }]],
  },
};

const LIMITACIONES: Txt[] = [
  {
    es: "Los casos oficiales tienen subregistro y retraso; las últimas semanas pueden cambiar cuando llegan notificaciones tardías.",
    en: "Official cases are under-reported and delayed; the latest weeks can change as late reports arrive.",
  },
  {
    es: "La validación solo es posible por municipio: la Secretaría de Salud no publica casos por colonia, así que el mapa de colonias es una estimación no validada.",
    en: "Validation is only possible at municipal level: the Ministry of Health does not publish cases by neighborhood, so the neighborhood map is an unvalidated estimate.",
  },
  {
    es: "Hay falsas alarmas: los brotes ocurren en menos del 1 % de las semanas-municipio, así que incluso un buen modelo emite alertas que no terminan en brote (ver precisión).",
    en: "There are false alarms: outbreaks occur in less than 1% of municipality-weeks, so even a good model issues alerts that do not become outbreaks (see precision).",
  },
  {
    es: "La epidemia de 2023 domina los datos de entrenamiento; el pronóstico de casos se calcula como cambio respecto al nivel reciente para no repetir su magnitud, pero llega tarde a los saltos bruscos.",
    en: "The 2023 epidemic dominates the training data; case forecasts are computed as change relative to recent levels to avoid repeating its magnitude, but lag behind sudden jumps.",
  },
  {
    es: "El serotipo solo se conoce por estado y para una fracción de los casos (los que tienen PCR); no se modelan la inmunidad de la población ni la movilidad diaria. Las acciones de control se registran, pero no entran al pronóstico: sirven para analizar las falsas alarmas.",
    en: "Serotype is only known by state and for a fraction of cases (those with PCR); population immunity and daily mobility are not modeled. Control actions are recorded but not used in forecasting: they are used to analyze false alarms.",
  },
  {
    es: "Desde el 1-oct-2025 la lluvia satelital es IMERG Late (sin ajuste con pluviómetros), porque NASA cerró el registro Final V07; se cambiará al Final V08 cuando se publique.",
    en: "Since 1 Oct 2025 satellite rainfall is IMERG Late (not gauge-adjusted), because NASA closed the Final V07 record; it will switch to Final V08 once released.",
  },
  {
    es: "El turismo se representa con un indicador fijo (hospedajes en OpenStreetMap), no con la ocupación mensual.",
    en: "Tourism is represented by a fixed indicator (OpenStreetMap lodgings), not monthly occupancy.",
  },
  {
    es: "El clima de NASA POWER tiene resolución gruesa (~50 km); varios municipios comparten la misma celda.",
    en: "NASA POWER weather is coarse (~50 km); several municipalities share the same cell.",
  },
  {
    es: "Los reportes ciudadanos y los datos entomológicos ajustan el IRV con una regla experta (no entrenada) porque aún no hay historia suficiente para aprenderla; su efecto se evaluará de forma prospectiva.",
    en: "Citizen reports and entomological data adjust the IRV through an expert (untrained) rule because there is not yet enough history to learn it; its effect will be evaluated prospectively.",
  },
];

// Los datos procesados tienen una sola copia, en el repositorio (pipeline/data/processed): no se duplican
// en el sitio. Los archivos del modelo (metricas.json, modelo.json…) sí se sirven desde /data/v1/metodologia.
const DATOS_REPO = "https://raw.githubusercontent.com/garciamichel-dev/Vector/main/pipeline/data/processed";
const urlDescarga = (archivo: string, met: string) =>
  archivo.startsWith("datos/") ? `${DATOS_REPO}/${archivo.slice("datos/".length)}` : `${met}/${archivo}`;

const DESCARGAS: { archivo: string; desc: Txt }[] = [
  { archivo: "experimentos.json", desc: { es: "Selección pre-registrada de variables: resultados de cada variante", en: "Pre-registered variable selection: results for each variant" } },
  { archivo: "datos/retraso_dge.csv", desc: { es: "Curva de retraso de notificación por estado (fracción registrada por semana)", en: "Reporting delay curve by state (fraction reported by week)" } },
  { archivo: "datos/casos_semanales.csv", desc: { es: "Casos de dengue por municipio y semana (Península, desde 2020)", en: "Dengue cases by municipality and week (Peninsula, since 2020)" } },
  { archivo: "datos/clima_semanal.csv", desc: { es: "Clima semanal por municipio (NASA POWER)", en: "Weekly weather by municipality (NASA POWER)" } },
  { archivo: "datos/lluvia_semanal.csv", desc: { es: "Lluvia semanal por municipio (NASA GPM IMERG)", en: "Weekly rainfall by municipality (NASA GPM IMERG)" } },
  { archivo: "datos/censo_municipios.csv", desc: { es: "Indicadores del Censo 2020 por municipio", en: "2020 Census indicators by municipality" } },
  { archivo: "datos/umbrales_brote.csv", desc: { es: "Umbral de brote U(m) de cada municipio", en: "Outbreak threshold U(m) for each municipality" } },
  { archivo: "datos/dge_fuentes.json", desc: { es: "Archivos de la DGE usados y su fecha de corte", en: "DGE files used and their cutoff dates" } },
  { archivo: "metricas.json", desc: { es: "Métricas completas del backtesting", en: "Full backtesting metrics" } },
  { archivo: "modelo.json", desc: { es: "Parámetros del modelo vigente (hiperparámetros, anclas del IRV, variables)", en: "Current model parameters (hyperparameters, IRV anchors, variables)" } },
];

// ---------------------------------------------------------------- Componentes de apoyo

const Formula: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <pre className="my-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[12.5px] leading-relaxed text-slate-900 font-mono whitespace-pre-wrap overflow-x-auto">
    {children}
  </pre>
);

const Seccion: React.FC<{ id: string; titulo: string; icono: React.ReactNode; children: React.ReactNode }> = ({
  id,
  titulo,
  icono,
  children,
}) => (
  <section id={id} className="scroll-mt-20 bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 sm:p-6">
    <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 mb-3">
      <span className="w-8 h-8 rounded-lg bg-[#0E5A6B]/10 text-[#0E5A6B] flex items-center justify-center">{icono}</span>
      {titulo}
    </h2>
    <div className="text-sm text-slate-700 leading-relaxed space-y-3">{children}</div>
  </section>
);

// ---------------------------------------------------------------- Página

export const ConocemePage: React.FC<{ meta: Meta | null }> = ({ meta }) => {
  const { idioma } = useI18n();
  const l: L = idioma === "en" ? "en" : "es";
  const [metricas, setMetricas] = useState<Metricas | null>(null);
  const [modelo, setModelo] = useState<ModeloInfo | null>(null);
  const [experimentos, setExperimentos] = useState<Experimentos | null>(null);
  const [cita, setCita] = useState<Cita | null>(null);
  // Enlaces directos a una sección (p. ej. /conoceme#validacion desde la ficha): desplazarse cuando ya cargó
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id || !metricas) return;
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 50);
  }, [metricas]);
  // Contacto e instituciones (Administración → Contenido institucional)
  const [publico, setPublico] = useState<ConfigPublica | null>(null);
  useEffect(() => {
    leerConfigPublica().then(setPublico).catch(() => {});
  }, []);
  const [MET, setMET] = useState("/data/v1/metodologia");

  useEffect(() => {
    baseDatos().then((b) => setMET(`${b}/metodologia`));
  }, []);

  useEffect(() => {
    const leer = <X,>(ruta: string) =>
      fetch(`${MET}/${ruta}`)
        .then((r) => (r.ok ? (r.json() as Promise<X>) : null))
        .catch(() => null);
    leer<Metricas>("metricas.json").then(setMetricas);
    leer<ModeloInfo>("modelo.json").then(setModelo);
    leer<Experimentos>("experimentos.json").then(setExperimentos);
    fetch(`${MET.replace(/\/metodologia$/, "")}/cita.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setCita)
      .catch(() => setCita(null));
  }, [MET]);

  const horizonteLabel = (dias: number) =>
    dias === 0 ? (l === "es" ? "Hoy (próximo mes)" : "Today (next month)") : `+${dias} ${l === "es" ? "días" : "days"}`;

  const anclas = modelo?.anclas_probabilidad?.["0"];
  const tituloSeccion = (id: string) => SECCIONES.find((s) => s.id === id)!;

  const fechaActualizacion = useMemo(
    () => (meta ? formatearFechaMerida(meta.generado_en, l) : null),
    [meta, l]
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5 pb-24 md:pb-10">
      {/* Encabezado */}
      <header className="rounded-2xl bg-[#0E5A6B] text-white p-6 sm:p-8 shadow-md">
        <h1 className="text-2xl sm:text-3xl font-bold">{T.titulo[l]}</h1>
        <p className="mt-3 text-sm sm:text-base text-white/90 leading-relaxed">{T.intro[l]}</p>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          {[
            [l === "es" ? "Municipios" : "Municipalities", String(modelo?.region.municipios ?? 130)],
            [l === "es" ? "Colonias / AGEB" : "Neighborhoods / AGEB", "3,949"],
            [l === "es" ? "Datos desde" : "Data since", modelo?.periodo_datos.inicio ?? "2020"],
            [l === "es" ? "Actualizado" : "Updated", fechaActualizacion ?? "—"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-white/10 px-3 py-2">
              <div className="text-white/70">{k}</div>
              <div className="font-bold text-sm">{v}</div>
            </div>
          ))}
        </div>
      </header>

      {/* Índice */}
      <nav aria-label="Índice" className="flex flex-wrap gap-2">
        {SECCIONES.map((s) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-[#0E5A6B] hover:bg-slate-50"
          >
            {s.icono}
            {s.titulo[l]}
          </a>
        ))}
      </nav>

      <Seccion id="que-hace" titulo={tituloSeccion("que-hace").titulo[l]} icono={tituloSeccion("que-hace").icono}>
        <ul className="list-disc pl-5 space-y-1.5">
          {QUE_HACE.map((x, i) => (
            <li key={i}>{x[l]}</li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">{T.aviso[l]}</p>
      </Seccion>

      <Seccion id="flujo" titulo={tituloSeccion("flujo").titulo[l]} icono={tituloSeccion("flujo").icono}>
        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {PASOS.map((p) => (
            <li key={p.titulo.es} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="font-bold text-slate-900 text-[13px]">{p.titulo[l]}</div>
              <p className="mt-1 text-xs text-slate-700 leading-relaxed">{p.texto[l]}</p>
            </li>
          ))}
        </ol>
      </Seccion>

      <Seccion id="fuentes" titulo={tituloSeccion("fuentes").titulo[l]} icono={tituloSeccion("fuentes").icono}>
        <div className="overflow-x-auto -mx-1">
          <table className="w-full min-w-[720px] text-xs border-collapse">
            <thead>
              <tr className="text-left text-slate-600 border-b border-slate-200">
                <th className="py-2 pr-3">{l === "es" ? "Fuente" : "Source"}</th>
                <th className="py-2 pr-3">{l === "es" ? "Qué aporta" : "What it provides"}</th>
                <th className="py-2 pr-3">{l === "es" ? "Resolución" : "Resolution"}</th>
                <th className="py-2 pr-3">{l === "es" ? "Actualización" : "Update"}</th>
                <th className="py-2">{l === "es" ? "Acceso" : "Access"}</th>
              </tr>
            </thead>
            <tbody>
              {FUENTES.map((f) => (
                <tr key={f.nombre} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-3 font-semibold text-slate-900">
                    {f.url !== "#" ? (
                      <a href={f.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 text-[#0E5A6B] hover:underline">
                        {f.nombre}
                        <ExternalLink className="w-3 h-3 mt-0.5 shrink-0" />
                      </a>
                    ) : (
                      f.nombre
                    )}
                  </td>
                  <td className="py-2 pr-3">{f.aporta[l]}</td>
                  <td className="py-2 pr-3">{f.resolucion[l]}</td>
                  <td className="py-2 pr-3">{f.frecuencia[l]}</td>
                  <td className="py-2">{f.acceso[l]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {meta && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-bold text-slate-900 mb-1">
              {l === "es" ? "Última actualización de cada fuente" : "Latest update of each source"}
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs">
              {meta.fuentes.map((f) => (
                <li key={f.id}>
                  <span className="font-semibold">{f.nombre}:</span>{" "}
                  {f.ultima_actualizacion ? formatearFechaMerida(f.ultima_actualizacion, l) : "—"}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Seccion>

      <Seccion id="definiciones" titulo={tituloSeccion("definiciones").titulo[l]} icono={tituloSeccion("definiciones").icono}>
        <dl className="space-y-3">
          {DEFINICIONES.map((d) => (
            <div key={d.termino.es}>
              <dt className="font-bold text-slate-900">{d.termino[l]}</dt>
              <dd>{d.def[l]}</dd>
              {d.formula && <Formula>{d.formula}</Formula>}
            </div>
          ))}
        </dl>
      </Seccion>

      <Seccion id="variables" titulo={tituloSeccion("variables").titulo[l]} icono={tituloSeccion("variables").icono}>
        <p>
          {l === "es"
            ? "Cada fila del panel es un municipio m en una semana t. Estas son las variables que recibe el modelo:"
            : "Each panel row is a municipality m in week t. These are the model's input variables:"}
        </p>
        {Object.entries(VARIABLES).map(([grupo, g]) => (
          <div key={grupo}>
            <h3 className="font-bold text-slate-900 mt-2">{g.nombre[l]}</h3>
            <ul className="mt-1 space-y-1">
              {g.items.map(([v, d]) => (
                <li key={v} className="text-xs">
                  <code className="font-mono text-[#0E5A6B]">{v}</code> — {d[l]}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <h3 className="font-bold text-slate-900 mt-3">{l === "es" ? "Variables opcionales" : "Optional variables"}</h3>
        <p className="text-xs">
          {l === "es"
            ? "Se incorporan solo si la selección pre-registrada (sección Modelo) muestra que mejoran el pronóstico en años anteriores al de prueba. En uso actualmente: "
            : "They are included only if the pre-registered selection (Model section) shows they improve forecasts in years before the test year. Currently in use: "}
          <strong>{modelo?.opciones?.length ? modelo.opciones.join(", ") : l === "es" ? "ninguna" : "none"}</strong>
          {modelo?.modo_casos === "tiempo_real" ? (l === "es" ? " · casos en tiempo real" : " · real-time cases") : ""}.
        </p>
        {Object.entries(VARIABLES_OPCIONALES).map(([clave, g]) => (
          <div key={clave} className={modelo?.opciones?.includes(clave) ? "" : "opacity-60"}>
            <h4 className="font-semibold text-slate-900 text-sm mt-1">{g.nombre[l]}</h4>
            <ul className="mt-1 space-y-1">
              {g.items.map(([v, d]) => (
                <li key={v} className="text-xs"><code className="font-mono text-[#0E5A6B]">{v}</code> — {d[l]}</li>
              ))}
            </ul>
          </div>
        ))}
        {metricas?.importancia?.["2"] && (
          <p className="text-xs">
            {l === "es" ? "Peso de cada grupo en el modelo a +14 días (ganancia): " : "Weight of each group in the +14-day model (gain): "}
            {Object.entries(metricas.importancia["2"])
              .map(([g, v]) => `${g} ${v} %`)
              .join(" · ")}
          </p>
        )}
      </Seccion>

      <Seccion id="modelo" titulo={tituloSeccion("modelo").titulo[l]} icono={tituloSeccion("modelo").icono}>
        <h3 className="font-bold text-slate-900">{l === "es" ? "1. Qué se pronostica" : "1. What is forecast"}</h3>
        <p>
          {l === "es"
            ? "Para cada horizonte h se entrena un clasificador. 'Hoy' responde si habrá brote en el próximo mes; +7, +14 y +21 días responden si habrá brote alrededor de esa semana, con tolerancia de ±7 días."
            : "A classifier is trained for each horizon h. 'Today' answers whether there will be an outbreak in the next month; +7, +14 and +21 days answer whether there will be one around that week, with ±7 days tolerance."}
        </p>
        <Formula>{`y₀(m,t)  = max{ B(m,t+1), B(m,t+2), B(m,t+3), B(m,t+4) }        ← hoy: 7–28 días
y_h(m,t) = max{ B(m,t+h−1), B(m,t+h), B(m,t+h+1) }   h = 1, 2, 3   ← +7, +14, +21 días`}</Formula>

        <h3 className="font-bold text-slate-900">{l === "es" ? "2. Probabilidad de brote (XGBoost)" : "2. Outbreak probability (XGBoost)"}</h3>
        <p>
          {l === "es"
            ? "Árboles de decisión potenciados por gradiente (XGBoost, función de pérdida logística). Como los brotes son raros, los positivos se ponderan por la razón de negativos a positivos (máximo 20)."
            : "Gradient-boosted decision trees (XGBoost, logistic loss). Because outbreaks are rare, positives are weighted by the negative-to-positive ratio (capped at 20)."}
        </p>
        <Formula>{`p̂_h(m,t) = XGBoost_h( x(m,t) )
scale_pos_weight = min( N(y=0) / N(y=1) , 20 )`}</Formula>

        <h3 className="font-bold text-slate-900">{l === "es" ? "3. Índice de Riesgo Vectorial (IRV, 0–100)" : "3. Vector Risk Index (IRV, 0–100)"}</h3>
        <p>
          {l === "es"
            ? "La probabilidad se convierte en IRV con una interpolación lineal por tramos. Las anclas son percentiles de la probabilidad entre las semanas de brote del año de calibración: IRV 25 detecta el 95 % de los brotes, IRV 50 el 80 % y IRV 70 el 50 %. Así los colores significan lo mismo aunque cambie la proporción de brotes entre años."
            : "The probability is mapped to IRV with piecewise-linear interpolation. Anchors are percentiles of the probability among outbreak weeks in the calibration year: IRV 25 detects 95% of outbreaks, IRV 50 detects 80% and IRV 70 detects 50%. This keeps colors meaningful even when outbreak frequency changes between years."}
        </p>
        <Formula>{`a_k = Q_{1 − s_k}( p̂ | brote, año de calibración ),   s₂₅ = 0.95,  s₅₀ = 0.80,  s₇₀ = 0.50
IRV = interp( p̂ ;  [0, a₂₅, a₅₀, a₇₀, 1]  →  [0, 25, 50, 70, 100] )
Regla: si casos(t−2 … t−5) = 0  ⇒  IRV = min(IRV, 49)     (sin casos recientes no hay alerta)
Confirmación (0.4): si 50 ≤ IRV(t) < 70 y IRV(t−1) < 50  ⇒  IRV = 49   (el naranja necesita 2 semanas;
                    el rojo se emite de inmediato)`}</Formula>
        <p className="text-xs">
          {l === "es"
            ? "La regla de confirmación se adoptó en la versión 0.4 porque fue la única, entre 22 combinaciones de modelo y regla de alerta comparadas con un protocolo fijado antes de correrlas, que mejoró el MCC con un intervalo de confianza que excluye el cero en 2025–2026 (+0.016; IC 95 %: 0.005 a 0.027), a costa de detectar algunos brotes una semana más tarde."
            : "The confirmation rule was adopted in version 0.4 because it was the only one, among 22 model–alert-rule combinations compared under a protocol fixed before running them, that improved MCC with a confidence interval excluding zero in 2025–2026 (+0.016; 95% CI: 0.005 to 0.027), at the cost of flagging some outbreaks one week later."}
        </p>
        {anclas && (
          <p className="text-xs">
            {l === "es" ? "Anclas vigentes del modelo 'hoy' (calibración " : "Current anchors of the 'today' model (calibration "}
            {modelo?.anio_calibracion_modelo_vigente}): a₂₅ = {anclas[1].toFixed(4)}, a₅₀ = {anclas[2].toFixed(4)}, a₇₀ ={" "}
            {anclas[3].toFixed(4)}
          </p>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(["verde", "amarillo", "naranja", "rojo"] as const).map((n) => (
            <div key={n} className="rounded-xl border p-2 text-xs" style={{ borderColor: SEMAFORO[n].borderColor, backgroundColor: `${SEMAFORO[n].color}22` }}>
              <div className="font-bold text-slate-900">
                {{ verde: "0–24", amarillo: "25–49", naranja: "50–69", rojo: "70–100" }[n]}
              </div>
              <div>
                {
                  {
                    verde: l === "es" ? "Sin riesgo relevante" : "No relevant risk",
                    amarillo: l === "es" ? "Vigilancia" : "Watch",
                    naranja: l === "es" ? "Precaución (alerta)" : "Caution (alert)",
                    rojo: l === "es" ? "Alerta alta" : "High alert",
                  }[n]
                }
              </div>
            </div>
          ))}
        </div>

        <h3 className="font-bold text-slate-900">{l === "es" ? "4. ¿Por qué este nivel? (componentes)" : "4. Why this level? (components)"}</h3>
        <p>
          {l === "es"
            ? "Se calcula la contribución de cada variable al pronóstico con valores SHAP de árboles (TreeSHAP) y se suma por grupo. 50 = neutral; más de 50 empuja el riesgo hacia arriba."
            : "Each variable's contribution is computed with tree SHAP values (TreeSHAP) and summed by group. 50 = neutral; above 50 pushes risk up."}
        </p>
        <Formula>{`φ_g = Σ_{j ∈ g} SHAP_j(x)            g ∈ {clima, casos, estructura}
componente_g = 100 / (1 + e^(−φ_g))`}</Formula>

        <h3 className="font-bold text-slate-900">{l === "es" ? "5. Casos esperados" : "5. Expected cases"}</h3>
        <p>
          {l === "es"
            ? "Un segundo modelo XGBoost (pérdida cuadrática) pronostica cuánto cambiarán los casos respecto al nivel reciente, en escala logarítmica."
            : "A second XGBoost model (squared loss) forecasts how much cases will change relative to the recent level, on a log scale."}
        </p>
        <Formula>{`c̄(m,t) = promedio de casos de t−2 a t−5
log(1 + ĉ(m,t+h)) = log(1 + c̄(m,t)) + f_h( x(m,t) )
Señal «el riesgo sube»: IRV(+14 días) − IRV(hoy) > 5`}</Formula>
        <p className="text-xs">
          {l === "es"
            ? "La cifra de casos es muy incierta: en Mérida su R² es negativo (2025 y 2026), es decir, falla más que suponer el promedio. Por eso se muestra como «≈ N» con un aviso. Su dirección (sube, estable, baja) tampoco se publica: acertó igual o menos que decir siempre «estable». En cambio, la señal «el riesgo sube» sí anticipa: las semanas con esa señal tuvieron entre 2.8 y 5.5 veces más brotes a +14 días que las demás (2025 y 2026). Una «baja» del IRV no anticipa menos casos, así que no se muestra. Las bandas de incertidumbre se evaluaron y no alcanzaron la cobertura fijada antes del experimento, por eso no se publican."
            : "The case count is highly uncertain: in Mérida its R² is negative (2025 and 2026), i.e. it does worse than assuming the average. It is therefore shown as \"≈ N\" with a notice. Its direction (up, stable, down) is not published either: it was right as often as, or less than, always saying \"stable\". The \"risk rises\" signal, however, does anticipate: weeks with that signal had 2.8 to 5.5 times more outbreaks at +14 days than the rest (2025 and 2026). An IRV drop does not anticipate fewer cases, so it is not shown. Uncertainty bands were evaluated and did not reach the coverage fixed before the experiment, so they are not published."}
        </p>

        {modelo && (
          <details className="rounded-xl border border-slate-200 p-3">
            <summary className="cursor-pointer text-xs font-bold text-slate-900">
              {l === "es" ? "Hiperparámetros del modelo vigente" : "Current model hyperparameters"}
            </summary>
            <Formula>{JSON.stringify({ clasificador: modelo.xgboost_clasificador, casos: modelo.xgboost_casos }, null, 2)}</Formula>
          </details>
        )}
      </Seccion>

      <Seccion id="colonias" titulo={tituloSeccion("colonias").titulo[l]} icono={tituloSeccion("colonias").icono}>
        <p>
          {l === "es"
            ? "La capa de colonias es una priorización estructural dentro del municipio en alerta, no un pronóstico por colonia. Las colonias son las Áreas Geoestadísticas Básicas (AGEB) del INEGI: urbanas (dentro de ciudades y pueblos) y rurales (el resto del territorio). Como no hay casos públicos por colonia, su valor es el IRV del municipio ajustado por su vulnerabilidad estructural frente a las demás AGEB del mismo municipio: sirve para decidir dónde actuar primero cuando el municipio está en naranja o rojo, y no se ha validado contra casos por colonia. Para las AGEB rurales, los indicadores se obtienen sumando las localidades del Censo que caen dentro de cada una."
            : "The neighborhood layer is a structural prioritization within a municipality on alert, not a neighborhood forecast. Neighborhoods are INEGI's Basic Geostatistical Areas (AGEB): urban (within cities and towns) and rural (the rest of the territory). Since there are no public cases by neighborhood, their value is the municipal IRV adjusted by structural vulnerability relative to other AGEBs in the same municipality: it helps decide where to act first when the municipality is orange or red, and it has not been validated against neighborhood cases. For rural AGEBs, indicators are obtained by summing the Census localities inside each one."}
        </p>
        <Formula>{`z(v) = ( v − media_municipio(v) ) / desv.est._municipio(v)
V = [ z(sin agua dentro) + z(sin drenaje) + z(piso de tierra) − z(escolaridad) + 0.5·z(log densidad) ] / 4.5
IRV_AGEB = clip( IRV_municipio + 15 · clip(V, −2, 2) , 0 , 100 )`}</Formula>
        <p className="text-xs text-slate-500">
          {l === "es" ? "Estimación no validada con casos reales." : "Estimate not validated with real cases."}
        </p>
      </Seccion>

      <Seccion id="validacion" titulo={tituloSeccion("validacion").titulo[l]} icono={tituloSeccion("validacion").icono}>
        <p>
          {l === "es"
            ? "Backtesting sin fuga de información: el modelo se entrena con semanas de 2020 a 2023, se calibra con 2024 y se califica con 2025, un año que nunca vio. 2026 se reporta como validación en vivo (excluyendo las 7 semanas más recientes, aún incompletas)."
            : "Leak-free backtesting: the model is trained on weeks from 2020 to 2023, calibrated on 2024 and scored on 2025, a year it never saw. 2026 is reported as live validation (excluding the 7 most recent, still incomplete weeks)."}
        </p>
        <Formula>{`Métricas principales (desde la 0.4):
PR-AUC = Σ (Sensibilidadₖ − Sensibilidadₖ₋₁) · Precisiónₖ   (referencia sin información = prevalencia)
MCC    = (VP·VN − FP·FN) / √((VP+FP)(VP+FN)(VN+FP)(VN+FN))   (0 = azar, 1 = perfecto)
Sensibilidad (brotes detectados)   = VP / (VP + FN)
Precisión (alertas que aciertan)   = VP / (VP + FP)
Especificidad                      = VN / (VN + FP)
AUC: probabilidad de que una semana con brote tenga IRV mayor que una sin brote
R² = 1 − Σ (y − ŷ)² / Σ (y − ȳ)²,  con y = log(1 + casos)
Alerta = naranja confirmado: IRV ≥ 50 dos semanas seguidas, o IRV ≥ 70 (rojo) en una
Línea base: "habrá brote si la última semana completa (t−2) ya era de brote"`}</Formula>

        <p className="text-xs">
          {l === "es"
            ? "Además, cada pronóstico que emite el sistema (todos los municipios, colonias y horizontes, cada día) se archiva con fecha certificada en GitHub antes de conocerse el resultado y se compara después con los casos reales. Ese histórico Predicción vs Real, con sus métricas por día, semana, mes y año, está disponible en el Tablero municipal."
            : "In addition, every forecast the system issues (all municipalities, neighborhoods and horizons, every day) is archived with a GitHub-certified timestamp before the outcome is known, and later compared with actual cases. That Prediction vs Actual history, with metrics by day, week, month and year, is available in the municipal Dashboard."}
        </p>
        {metricas ? (
          <>
            <div className="overflow-x-auto -mx-1">
              <table className="w-full min-w-[720px] text-xs border-collapse">
                <thead>
                  <tr className="text-left text-slate-600 border-b border-slate-200">
                    <th className="py-2 pr-2"><Termino id="horizonte">{l === "es" ? `Prueba ${metricas.prueba.anio}` : `Test ${metricas.prueba.anio}`}</Termino></th>
                    <th className="py-2 pr-2"><Termino id="prAuc">{l === "es" ? "PR-AUC (prevalencia)" : "PR-AUC (prevalence)"}</Termino></th>
                    <th className="py-2 pr-2"><Termino id="mcc">MCC</Termino></th>
                    <th className="py-2 pr-2"><Termino id="sensibilidad">{l === "es" ? "Brotes detectados (naranja)" : "Outbreaks detected (orange)"}</Termino></th>
                    <th className="py-2 pr-2"><Termino id="precision">{l === "es" ? "Alertas naranja que aciertan" : "Orange alerts correct"}</Termino></th>
                    <th className="py-2 pr-2"><Termino id="sensibilidad">{l === "es" ? "Detectados (rojo)" : "Detected (red)"}</Termino></th>
                    <th className="py-2 pr-2"><Termino id="precision">{l === "es" ? "Alertas rojas que aciertan" : "Red alerts correct"}</Termino></th>
                    <th className="py-2 pr-2"><Termino id="especificidad">{l === "es" ? "Especificidad" : "Specificity"}</Termino></th>
                    <th className="py-2 pr-2"><Termino id="auc">AUC</Termino></th>
                    <th className="py-2 pr-2"><Termino id="brierSkill">{l === "es" ? "Habilidad de Brier" : "Brier skill"}</Termino></th>
                    <th className="py-2 pr-2"><Termino id="lineaBase">{l === "es" ? "Línea base: detecta / acierta" : "Baseline: detects / correct"}</Termino></th>
                    <th className="py-2 pr-2"><Termino id="canalEndemico">{l === "es" ? "Canal endémico: detecta / acierta" : "Endemic channel: detects / correct"}</Termino></th>
                    <th className="py-2"><Termino id="r2log">R² log(casos)</Termino></th>
                  </tr>
                </thead>
                <tbody>
                  {Object.values(metricas.prueba.horizontes).map((h) => (
                    <tr key={h.dias} className="border-b border-slate-100">
                      <td className="py-2 pr-2 font-semibold text-slate-900">{horizonteLabel(h.dias)}</td>
                      <td className="py-2 pr-2 font-semibold">
                        {h.pr_auc ?? "—"}
                        <span className="text-slate-500 font-normal">{h.prevalencia !== undefined ? ` (${(h.prevalencia * 100).toFixed(1)} %)` : ""}</span>
                      </td>
                      <td className="py-2 pr-2 font-semibold">{h.mcc ?? "—"}<span className="text-slate-500 font-normal">{ic(h.ic95?.mcc, (x) => x.toFixed(2))}</span></td>
                      <td className="py-2 pr-2">{pct(h.sensibilidad)}<span className="text-slate-500">{ic(h.ic95?.sensibilidad)}</span></td>
                      <td className="py-2 pr-2">{pct(h.precision)}<span className="text-slate-500">{ic(h.ic95?.precision)}</span></td>
                      <td className="py-2 pr-2">{pct(h.rojo_sensibilidad)}</td>
                      <td className="py-2 pr-2">{pct(h.rojo_precision)}</td>
                      <td className="py-2 pr-2">{pct(h.especificidad)}</td>
                      <td className="py-2 pr-2">{h.auc ?? "—"}<span className="text-slate-500">{ic(h.ic95?.auc, (x) => x.toFixed(2))}</span></td>
                      <td className="py-2 pr-2">{h.brier_skill ?? "—"}</td>
                      <td className="py-2 pr-2">
                        {pct(h.base_sensibilidad)} / {pct(h.base_precision)}
                      </td>
                      <td className="py-2 pr-2">
                        {pct(h.canal_sensibilidad)} / {pct(h.canal_precision)}
                      </td>
                      <td className="py-2">{h.r2_log_casos}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-600">
              {l === "es"
                ? "Entre paréntesis: intervalo de confianza del 95 % (bootstrap por municipio). "
                : "In parentheses: 95% confidence interval (bootstrap by municipality). "}
              {metricas.prueba.horizontes["0"]?.casos_en_tiempo_real
                ? l === "es"
                  ? `El ${Math.round((metricas.prueba.horizontes["0"].casos_en_tiempo_real ?? 0) * 100)} % de las semanas de prueba se calificó con los casos tal como se conocían entonces (corregidos por retraso).`
                  : `${Math.round((metricas.prueba.horizontes["0"].casos_en_tiempo_real ?? 0) * 100)}% of test weeks were scored with cases as known at the time (delay-corrected).`
                : ""}
            </p>
            {metricas.prueba.horizontes["2"]?.desglose && (
              <div className="overflow-x-auto -mx-1">
                <p className="text-xs font-semibold text-slate-800 mb-1">
                  {l === "es"
                    ? `Desglose a +14 días (${metricas.prueba.anio}) por estado y por tamaño de municipio. * = menos de 15 brotes: poco fiable.`
                    : `Breakdown at +14 days (${metricas.prueba.anio}) by state and municipality size. * = fewer than 15 outbreaks: unreliable.`}
                </p>
                <table className="w-full min-w-[520px] text-xs border-collapse">
                  <thead>
                    <tr className="text-left text-slate-600 border-b border-slate-200">
                      <th className="py-1.5 pr-2">{l === "es" ? "Grupo" : "Group"}</th>
                      <th className="py-1.5 pr-2">{l === "es" ? "Municipios" : "Municipalities"}</th>
                      <th className="py-1.5 pr-2"><Termino id="brotes">{l === "es" ? "Brotes" : "Outbreaks"}</Termino></th>
                      <th className="py-1.5 pr-2"><Termino id="prAuc">PR-AUC</Termino></th>
                      <th className="py-1.5 pr-2"><Termino id="mcc">MCC</Termino></th>
                      <th className="py-1.5 pr-2"><Termino id="sensibilidad">{l === "es" ? "Detecta" : "Detects"}</Termino></th>
                      <th className="py-1.5"><Termino id="precision">{l === "es" ? "Acierta" : "Correct"}</Termino></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(["estado", "estrato"] as const).flatMap((tipo) =>
                      Object.entries(metricas.prueba.horizontes["2"].desglose![tipo]).map(([k, v]) => (
                        <tr key={`${tipo}-${k}`} className="border-b border-slate-100">
                          <td className="py-1.5 pr-2">{k}{v.poco_fiable ? " *" : ""}</td>
                          <td className="py-1.5 pr-2 tabular-nums">{v.municipios}</td>
                          <td className="py-1.5 pr-2 tabular-nums">{v.brotes}</td>
                          <td className="py-1.5 pr-2">{v.pr_auc ?? "—"}</td>
                          <td className="py-1.5 pr-2">{v.mcc ?? "—"}</td>
                          <td className="py-1.5 pr-2">{pct(v.sensibilidad)}</td>
                          <td className="py-1.5">{pct(v.precision)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
            <p>
              <strong><Termino id="anticipacion">{l === "es" ? "Anticipación" : "Lead time"}</Termino>: </strong>
              {l === "es"
                ? `de ${metricas.prueba.brotes.inicios} inicios de brote en ${metricas.prueba.anio}, el modelo emitió alerta 14–21 días antes en ${metricas.prueba.brotes.anticipados_14_21_dias} (${metricas.prueba.brotes.porcentaje_anticipado} %).`
                : `of ${metricas.prueba.brotes.inicios} outbreak onsets in ${metricas.prueba.anio}, the model alerted 14–21 days ahead in ${metricas.prueba.brotes.anticipados_14_21_dias} (${metricas.prueba.brotes.porcentaje_anticipado}%).`}
              {metricas.en_vivo &&
                (l === "es"
                  ? ` En ${metricas.en_vivo.anio} (en vivo): ${metricas.en_vivo.brotes.anticipados_14_21_dias} de ${metricas.en_vivo.brotes.inicios} (${metricas.en_vivo.brotes.porcentaje_anticipado} %).`
                  : ` In ${metricas.en_vivo.anio} (live): ${metricas.en_vivo.brotes.anticipados_14_21_dias} of ${metricas.en_vivo.brotes.inicios} (${metricas.en_vivo.brotes.porcentaje_anticipado}%).`)}
            </p>
            <p className="text-xs text-slate-500">
              {l === "es" ? "Métricas generadas: " : "Metrics generated: "}
              {metricas.generado_en}
            </p>
            {experimentos && (
              <div className="space-y-2">
                <h3 className="font-bold text-slate-900">{l === "es" ? "Selección pre-registrada de variables" : "Pre-registered variable selection"}</h3>
                <p className="text-xs">
                  {l === "es"
                    ? `Cada variante se calificó en ${experimentos.anios_seleccion.join(", ")} con origen móvil y datos de casos tal como se conocían; se eligió por la regla fijada antes de ver ${metricas.prueba.anio}: promedio de (AUC + MCC)/2 en los 4 horizontes; ante diferencias menores a 0.005 gana la más simple. Elegida: `
                    : `Each variant was scored on ${experimentos.anios_seleccion.join(", ")} with a rolling origin and cases as known at the time; chosen by the rule fixed before looking at ${metricas.prueba.anio}: mean of (AUC + MCC)/2 over the 4 horizons; differences under 0.005 favor the simpler one. Chosen: `}
                  <strong>{experimentos.elegido}</strong>.
                </p>
                <div className="overflow-x-auto -mx-1">
                  <table className="w-full min-w-[620px] text-xs border-collapse">
                    <thead>
                      <tr className="text-left text-slate-600 border-b border-slate-200">
                        <th className="py-2 pr-2">{l === "es" ? "Variante" : "Variant"}</th>
                        <th className="py-2 pr-2">{l === "es" ? `Puntaje ${experimentos.anios_seleccion[0]}–${experimentos.anios_seleccion.at(-1)}` : "Selection score"}</th>
                        <th className="py-2 pr-2">AUC {metricas.prueba.anio}</th>
                        <th className="py-2 pr-2">{l === "es" ? "Detecta" : "Detects"}</th>
                        <th className="py-2 pr-2">{l === "es" ? "Acierta" : "Correct"}</th>
                        <th className="py-2 pr-2">MCC</th>
                        <th className="py-2">{l === "es" ? "Habilidad de Brier" : "Brier skill"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(experimentos.variantes).map(([n, v]) => {
                        const h0 = v.prueba_2025?.["0"];
                        return (
                          <tr key={n} className={`border-b border-slate-100 ${n === experimentos.elegido ? "bg-[#0E5A6B]/5 font-semibold" : ""}`}>
                            <td className="py-1.5 pr-2">{n}</td>
                            <td className="py-1.5 pr-2">{v.puntaje_seleccion}</td>
                            <td className="py-1.5 pr-2">{h0?.auc ?? "—"}</td>
                            <td className="py-1.5 pr-2">{pct(h0?.sensibilidad)}</td>
                            <td className="py-1.5 pr-2">{pct(h0?.precision)}</td>
                            <td className="py-1.5 pr-2">{h0?.mcc ?? "—"}</td>
                            <td className="py-1.5">{h0?.brier_skill ?? "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3">
              {["backtesting_merida.png", "backtesting_peninsula.png"].map((img) => (
                <img
                  key={img}
                  src={`${MET}/${img}`}
                  alt={l === "es" ? "Casos reales y pronóstico hecho 14 días antes" : "Actual cases and forecast made 14 days earlier"}
                  className="w-full rounded-xl border border-slate-200"
                  loading="lazy"
                />
              ))}
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-500">
            {l === "es" ? "Las métricas aparecerán aquí cuando el pipeline publique metricas.json." : "Metrics will appear here once the pipeline publishes metricas.json."}
          </p>
        )}
      </Seccion>

      <Seccion id="limitaciones" titulo={tituloSeccion("limitaciones").titulo[l]} icono={tituloSeccion("limitaciones").icono}>
        <ul className="list-disc pl-5 space-y-1.5">
          {LIMITACIONES.map((x, i) => (
            <li key={i}>{x[l]}</li>
          ))}
        </ul>
      </Seccion>

      <Seccion id="reproducir" titulo={tituloSeccion("reproducir").titulo[l]} icono={tituloSeccion("reproducir").icono}>
        <p>
          {l === "es"
            ? "Todos los datos procesados y los parámetros del modelo se publican como archivos abiertos. Los datos se actualizan cada día; el modelo y sus métricas, cada semana (viernes):"
            : "All processed data and model parameters are published as open files. Data are updated daily; the model and its metrics, weekly (Fridays):"}
        </p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {DESCARGAS.map((d) => (
            <li key={d.archivo}>
              <a
                href={urlDescarga(d.archivo, MET)}
                {...(d.archivo.startsWith("datos/") ? { target: "_blank", rel: "noopener noreferrer" } : { download: true })}
                className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 hover:bg-slate-50"
              >
                <Download className="w-4 h-4 text-[#0E5A6B] mt-0.5 shrink-0" />
                <span>
                  <span className="block font-mono text-xs text-[#0E5A6B]">{d.archivo.split("/").pop()}</span>
                  <span className="block text-xs text-slate-600">{d.desc[l]}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
        <h3 className="font-bold text-slate-900 mt-3">{l === "es" ? "Cómo citar" : "How to cite"}</h3>
        {cita ? (
          <div className="space-y-2 text-xs">
            <p className="rounded-xl bg-slate-50 border border-slate-200 p-3 font-medium text-slate-800 select-all">{cita.cita}</p>
            <ul className="space-y-0.5">
              {cita.autores.map((a) => (
                <li key={`${a.nombres}-${a.apellidos}`}>
                  {[a.titulo, a.nombres, a.apellidos].filter(Boolean).join(" ")}
                  {a.institucion ? ` — ${a.institucion}` : ""}
                  {a.orcid && (
                    <>
                      {" · "}
                      <a className="text-[#0E5A6B] underline" href={`https://orcid.org/${a.orcid}`} target="_blank" rel="noopener noreferrer">ORCID {a.orcid}</a>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <p>
              {l === "es" ? "Licencias: código " : "Licenses: code "}<strong>{cita.licencia_codigo}</strong>
              {l === "es" ? ", datos " : ", data "}<strong>{cita.licencia_datos}</strong>.{" "}
              {cita.doi ? (
                <a className="text-[#0E5A6B] underline" href={`https://doi.org/${cita.doi}`} target="_blank" rel="noopener noreferrer">DOI {cita.doi}</a>
              ) : (
                <span className="text-slate-500">{l === "es" ? "DOI en trámite (Zenodo)." : "DOI pending (Zenodo)."}</span>
              )}{" "}
              <a className="text-[#0E5A6B] underline" href={`${cita.repositorio}/blob/main/docs/MODEL_CARD.md`} target="_blank" rel="noopener noreferrer">
                {l === "es" ? "Ficha del modelo" : "Model card"}
              </a>{" · "}
              <a className="text-[#0E5A6B] underline" href={`${cita.repositorio}/blob/main/docs/TRIPOD_AI.md`} target="_blank" rel="noopener noreferrer">
                TRIPOD-AI
              </a>
            </p>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            VigiVector Web (v{APP_VERSION}).{" "}
            {l === "es"
              ? "Pronóstico de riesgo de dengue para la Península de Yucatán con datos abiertos de la Secretaría de Salud, NASA e INEGI."
              : "Dengue risk forecasting for the Yucatán Peninsula using open data from Mexico's Ministry of Health, NASA and INEGI."}{" "}
            {modelo ? `${l === "es" ? "Modelo del" : "Model of"} ${modelo.generado_en.slice(0, 10)}.` : ""}
          </p>
        )}
        {publico && (publico.contacto?.correo || publico.contacto?.responsable || (publico.instituciones?.length ?? 0) > 0) && (
          <>
            <h3 className="font-bold text-slate-900 mt-4">{l === "es" ? "Contacto e instituciones" : "Contact and institutions"}</h3>
            {(publico.contacto?.responsable || publico.contacto?.correo || publico.contacto?.telefono) && (
              <p className="text-sm text-slate-700">
                {publico.contacto?.responsable}
                {publico.contacto?.correo && <>{publico.contacto?.responsable ? " · " : ""}<a className="text-[#0E5A6B] underline" href={`mailto:${publico.contacto.correo}`}>{publico.contacto.correo}</a></>}
                {publico.contacto?.telefono && <> · {publico.contacto.telefono}</>}
              </p>
            )}
            {(publico.instituciones?.length ?? 0) > 0 && (
              <ul className="flex flex-wrap items-center gap-4 mt-2">
                {publico.instituciones!.map((i) => {
                  const cuerpo = (
                    <span className="flex items-center gap-2">
                      {i.logo && /^https:\/\//.test(i.logo) && <img src={i.logo} alt="" referrerPolicy="no-referrer" className="h-10 w-auto object-contain" />}
                      <span className="text-sm font-semibold text-slate-800">{i.nombre}</span>
                    </span>
                  );
                  return (
                    <li key={i.nombre}>
                      {i.url && /^https:\/\//.test(i.url) ? <a href={i.url} target="_blank" rel="noopener noreferrer" className="hover:opacity-80">{cuerpo}</a> : cuerpo}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </Seccion>
    </div>
  );
};
