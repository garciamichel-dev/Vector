import { MAPA_CONFIG } from "../config/capas";

export interface LineaTiempoPaso {
  indice: number;
  fechaIso: string; // YYYY-MM-DD
  etiquetaCorta: string;
  etiquetaCompleta: string;
  esHoy: boolean;
  esPronostico: boolean;
  diasDesdeHoy: number;
}

/** Obtiene la fecha YYYY-MM-DD actual en la zona horaria de Mérida. */
export function getHoyMeridaIso(refDate: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: MAPA_CONFIG.zonaHoraria,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(refDate);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "12";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/** Construye los 12 pasos de la línea de tiempo: 8 semanas pasadas, Hoy, y +7, +14, +21 días. */
export function construirPasosLineaTiempo(
  idioma: "es" | "en" | "yua",
  hoyLabel: string,
  refDate: Date = new Date()
): LineaTiempoPaso[] {
  const hoyIso = getHoyMeridaIso(refDate);
  const baseMs = new Date(`${hoyIso}T12:00:00Z`).getTime();
  const locale = idioma === "en" ? "en-US" : "es-MX";
  const fmt = new Intl.DateTimeFormat(locale, {
    timeZone: MAPA_CONFIG.zonaHoraria,
    day: "numeric",
    month: "short",
  });

  const offsetsDias = [-56, -49, -42, -35, -28, -21, -14, -7, 0, 7, 14, 21];

  return offsetsDias.map((dias, indice) => {
    const dt = new Date(baseMs + dias * 24 * 60 * 60 * 1000);
    const fechaIso = dt.toISOString().slice(0, 10);
    const esHoy = dias === 0;
    const esPronostico = dias > 0;
    let etiquetaCorta = fmt.format(dt);
    if (esHoy) {
      etiquetaCorta = hoyLabel;
    } else if (esPronostico) {
      etiquetaCorta = `+${dias}d`;
    }
    return {
      indice,
      fechaIso,
      etiquetaCorta,
      etiquetaCompleta: esHoy ? `${hoyLabel} (${fmt.format(dt)})` : fmt.format(dt),
      esHoy,
      esPronostico,
      diasDesdeHoy: dias,
    };
  });
}

/** Formatea una fecha ISO en la hora de Mérida según el idioma activo (ej. "mar 1 dic 2026, 06:15 h"). */
export function formatearFechaMerida(
  isoString: string,
  idioma: "es" | "en" | "yua"
): string {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString;
  const locale = idioma === "en" ? "en-US" : "es-MX";
  const parts = new Intl.DateTimeFormat(locale, {
    timeZone: MAPA_CONFIG.zonaHoraria,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(dt);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  const weekday = get("weekday").replace(/\.$/, "");
  const day = get("day");
  const month = get("month").replace(/\.$/, "");
  const year = get("year");
  const hour = get("hour");
  const minute = get("minute");

  if (idioma === "en") {
    return `${weekday}, ${month} ${day}, ${year}, ${hour}:${minute} h`;
  }
  return `${weekday} ${day} ${month} ${year}, ${hour}:${minute} h`;
}

/** Calcula texto relativo ("hace 3 h", "3h ago", etc.) respecto al momento actual. */
export function formatearTiempoRelativo(
  isoString: string,
  idioma: "es" | "en" | "yua"
): string {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return "";
  const diffMin = Math.max(0, Math.round((Date.now() - dt.getTime()) / 60000));
  if (diffMin < 2) {
    if (idioma === "en") return "just now";
    if (idioma === "yua") return "beora";
    return "hace un momento";
  }
  if (diffMin < 60) {
    if (idioma === "en") return `${diffMin} min ago`;
    if (idioma === "yua") return `${diffMin} min paachil`;
    return `hace ${diffMin} min`;
  }
  const diffHoras = Math.floor(diffMin / 60);
  if (diffHoras < 24) {
    if (idioma === "en") return `${diffHoras} h ago`;
    if (idioma === "yua") return `${diffHoras} h paachil`;
    return `hace ${diffHoras} h`;
  }
  const diffDias = Math.floor(diffHoras / 24);
  if (idioma === "en") return `${diffDias} d ago`;
  if (idioma === "yua") return `${diffDias} k'iin paachil`;
  return `hace ${diffDias} d`;
}
