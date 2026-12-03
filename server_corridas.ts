/**
 * Seguimiento de las corridas del proceso de datos (GitHub Actions, workflow datos.yml).
 *
 *   GET  /api/corridas                 corrida en curso + últimas corridas + tiempo estimado (público)
 *   GET  /api/corridas/:id             pasos de una corrida (público: no contiene datos sensibles)
 *   POST /api/admin/workflow/cancelar  detiene una corrida en curso (solo administradores)
 *
 * El repositorio es público, así que GitHub responde aun sin token; con GITHUB_TOKEN_WORKFLOW el
 * límite de consultas es mucho mayor y la caché se acorta. Todas las personas comparten la misma
 * caché del servidor, así que la página puede consultar cada pocos segundos sin agotar el límite.
 * Los mensajes detallados de cada etapa no pasan por aquí: el proceso los escribe en Firestore
 * (corridas/{id}) y la página de administración los lee directamente.
 */
import type express from "express";

const REPO = "garciamichel-dev/Vector";
const API = `https://api.github.com/repos/${REPO}/actions`;

const NOMBRES_PASO: Record<string, string> = {
  "Obtener el código": "Obtener el código del repositorio",
  "actions/checkout@v4": "Obtener el código del repositorio",
  "actions/setup-python@v5": "Preparar Python",
  "pip install -r requirements.txt": "Instalar las librerías del proceso",
  "Preparar Python": "Preparar Python",
  "Instalar dependencias": "Instalar las librerías del proceso",
  "Restaurar descargas previas": "Recuperar las descargas de la corrida anterior",
  "Correr pipeline": "Descargar datos, entrenar y pronosticar",
  "Vigilancia (fallos y datos atrasados)": "Revisar fallos y datos atrasados",
  "Abrir o actualizar issue si hay problemas": "Registrar problemas en GitHub (si los hay)",
  "Guardar descargas": "Guardar las descargas para la próxima corrida",
  "Subir resultados al repositorio": "Publicar los resultados (el sitio los toma de aquí)",
};

export interface Paso { nombre: string; estado: string; conclusion: string | null; inicio: string | null; fin: string | null }
export interface Corrida {
  id: number;
  titulo: string;
  etapas: string;
  programada: boolean;
  rama: string;
  estado: string; // queued | in_progress | completed | waiting | requested | pending
  conclusion: string | null; // success | failure | cancelled | …
  creada: string;
  iniciada: string | null;
  actualizada: string;
  url: string;
  duracion_s: number | null;
  estimado_s: number | null;
}

interface RunGH {
  id: number; display_title: string; event: string; head_branch: string; status: string; conclusion: string | null;
  created_at: string; run_started_at?: string; updated_at: string; html_url: string;
}

const conToken = () => !!process.env.GITHUB_TOKEN_WORKFLOW;
const encabezados = (): Record<string, string> => ({
  Accept: "application/vnd.github+json",
  "User-Agent": "vigivector",
  ...(conToken() ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN_WORKFLOW}` } : {}),
});

const cache = new Map<string, { t: number; datos: unknown }>();
async function consultar<T>(url: string, vigencia: number): Promise<T> {
  const c = cache.get(url);
  if (c && Date.now() - c.t < vigencia) return c.datos as T;
  const r = await fetch(url, { headers: encabezados() });
  if (!r.ok) {
    if (c) return c.datos as T; // si GitHub falla o limita, se sirve lo último conocido
    throw new Error(`GitHub respondió ${r.status}`);
  }
  const datos = (await r.json()) as T;
  cache.set(url, { t: Date.now(), datos });
  return datos;
}

/** "Datos · todo · manual" → "todo". Corridas anteriores al nombre con etapas: título libre → "todo". */
function etapasDe(titulo: string): string {
  const m = titulo.match(/^Datos · (.+?) · (programada|manual)$/);
  return m ? m[1].trim() : "todo";
}

const segundos = (a?: string | null, b?: string | null) =>
  a && b ? Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000)) : null;

function mediana(v: number[]): number | null {
  if (!v.length) return null;
  const o = [...v].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : Math.round((o[m - 1] + o[m]) / 2);
}

function aCorrida(r: RunGH, todas: RunGH[]): Corrida {
  const etapas = etapasDe(r.display_title);
  // Tiempo estimado: mediana de las últimas corridas exitosas con las mismas etapas
  const previas = todas
    .filter((x) => x.id !== r.id && x.status === "completed" && x.conclusion === "success" && etapasDe(x.display_title) === etapas)
    .slice(0, 10)
    .map((x) => segundos(x.run_started_at ?? x.created_at, x.updated_at))
    .filter((x): x is number => x !== null && x > 30);
  return {
    id: r.id,
    titulo: r.display_title,
    etapas,
    programada: r.event === "schedule",
    rama: r.head_branch,
    estado: r.status,
    conclusion: r.conclusion,
    creada: r.created_at,
    iniciada: r.run_started_at ?? null,
    actualizada: r.updated_at,
    url: r.html_url,
    duracion_s: r.status === "completed" ? segundos(r.run_started_at ?? r.created_at, r.updated_at) : null,
    estimado_s: mediana(previas),
  };
}

async function listar(): Promise<Corrida[]> {
  const d = await consultar<{ workflow_runs: RunGH[] }>(`${API}/workflows/datos.yml/runs?per_page=60`, conToken() ? 8000 : 45000);
  const runs = d.workflow_runs ?? [];
  return runs.slice(0, 15).map((r) => aCorrida(r, runs));
}

async function pasos(id: number, enCurso: boolean): Promise<Paso[]> {
  const d = await consultar<{ jobs: { name: string; status: string; conclusion: string | null; started_at: string | null; completed_at: string | null; steps?: { name: string; status: string; conclusion: string | null; started_at: string | null; completed_at: string | null }[] }[] }>(
    `${API}/runs/${id}/jobs?per_page=10`, enCurso ? (conToken() ? 6000 : 45000) : 10 * 60 * 1000);
  const salida: Paso[] = [];
  for (const j of d.jobs ?? []) {
    if (j.name === "pages") {
      // La publicación en GitHub Pages se resume en un solo paso
      if (j.conclusion !== "skipped") {
        salida.push({ nombre: "Publicar copia de los datos en GitHub Pages", estado: j.status, conclusion: j.conclusion, inicio: j.started_at, fin: j.completed_at });
      }
      continue;
    }
    for (const s of j.steps ?? []) {
      if (/^(Set up job|Complete job|Post )/.test(s.name)) continue;
      if (s.conclusion === "skipped") continue;
      salida.push({ nombre: NOMBRES_PASO[s.name.replace(/^Run /, "")] ?? s.name.replace(/^Run /, ""), estado: s.status, conclusion: s.conclusion, inicio: s.started_at, fin: s.completed_at });
    }
  }
  return salida;
}

export function registrarCorridas(
  app: express.Express,
  limite: express.RequestHandler,
  esAdminReq: (req: express.Request) => Promise<boolean>,
): void {
  app.get("/api/corridas", limite, async (_req, res) => {
    try {
      const recientes = await listar();
      const activa = recientes.find((c) => c.estado !== "completed") ?? null;
      res.json({
        activa,
        pasos_activa: activa ? await pasos(activa.id, true).catch(() => []) : [],
        recientes,
        consultado: new Date().toISOString(),
      });
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : "No se pudo consultar GitHub." });
    }
  });

  app.get("/api/corridas/:id", limite, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return void res.status(400).json({ error: "Corrida inválida." });
    try {
      const r = await consultar<RunGH>(`${API}/runs/${id}`, conToken() ? 6000 : 45000);
      if (!r.display_title) return void res.status(404).json({ error: "Corrida no encontrada." });
      const lista = await consultar<{ workflow_runs: RunGH[] }>(`${API}/workflows/datos.yml/runs?per_page=60`, conToken() ? 8000 : 45000);
      res.json({ corrida: aCorrida(r, lista.workflow_runs ?? []), pasos: await pasos(id, r.status !== "completed") });
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : "No se pudo consultar GitHub." });
    }
  });

  app.post("/api/admin/workflow/cancelar", limite, async (req, res) => {
    if (!(await esAdminReq(req))) return void res.status(403).json({ error: "Solo administradores." });
    const id = Number((req.body as { id?: unknown }).id);
    if (!Number.isSafeInteger(id) || id <= 0) return void res.status(400).json({ error: "Corrida inválida." });
    if (!conToken()) return void res.status(503).json({ error: "Falta el secreto GITHUB_TOKEN_WORKFLOW en el servidor." });
    const r = await fetch(`${API}/runs/${id}/cancel`, { method: "POST", headers: encabezados() });
    if (r.status !== 202 && !r.ok) return void res.status(502).json({ error: `GitHub respondió ${r.status} (¿la corrida ya terminó?).` });
    cache.clear();
    res.json({ ok: true });
  });
}

/** Después de lanzar una corrida: olvidar la lista en caché para que aparezca de inmediato. */
export function limpiarCacheCorridas(): void {
  cache.clear();
}
