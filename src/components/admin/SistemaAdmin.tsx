/** Estado del sistema, integraciones y modelo (con botones para lanzar corridas en GitHub Actions). */
import { CheckCircle2, ExternalLink, MinusCircle, Play, RefreshCw, XCircle } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { VAPID_KEY } from "../../config/push";
import { baseDatos } from "../../config/datos";
import { dataProvider } from "../../data/DataProvider";
import type { Meta } from "../../data/types";
import { cabeceraAppCheck } from "../../services/appcheck";
import { appCheck, auth } from "../../services/firebase";
import { registrarAuditoria } from "../../services/usuarios";
import { Cargando, formatoFecha, Mensaje, Tarjeta, useTx, type Aviso } from "./ui";

const REPO = "garciamichel-dev/Vector";

interface Sistema {
  generado_en?: string;
  version?: string;
  corrida?: { fecha: string; rama: string; id: string; etapas: string[]; fallos: string[] };
  etapas?: Record<string, { ok: boolean; omitida: boolean; ultimo_intento?: string; ultima_actualizacion?: string }>;
  integraciones?: Record<string, boolean>;
  vigilancia?: { fecha?: string; problemas: string[] };
  modelo?: { variante?: string; opciones?: string[]; modo_casos?: string; elegida_en?: string; [k: string]: unknown };
}

interface Corrida { id: number; status: string; conclusion: string | null; created_at: string; html_url: string; event: string; head_branch: string; display_title: string }

async function leerJson<T>(ruta: string): Promise<T | null> {
  try {
    const base = await baseDatos();
    const r = await fetch(`${base}/${ruta}?t=${Date.now()}`, { cache: "no-store" });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

async function llamarAdmin<T>(ruta: string, cuerpo?: object): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const r = await fetch(ruta, {
    method: cuerpo ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}`, ...(await cabeceraAppCheck()) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const d = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
  return d;
}

const Estado: React.FC<{ v: boolean | "omitida" | undefined; si: string; no: string }> = ({ v, si, no }) =>
  v === "omitida" ? (
    <span className="inline-flex items-center gap-1 text-amber-800 text-xs font-semibold"><MinusCircle className="w-4 h-4" />{no}</span>
  ) : v ? (
    <span className="inline-flex items-center gap-1 text-emerald-800 text-xs font-semibold"><CheckCircle2 className="w-4 h-4" />{si}</span>
  ) : (
    <span className="inline-flex items-center gap-1 text-rose-800 text-xs font-semibold"><XCircle className="w-4 h-4" />{no}</span>
  );

const NOMBRES_ETAPA: Record<string, string> = {
  inegi: "INEGI (censo y cartografía)", osm: "OpenStreetMap", dge: "Casos DGE (Salud)", dge_cortes: "Cortes semanales DGE",
  power: "NASA POWER (clima)", imerg: "NASA IMERG (lluvia)", modis: "MODIS (vegetación)", app: "App (reportes y brigadas)",
  modelo: "Entrenamiento del modelo", predecir: "Pronóstico vigente", historico: "Predicción vs real", validacion_colonias: "Validación por colonia",
  publicacion: "Cita (CITATION.cff)", boletin: "Boletín", avisos: "Avisos", vigilancia: "Vigilancia", experimentos: "Experimentos",
  retrospectivo: "Retrospectivo", diagnostico: "Diagnóstico",
};

// ---------------------------------------------------------------- Estado del sistema

export const EstadoSistemaAdmin: React.FC = () => {
  const tx = useTx();
  const [sis, setSis] = useState<Sistema | null | undefined>(undefined);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [corridas, setCorridas] = useState<Corrida[] | null>(null);

  const cargar = useCallback(() => {
    setSis(undefined);
    void leerJson<Sistema>("sistema.json").then(setSis);
    void dataProvider.getMeta().then(setMeta).catch(() => setMeta(null));
    fetch(`https://api.github.com/repos/${REPO}/actions/workflows/datos.yml/runs?per_page=8`)
      .then((r) => (r.ok ? r.json() : { workflow_runs: [] }))
      .then((d: { workflow_runs?: Corrida[] }) => setCorridas(d.workflow_runs ?? []))
      .catch(() => setCorridas([]));
  }, []);
  useEffect(cargar, [cargar]);

  if (sis === undefined) return <Cargando />;
  const etapas = Object.entries(sis?.etapas ?? {});
  const horas = meta ? (Date.now() - new Date(meta.generado_en).getTime()) / 3.6e6 : null;

  return (
    <div className="space-y-4">
      <Tarjeta titulo={tx("Estado del sistema", "System status")}
        descripcion={tx("Última actualización automática, estado de cada fuente y problemas detectados por la vigilancia.", "Latest automatic update, status of each source and problems found by monitoring.")}
        acciones={<button type="button" onClick={cargar} className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold"><RefreshCw className="w-4 h-4" />{tx("Actualizar", "Refresh")}</button>}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-xs text-slate-600">{tx("Datos del mapa", "Map data")}</div>
            <div className={`text-sm font-bold ${horas !== null && horas > 30 ? "text-rose-800" : "text-slate-900"}`}>{meta ? formatoFecha(meta.generado_en) : "—"}</div>
            {horas !== null && <div className="text-[11px] text-slate-500">{tx(`hace ${Math.round(horas)} h`, `${Math.round(horas)} h ago`)}</div>}
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-xs text-slate-600">{tx("Última corrida del proceso", "Last pipeline run")}</div>
            <div className="text-sm font-bold text-slate-900">{formatoFecha(sis?.corrida?.fecha)}</div>
            {sis?.corrida && <div className="text-[11px] text-slate-500">{tx("rama", "branch")} {sis.corrida.rama} · v{sis.version}</div>}
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-xs text-slate-600">{tx("Problemas detectados", "Problems found")}</div>
            <div className={`text-sm font-bold ${(sis?.vigilancia?.problemas.length ?? 0) ? "text-rose-800" : "text-emerald-800"}`}>
              {sis?.vigilancia ? sis.vigilancia.problemas.length : "—"}
            </div>
          </div>
        </div>
        {!sis && <p className="text-xs text-amber-800">{tx("Aún no hay sistema.json: aparecerá tras la próxima actualización automática con esta versión.", "No sistema.json yet: it will appear after the next automatic update with this version.")}</p>}
        {(sis?.vigilancia?.problemas.length ?? 0) > 0 && (
          <ul className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 list-disc pl-6 space-y-1">
            {sis!.vigilancia!.problemas.map((p, i) => <li key={i}>{p}</li>)}
          </ul>
        )}
        {meta && (
          <div>
            <h3 className="text-xs font-bold text-slate-700 mb-1.5">{tx("Fuentes de datos", "Data sources")}</h3>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {meta.fuentes.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-800">{f.nombre}</span>
                  <span className={f.estado === "al_dia" ? "text-emerald-800" : f.estado === "retrasada" ? "text-amber-800" : "text-slate-500"}>
                    {f.estado === "al_dia" ? tx("al día", "up to date") : f.estado === "retrasada" ? tx("atrasada", "delayed") : tx("sin datos", "no data")} · {formatoFecha(f.ultima_actualizacion)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {etapas.length > 0 && (
          <div className="overflow-x-auto">
            <h3 className="text-xs font-bold text-slate-700 mb-1.5">{tx("Etapas del proceso", "Pipeline stages")}</h3>
            <table className="w-full text-xs">
              <thead><tr className="text-left text-slate-600 border-b border-slate-200">
                <th className="py-1.5 pr-3">{tx("Etapa", "Stage")}</th><th className="py-1.5 pr-3">{tx("Último intento", "Last attempt")}</th>
                <th className="py-1.5 pr-3">{tx("Último éxito", "Last success")}</th><th className="py-1.5">{tx("Estado", "Status")}</th>
              </tr></thead>
              <tbody>
                {etapas.map(([k, v]) => (
                  <tr key={k} className="border-b border-slate-100">
                    <td className="py-1.5 pr-3 font-semibold">{NOMBRES_ETAPA[k] ?? k}</td>
                    <td className="py-1.5 pr-3">{formatoFecha(v.ultimo_intento)}</td>
                    <td className="py-1.5 pr-3">{formatoFecha(v.ultima_actualizacion)}</td>
                    <td className="py-1.5"><Estado v={v.omitida ? "omitida" : v.ok} si="OK" no={v.omitida ? tx("omitida (falta secreto)", "skipped (missing secret)") : tx("falló", "failed")} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>

      <Tarjeta titulo={tx("Corridas recientes en GitHub", "Recent GitHub runs")}
        acciones={<a href={`https://github.com/${REPO}/actions/workflows/datos.yml`} target="_blank" rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E5A6B]">{tx("Abrir en GitHub", "Open in GitHub")} <ExternalLink className="w-3.5 h-3.5" /></a>}>
        {corridas === null ? <Cargando /> : corridas.length === 0 ? (
          <p className="text-xs text-slate-600">{tx("No se pudo consultar GitHub (límite de consultas o sin conexión).", "Could not reach GitHub (rate limit or offline).")}</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-xs">
            {corridas.map((c) => (
              <li key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <a href={c.html_url} target="_blank" rel="noreferrer" className="font-semibold text-slate-900 hover:underline">
                  {formatoFecha(c.created_at)} · {c.head_branch} · {c.event === "schedule" ? tx("programada", "scheduled") : c.event === "workflow_dispatch" ? tx("manual", "manual") : c.event}
                </a>
                {c.status !== "completed" ? <span className="text-sky-800 font-semibold">{tx("en curso", "running")}</span>
                  : <Estado v={c.conclusion === "success"} si={tx("correcta", "success")} no={c.conclusion ?? tx("falló", "failed")} />}
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
};

// ---------------------------------------------------------------- Integraciones

export const IntegracionesAdmin: React.FC = () => {
  const tx = useTx();
  const [sis, setSis] = useState<Sistema | null | undefined>(undefined);
  const [srv, setSrv] = useState<Record<string, boolean | number> | null>(null);
  const [errSrv, setErrSrv] = useState<string | null>(null);
  useEffect(() => {
    void leerJson<Sistema>("sistema.json").then(setSis);
    llamarAdmin<Record<string, boolean | number>>("/api/admin/integraciones").then(setSrv).catch((e: Error) => setErrSrv(e.message));
  }, []);
  if (sis === undefined) return <Cargando />;
  const p = sis?.integraciones ?? {};
  const filas: { lugar: string; nombre: string; ok: boolean | undefined; para: [string, string]; como: [string, string] }[] = [
    { lugar: "GitHub", nombre: "FIREBASE_SERVICE_ACCOUNT", ok: p.firebase_service_account, para: ["Leer reportes, brigadas y configuración; notificaciones push", "Read reports, brigades and settings; push notifications"], como: ["Secreto del repositorio (JSON de la cuenta de servicio)", "Repository secret (service-account JSON)"] },
    { lugar: "GitHub", nombre: "GMAIL_USER / GMAIL_APP_PASSWORD", ok: p.gmail, para: ["Avisos, boletín y vigilancia por correo", "Alerts, bulletin and monitoring email"], como: ["Secretos del repositorio (contraseña de aplicación de Gmail)", "Repository secrets (Gmail app password)"] },
    { lugar: "GitHub", nombre: "EARTHDATA_USER / EARTHDATA_PASS", ok: p.earthdata, para: ["Lluvia satelital NASA IMERG", "NASA IMERG satellite rainfall"], como: ["Secretos del repositorio", "Repository secrets"] },
    { lugar: "GitHub", nombre: "WHATSAPP_*", ok: p.whatsapp, para: ["Avisos por WhatsApp (apagado por ahora)", "WhatsApp alerts (off for now)"], como: ["Meta WhatsApp Business Cloud API", "Meta WhatsApp Business Cloud API"] },
    { lugar: "AI Studio", nombre: "GMAIL_USER / GMAIL_APP_PASSWORD", ok: srv ? Boolean(srv.correo_servidor) : undefined, para: ["Correos de solicitudes y decisiones de acceso (al instante)", "Access request and decision emails (instant)"], como: ["Secretos de la app en AI Studio", "App secrets in AI Studio"] },
    { lugar: "AI Studio", nombre: "GITHUB_TOKEN_WORKFLOW", ok: srv ? Boolean(srv.github_workflow) : undefined, para: ["Botones «Lanzar corrida» de la sección Modelo", "«Start run» buttons in the Model section"], como: ["Token de GitHub con permiso Actions: escritura sobre el repositorio", "GitHub token with Actions: write on the repository"] },
    { lugar: "AI Studio", nombre: "GEMINI_API_KEY", ok: srv ? Boolean(srv.gemini) : undefined, para: ["Evaluación de fotos con IA", "AI photo assessment"], como: ["Secreto de la app en AI Studio", "App secret in AI Studio"] },
    { lugar: "App", nombre: "VITE_FCM_VAPID_KEY", ok: Boolean(VAPID_KEY), para: ["Activar notificaciones push en el navegador", "Enable browser push notifications"], como: ["Firebase → Cloud Messaging → certificado push web", "Firebase → Cloud Messaging → web push certificate"] },
    { lugar: "App", nombre: "reCAPTCHA (App Check)", ok: Boolean(appCheck), para: ["Proteger la app contra abuso automatizado", "Protect the app against automated abuse"], como: ["recaptchaSiteKey en firebase-applet-config.json", "recaptchaSiteKey in firebase-applet-config.json"] },
  ];
  return (
    <Tarjeta titulo={tx("Integraciones", "Integrations")}
      descripcion={tx("Qué servicios están configurados. Nunca se muestran los secretos, solo si existen.", "Which services are configured. Secrets are never shown, only whether they exist.")}>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-left text-slate-600 border-b border-slate-200">
            <th className="py-1.5 pr-3">{tx("Dónde", "Where")}</th><th className="py-1.5 pr-3">{tx("Secreto / clave", "Secret / key")}</th>
            <th className="py-1.5 pr-3">{tx("Para qué", "Used for")}</th><th className="py-1.5">{tx("Estado", "Status")}</th>
          </tr></thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.lugar + f.nombre} className="border-b border-slate-100 align-top">
                <td className="py-2 pr-3 font-semibold">{f.lugar}</td>
                <td className="py-2 pr-3 font-mono">{f.nombre}<div className="font-sans text-[11px] text-slate-500">{tx(...f.como)}</div></td>
                <td className="py-2 pr-3">{tx(...f.para)}</td>
                <td className="py-2">{f.ok === undefined ? <span className="text-slate-500">—</span> : <Estado v={f.ok} si={tx("configurado", "configured")} no={tx("falta", "missing")} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {errSrv && <p className="text-xs text-amber-800">{tx("No se pudo consultar el servidor de la app", "Could not query the app server")}: {errSrv}</p>}
      {srv && <p className="text-xs text-slate-600">App Check {srv.app_check_requerido ? tx("obligatorio en el servidor", "enforced on the server") : tx("en modo monitoreo (no obligatorio)", "in monitoring mode (not enforced)")}.</p>}
      {p.envio_avisos === false && sis?.corrida && <p className="text-xs text-slate-600">{tx("La última corrida fue de prueba (rama distinta de main): simuló los envíos.", "The last run was a test (branch other than main): sends were simulated.")}</p>}
    </Tarjeta>
  );
};

// ---------------------------------------------------------------- Modelo

type Metricas = Record<string, { auc?: number | null; mcc?: number | null; sensibilidad?: number | null }>;
interface Experimentos {
  elegido?: string;
  generado_en?: string;
  variantes?: Record<string, { opciones?: string[]; puntaje_seleccion?: number; prueba_2025?: Metricas }>;
}

/** Promedio de una métrica en los horizontes 0–3 (ignora vacíos). */
function promedio(m: Metricas | undefined, k: "auc" | "mcc" | "sensibilidad"): number | null {
  const v = ["0", "1", "2", "3"].map((h) => m?.[h]?.[k]).filter((x): x is number => typeof x === "number");
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export const ModeloAdmin: React.FC = () => {
  const tx = useTx();
  const [sis, setSis] = useState<Sistema | null | undefined>(undefined);
  const [exp, setExp] = useState<Experimentos | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  useEffect(() => {
    void leerJson<Sistema>("sistema.json").then(setSis);
    void leerJson<Experimentos>("metodologia/experimentos.json").then(setExp);
  }, []);
  if (sis === undefined) return <Cargando />;

  const lanzar = async (tipo: string, texto: string) => {
    if (!window.confirm(texto)) return;
    setOcupado(tipo);
    try {
      const r = await llamarAdmin<{ etapas: string }>("/api/admin/workflow", { tipo });
      await registrarAuditoria("corrida", tipo, r.etapas);
      setAviso({ ok: true, texto: tx("Corrida lanzada. Aparecerá en «Corridas recientes» en un minuto (Estado del sistema).", "Run started. It will show in «Recent runs» within a minute (System status).") });
    } catch (e) {
      setAviso({ ok: false, texto: e instanceof Error ? e.message : String(e) });
    } finally {
      setOcupado(null);
    }
  };

  const m = sis?.modelo;
  const botones: { tipo: string; es: string; en: string; conf: [string, string] }[] = [
    { tipo: "actualizar", es: "Actualizar datos y pronóstico ahora", en: "Update data and forecast now", conf: ["Descarga todas las fuentes, reentrena y publica (tarda 20–60 min). ¿Continuar?", "Downloads all sources, retrains and publishes (20–60 min). Continue?"] },
    { tipo: "boletin", es: "Generar el boletín de esta semana", en: "Generate this week's bulletin", conf: ["Genera el PDF de la semana vigente (no se envía por correo fuera del día configurado). ¿Continuar?", "Generates the current week's PDF (not emailed outside the configured day). Continue?"] },
    { tipo: "experimentos", es: "Repetir la selección de variables", en: "Re-run variable selection", conf: ["Vuelve a correr los experimentos pre-registrados y puede cambiar la variante del modelo (tarda ~1 h). ¿Continuar?", "Re-runs the pre-registered experiments and may change the model variant (~1 h). Continue?"] },
    { tipo: "retrospectivo", es: "Regenerar el histórico retrospectivo", en: "Regenerate retrospective history", conf: ["Recalcula los pronósticos simulados de años anteriores (tarda ~30 min). ¿Continuar?", "Recomputes simulated forecasts for past years (~30 min). Continue?"] },
  ];

  return (
    <div className="space-y-4">
      <Tarjeta titulo={tx("Modelo de pronóstico", "Forecast model")}
        descripcion={tx(
          "La variante del modelo la elige una regla pre-registrada (promedio de AUC y MCC en 2022–2024), no a mano: así se evita ajustar el modelo a los resultados. Aquí se consulta la configuración vigente.",
          "The model variant is chosen by a pre-registered rule (mean of AUC and MCC on 2022–2024), not by hand, which avoids tuning the model to the results. This shows the current configuration."
        )}>
        {m ? (
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div className="rounded-xl border border-slate-200 p-3"><dt className="text-xs text-slate-600">{tx("Variante", "Variant")}</dt><dd className="font-bold font-mono">{m.variante ?? "—"}</dd></div>
            <div className="rounded-xl border border-slate-200 p-3"><dt className="text-xs text-slate-600">{tx("Variables opcionales", "Optional variables")}</dt><dd className="font-semibold">{(m.opciones ?? []).join(", ") || tx("ninguna", "none")}</dd></div>
            <div className="rounded-xl border border-slate-200 p-3"><dt className="text-xs text-slate-600">{tx("Casos", "Cases")}</dt><dd className="font-semibold">{m.modo_casos === "tiempo_real" ? tx("en tiempo real (con corrección por retraso)", "real time (delay-corrected)") : m.modo_casos ?? "—"}</dd></div>
          </dl>
        ) : <p className="text-xs text-slate-600">{tx("La configuración aparecerá tras la próxima corrida.", "The configuration will appear after the next run.")}</p>}
        {exp?.variantes && Object.keys(exp.variantes).length > 0 && (
          <div className="overflow-x-auto">
            <h3 className="text-xs font-bold text-slate-700 mb-1.5">
              {tx("Experimentos pre-registrados", "Pre-registered experiments")} · {formatoFecha(exp.generado_en)}
            </h3>
            <table className="w-full text-xs">
              <thead><tr className="text-left text-slate-600 border-b border-slate-200">
                <th className="py-1.5 pr-3">{tx("Variante", "Variant")}</th>
                <th className="py-1.5 pr-3">{tx("Puntaje de selección (2022–24)", "Selection score (2022–24)")}</th>
                <th className="py-1.5 pr-3">AUC 2025</th><th className="py-1.5 pr-3">MCC 2025</th><th className="py-1.5">{tx("Sensibilidad 2025", "Sensitivity 2025")}</th>
              </tr></thead>
              <tbody>
                {Object.entries(exp.variantes).map(([nombre, v]) => {
                  const f = (x: number | null, pct = false) => (x === null ? "—" : pct ? `${Math.round(x * 100)}%` : x.toFixed(3));
                  return (
                    <tr key={nombre} className={`border-b border-slate-100 ${nombre === exp.elegido ? "font-bold text-[#0E5A6B]" : ""}`}>
                      <td className="py-1.5 pr-3 font-mono">{nombre}{nombre === exp.elegido ? " ★" : ""}</td>
                      <td className="py-1.5 pr-3">{v.puntaje_seleccion?.toFixed(4) ?? "—"}</td>
                      <td className="py-1.5 pr-3">{f(promedio(v.prueba_2025, "auc"))}</td>
                      <td className="py-1.5 pr-3">{f(promedio(v.prueba_2025, "mcc"))}</td>
                      <td className="py-1.5">{f(promedio(v.prueba_2025, "sensibilidad"), true)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-[11px] text-slate-500 mt-1">{tx("2025 es el año de prueba: se calculó después de elegir la variante (promedio de los 4 horizontes).", "2025 is the test year: computed after choosing the variant (mean of the 4 horizons).")}</p>
          </div>
        )}
      </Tarjeta>

      <Tarjeta titulo={tx("Lanzar corridas", "Start runs")}
        descripcion={tx("Lanza el proceso en GitHub Actions sobre la rama principal. Requiere el secreto GITHUB_TOKEN_WORKFLOW en AI Studio (ver Integraciones).", "Starts the GitHub Actions pipeline on the main branch. Requires the GITHUB_TOKEN_WORKFLOW secret in AI Studio (see Integrations).")}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {botones.map((b) => (
            <button key={b.tipo} type="button" disabled={ocupado !== null} onClick={() => void lanzar(b.tipo, tx(...b.conf))}
              className="inline-flex items-center gap-2 min-h-[48px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 text-left">
              <Play className="w-4 h-4 text-[#0E5A6B] shrink-0" /> {ocupado === b.tipo ? tx("Lanzando…", "Starting…") : tx(b.es, b.en)}
            </button>
          ))}
        </div>
        <Mensaje aviso={aviso} />
      </Tarjeta>
    </div>
  );
};
