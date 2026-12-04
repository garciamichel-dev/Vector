/**
 * Corridas del proceso de datos (GitHub Actions): estado, pasos, progreso detallado y cancelación.
 * Los pasos y el historial vienen del servidor de la app (/api/corridas, consulta GitHub con caché);
 * los mensajes detallados de cada etapa, de Firestore corridas/{id} (solo administradores).
 */
import { doc, onSnapshot } from "firebase/firestore";
import { cabeceraAppCheck } from "./appcheck";
import { auth, db } from "./firebase";

export interface Paso { nombre: string; estado: string; conclusion: string | null; inicio: string | null; fin: string | null }
export interface Corrida {
  id: number;
  titulo: string;
  etapas: string;
  programada: boolean;
  rama: string;
  estado: string;
  conclusion: string | null;
  creada: string;
  iniciada: string | null;
  actualizada: string;
  url: string;
  duracion_s: number | null;
  estimado_s: number | null;
}
export interface RespuestaCorridas { activa: Corrida | null; pasos_activa: Paso[]; recientes: Corrida[]; consultado: string }

export interface MensajeProgreso { t: string; n: "info" | "aviso" | "error" | "ok" | "etapa"; x: string }
export interface ProgresoDetallado {
  etapas_plan?: string[];
  etapas_total?: number;
  etapa_indice?: number;
  etapa_actual?: string;
  etapas_estado?: Record<string, "pendiente" | "en_curso" | "ok" | "omitida" | "fallo">;
  duraciones?: Record<string, number>;
  nombres?: Record<string, string>;
  mensajes?: MensajeProgreso[];
  inicio?: string;
  actualizado?: string;
  python_terminado?: string;
  fallos?: string[];
}

export async function obtenerCorridas(): Promise<RespuestaCorridas> {
  const r = await fetch("/api/corridas", { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as RespuestaCorridas;
}

export async function obtenerCorrida(id: number): Promise<{ corrida: Corrida; pasos: Paso[] }> {
  const r = await fetch(`/api/corridas/${id}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as { corrida: Corrida; pasos: Paso[] };
}

async function llamarAdmin<T>(ruta: string, cuerpo: object): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const r = await fetch(ruta, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}`, ...(await cabeceraAppCheck()) },
    body: JSON.stringify(cuerpo),
  });
  const d = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
  return d;
}

export const lanzarCorrida = (tipo: string) => llamarAdmin<{ etapas: string; lanzada: string }>("/api/admin/workflow", { tipo });
export const cancelarCorrida = (id: number) => llamarAdmin<{ ok: boolean }>("/api/admin/workflow/cancelar", { id });

/** Progreso detallado en vivo (lo escribe el proceso si tiene la cuenta de servicio de Firebase). */
export function suscribirProgreso(id: number, cb: (p: ProgresoDetallado | null) => void): () => void {
  return onSnapshot(
    doc(db, "corridas", String(id)),
    (d) => cb(d.exists() ? (d.data() as ProgresoDetallado) : null),
    () => cb(null),
  );
}

/** Nombre legible de lo que hace una corrida según sus etapas. */
/** Texto corto para la barra superior. */
export function verboCorrida(etapas: string, en = false): string {
  const e = etapas.trim();
  if (e === "boletin") return en ? "Building bulletin" : "Generando boletín";
  if (e.startsWith("experimentos")) return en ? "Recomputing model" : "Recalculando modelo";
  if (e.startsWith("retrospectivo")) return en ? "Recomputing history" : "Recalculando histórico";
  return en ? "Updating data" : "Actualizando datos";
}

export function describirCorrida(etapas: string, en = false): string {
  const e = etapas.trim();
  if (e === "todo") return en ? "Weekly update (data, retraining and forecast)" : "Actualización semanal (datos, reentrenamiento y pronóstico)";
  if (e === "diario") return en ? "Daily update (data and forecast, no retraining)" : "Actualización diaria (datos y pronóstico, sin reentrenar)";
  if (e === "boletin") return en ? "Weekly bulletin" : "Boletín semanal";
  if (e.startsWith("experimentos")) return en ? "Variable selection experiments" : "Experimentos de selección de variables";
  if (e.startsWith("retrospectivo")) return en ? "Retrospective history" : "Histórico retrospectivo";
  return (en ? "Stages: " : "Etapas: ") + e;
}

/** Avance estimado (0–1) y segundos restantes, con el tiempo de las corridas anteriores. */
export function avance(c: Corrida, pasos: Paso[], det: ProgresoDetallado | null, ahora = Date.now()) {
  if (c.estado === "completed") return { fraccion: 1, restante: 0, transcurrido: c.duracion_s ?? 0, excedido: false };
  const inicio = new Date(c.iniciada ?? c.creada).getTime();
  const transcurrido = Math.max(0, Math.round((ahora - inicio) / 1000));
  if (c.estado === "queued" || c.estado === "waiting" || c.estado === "pending" || c.estado === "requested") {
    return { fraccion: 0, restante: c.estimado_s, transcurrido, excedido: false };
  }
  const porTiempo = c.estimado_s ? transcurrido / c.estimado_s : null;
  const porEtapas = det?.etapas_total ? Math.max(0, (det.etapa_indice ?? 1) - 0.5) / det.etapas_total : null;
  const porPasos = pasos.length ? pasos.filter((p) => p.estado === "completed").length / pasos.length : null;
  // Con estimación manda el tiempo (igual en la barra superior y en el panel); si no, las etapas o los pasos
  const fraccion = Math.min(0.97, porTiempo ?? porEtapas ?? porPasos ?? 0);
  return {
    fraccion,
    restante: c.estimado_s ? Math.max(0, c.estimado_s - transcurrido) : null,
    transcurrido,
    excedido: !!c.estimado_s && transcurrido > c.estimado_s * 1.15,
  };
}

export function formatoDuracion(s: number | null | undefined): string {
  if (s === null || s === undefined) return "—";
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}
