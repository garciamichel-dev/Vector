/**
 * Lanzar corridas y seguirlas en vivo: pasos de GitHub, etapas y mensajes del proceso, barra de
 * avance con tiempo estimado, cancelar e historial con el registro de cada corrida.
 */
import { CheckCircle2, Circle, Clock, ExternalLink, Loader2, MinusCircle, Play, Square, XCircle } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useCorridas } from "../../hooks/useCorridas";
import {
  avance, cancelarCorrida, describirCorrida, formatoDuracion, lanzarCorrida, obtenerCorrida, suscribirProgreso,
  type Corrida, type Paso, type ProgresoDetallado,
} from "../../services/corridas";
import { registrarAuditoria } from "../../services/usuarios";
import { Mensaje, Tarjeta, useTx, type Aviso } from "./ui";

const BOTONES: { tipo: string; es: string; en: string; ayuda: [string, string]; conf: [string, string] }[] = [
  {
    tipo: "actualizar", es: "Actualizar datos y pronóstico ahora", en: "Update data and forecast now",
    ayuda: [
      "Descarga todas las fuentes (casos de la Secretaría de Salud, clima, lluvia, censo, OpenStreetMap y reportes de la app), vuelve a entrenar el modelo, calcula el pronóstico vigente, actualiza el histórico y publica todo en el sitio. Tarda de 5 a 30 minutos. Es lo que hace la corrida semanal de los viernes; las corridas diarias solo actualizan datos y pronóstico con el modelo de la semana.",
      "Downloads every source (health ministry cases, weather, rainfall, census, OpenStreetMap and app reports), retrains the model, computes the current forecast, updates the history and publishes everything. Takes 5–30 minutes. This is what the weekly Friday run does; daily runs only refresh data and the forecast with that week's model.",
    ],
    conf: ["Se descargarán todas las fuentes, se reentrenará el modelo y se publicará el pronóstico (5–30 min). ¿Continuar?", "All sources will be downloaded, the model retrained and the forecast published (5–30 min). Continue?"],
  },
  {
    tipo: "boletin", es: "Generar el boletín de esta semana", en: "Generate this week's bulletin",
    ayuda: [
      "Genera el PDF del boletín semanal con los datos ya publicados y lo agrega a Tablero → Boletines. No se envía por correo si hoy no es el día configurado en Administración → Boletín. Tarda 1–2 minutos.",
      "Builds the weekly bulletin PDF from the published data and adds it to Dashboard → Bulletins. It is not emailed unless today is the day set in Administration → Bulletin. Takes 1–2 minutes.",
    ],
    conf: ["Se generará el PDF de la semana vigente (no se envía por correo fuera del día configurado). ¿Continuar?", "The current week's PDF will be generated (not emailed outside the configured day). Continue?"],
  },
  {
    tipo: "experimentos", es: "Repetir la selección de variables", en: "Re-run variable selection",
    ayuda: [
      "Vuelve a correr los experimentos pre-registrados (variantes A–F del modelo) con la regla fija de selección y, si otra variante gana, el modelo cambia a esa. Úselo solo tras agregar fuentes o años nuevos. Tarda alrededor de 1 hora.",
      "Re-runs the pre-registered experiments (model variants A–F) with the fixed selection rule; if another variant wins, the model switches to it. Only use after adding new sources or years. Takes about 1 hour.",
    ],
    conf: ["Se repetirán los experimentos y la variante del modelo puede cambiar (~1 h). ¿Continuar?", "Experiments will be re-run and the model variant may change (~1 h). Continue?"],
  },
  {
    tipo: "retrospectivo", es: "Regenerar el histórico retrospectivo", en: "Regenerate retrospective history",
    ayuda: [
      "Recalcula los pronósticos simulados de 2022 en adelante con el modelo actual, como si se hubieran emitido cada semana. Alimenta la pestaña Histórico y la validación publicada. Tarda alrededor de 30 minutos.",
      "Recomputes simulated forecasts since 2022 with the current model, as if issued every week. Feeds the History tab and the published validation. Takes about 30 minutes.",
    ],
    conf: ["Se recalcularán los pronósticos simulados de años anteriores (~30 min). ¿Continuar?", "Simulated forecasts for past years will be recomputed (~30 min). Continue?"],
  },
];

const hora = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("es-MX", { timeZone: "America/Merida", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }) : "";
const fechaCorta = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("es-MX", { timeZone: "America/Merida", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "—";

const IconoEstado: React.FC<{ estado: string; conclusion?: string | null }> = ({ estado, conclusion }) => {
  if (estado === "in_progress" || estado === "en_curso") return <Loader2 className="w-4 h-4 animate-spin text-sky-700 shrink-0" />;
  if (estado === "completed" || estado === "ok") {
    if (estado === "ok" || conclusion === "success") return <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />;
    if (conclusion === "cancelled") return <MinusCircle className="w-4 h-4 text-slate-500 shrink-0" />;
    return <XCircle className="w-4 h-4 text-rose-700 shrink-0" />;
  }
  if (estado === "fallo") return <XCircle className="w-4 h-4 text-rose-700 shrink-0" />;
  if (estado === "omitida") return <MinusCircle className="w-4 h-4 text-amber-700 shrink-0" />;
  return <Circle className="w-4 h-4 text-slate-300 shrink-0" />;
};

function etiquetaResultado(c: Corrida, tx: (a: string, b: string) => string): { texto: string; color: string } {
  if (c.estado !== "completed") return c.estado === "in_progress"
    ? { texto: tx("en curso", "running"), color: "bg-sky-100 text-sky-900 border-sky-300" }
    : { texto: tx("en cola", "queued"), color: "bg-slate-100 text-slate-800 border-slate-300" };
  if (c.conclusion === "success") return { texto: tx("correcta", "success"), color: "bg-emerald-100 text-emerald-900 border-emerald-300" };
  if (c.conclusion === "cancelled") return { texto: tx("cancelada", "cancelled"), color: "bg-slate-100 text-slate-700 border-slate-300" };
  return { texto: tx("falló", "failed"), color: "bg-rose-100 text-rose-900 border-rose-300" };
}

export const CorridasAdmin: React.FC = () => {
  const tx = useTx();
  const en = tx("es", "en") === "en";
  const { datos, activa, pasos: pasosActiva, esperandoDesde, marcarLanzada, refrescar } = useCorridas();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [seleccion, setSeleccion] = useState<number | null>(null);

  // Al aparecer una corrida en curso, se sigue automáticamente
  useEffect(() => {
    if (activa) setSeleccion((s) => (s === null || s !== activa.id ? activa.id : s));
  }, [activa?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const recientes = datos?.recientes ?? [];
  const idVista = seleccion ?? activa?.id ?? recientes[0]?.id ?? null;

  const lanzar = async (b: (typeof BOTONES)[number]) => {
    if (!window.confirm(tx(...b.conf))) return;
    setOcupado(b.tipo);
    try {
      const r = await lanzarCorrida(b.tipo);
      await registrarAuditoria("corrida", b.tipo, r.etapas);
      marcarLanzada();
      setSeleccion(null);
      setAviso({ ok: true, texto: tx("Corrida solicitada. GitHub tarda unos segundos en iniciarla; aquí abajo verás su avance.", "Run requested. GitHub takes a few seconds to start it; you'll see its progress below.") });
      window.setTimeout(() => void refrescar(), 4000);
    } catch (e) {
      setAviso({ ok: false, texto: e instanceof Error ? e.message : String(e) });
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="space-y-4">
      <Tarjeta titulo={tx("Lanzar corridas", "Start runs")}
        descripcion={tx(
          "Lanza el proceso en GitHub Actions sobre la rama principal y síguelo en vivo aquí mismo. Pasa el ratón sobre cada botón para ver qué hace. Requiere el secreto GITHUB_TOKEN_WORKFLOW en AI Studio.",
          "Starts the GitHub Actions pipeline on the main branch and follows it live here. Hover over each button to see what it does. Requires the GITHUB_TOKEN_WORKFLOW secret in AI Studio."
        )}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {BOTONES.map((b) => (
            <button key={b.tipo} type="button" disabled={ocupado !== null || !!activa} onClick={() => void lanzar(b)}
              data-ayuda={tx(...b.ayuda) + (activa ? tx(" (Disponible cuando termine la corrida en curso.)", " (Available when the current run finishes.)") : "")}
              className="inline-flex items-center gap-2 min-h-[48px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 text-left">
              <Play className="w-4 h-4 text-[#0E5A6B] shrink-0" /> {ocupado === b.tipo ? tx("Lanzando…", "Starting…") : tx(b.es, b.en)}
            </button>
          ))}
        </div>
        {activa && <p className="text-xs text-slate-600">{tx("Hay una corrida en curso: los botones se activan cuando termine.", "A run is in progress: buttons are enabled when it finishes.")}</p>}
        {esperandoDesde && !activa && (
          <p className="text-xs text-sky-800 inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" />{tx("Esperando a que GitHub inicie la corrida…", "Waiting for GitHub to start the run…")}</p>
        )}
        <Mensaje aviso={aviso} />
      </Tarjeta>

      {idVista !== null && (
        <DetalleCorrida
          key={idVista}
          id={idVista}
          base={recientes.find((c) => c.id === idVista) ?? (activa?.id === idVista ? activa : null)}
          pasosVivos={activa?.id === idVista ? pasosActiva : null}
          en={en}
        />
      )}

      <Tarjeta titulo={tx("Historial de corridas", "Run history")}
        descripcion={tx("Las últimas corridas, manuales y automáticas. Elige una para ver su registro.", "Latest runs, manual and automatic. Pick one to see its log.")}>
        {recientes.length === 0 ? (
          <p className="text-xs text-slate-600">{datos ? tx("Sin corridas.", "No runs.") : tx("Consultando GitHub…", "Querying GitHub…")}</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-xs">
            {recientes.map((c) => {
              const r = etiquetaResultado(c, tx);
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => setSeleccion(c.id)} aria-current={idVista === c.id ? "true" : undefined}
                    data-ayuda={tx("Muestra los pasos y mensajes de esta corrida.", "Shows the steps and messages of this run.")}
                    className={`w-full py-2 px-2 rounded-lg flex flex-wrap items-center gap-2 text-left hover:bg-slate-50 ${idVista === c.id ? "bg-slate-100" : ""}`}>
                    <span className="font-semibold text-slate-900 flex-1 min-w-[180px]">{describirCorrida(c.etapas, en)}</span>
                    <span className="text-slate-600">{fechaCorta(c.creada)} · {c.programada ? tx("automática", "scheduled") : tx("manual", "manual")}{c.rama !== "main" ? ` · ${c.rama}` : ""}</span>
                    <span className="text-slate-600 w-20 text-right">{formatoDuracion(c.duracion_s)}</span>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${r.color}`}>{r.texto}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
};

const DetalleCorrida: React.FC<{ id: number; base: Corrida | null; pasosVivos: Paso[] | null; en: boolean }> = ({ id, base, pasosVivos, en }) => {
  const tx = useTx();
  const [corrida, setCorrida] = useState<Corrida | null>(base);
  const [pasos, setPasos] = useState<Paso[]>(pasosVivos ?? []);
  const [det, setDet] = useState<ProgresoDetallado | null | undefined>(undefined);
  const [cancelando, setCancelando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [, setTic] = useState(0);
  const caja = useRef<HTMLDivElement>(null);
  const pegado = useRef(true);

  useEffect(() => setCorrida(base), [base]);
  useEffect(() => {
    if (pasosVivos) setPasos(pasosVivos);
  }, [pasosVivos]);
  // Corridas terminadas (o si aún no hay pasos): se consultan una vez
  useEffect(() => {
    if (pasosVivos) return;
    obtenerCorrida(id).then((r) => { setCorrida(r.corrida); setPasos(r.pasos); }).catch(() => {});
  }, [id, pasosVivos]);
  useEffect(() => suscribirProgreso(id, setDet), [id]);
  useEffect(() => {
    const t = window.setInterval(() => setTic((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  // Desplazamiento automático del registro (salvo que la persona haya subido a leer)
  const mensajes = det?.mensajes ?? [];
  useEffect(() => {
    if (caja.current && pegado.current) caja.current.scrollTop = caja.current.scrollHeight;
  }, [mensajes.length]);

  const a = useMemo(() => (corrida ? avance(corrida, pasos, det ?? null) : null), [corrida, pasos, det, Date.now() / 1000 | 0]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!corrida || !a) return <Tarjeta titulo={tx("Corrida", "Run")}><p className="text-xs text-slate-600">{tx("Cargando…", "Loading…")}</p></Tarjeta>;

  const enCurso = corrida.estado !== "completed";
  const r = etiquetaResultado(corrida, tx);
  const plan = det?.etapas_plan ?? [];
  const nombres = det?.nombres ?? {};

  const cancelar = async () => {
    if (!window.confirm(tx("¿Detener esta corrida? Lo que ya se publicó se conserva; lo que estaba a medias se descarta.", "Stop this run? What was already published is kept; work in progress is discarded."))) return;
    setCancelando(true);
    try {
      await cancelarCorrida(corrida.id);
      await registrarAuditoria("corrida_cancelar", String(corrida.id), corrida.etapas);
      setAviso({ ok: true, texto: tx("Cancelación solicitada. GitHub la detiene en unos segundos.", "Cancellation requested. GitHub stops it within seconds.") });
    } catch (e) {
      setAviso({ ok: false, texto: e instanceof Error ? e.message : String(e) });
    } finally {
      setCancelando(false);
    }
  };

  return (
    <Tarjeta
      titulo={`${describirCorrida(corrida.etapas, en)}${enCurso ? tx(" · en vivo", " · live") : ""}`}
      descripcion={`${fechaCorta(corrida.creada)} · ${corrida.programada ? tx("automática", "scheduled") : tx("manual", "manual")} · ${tx("rama", "branch")} ${corrida.rama} · ${tx("etapas", "stages")}: ${corrida.etapas}`}
      acciones={
        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-2.5 py-1 rounded-full border text-[11px] font-bold ${r.color}`}>{r.texto}</span>
          {enCurso && (
            <button type="button" onClick={() => void cancelar()} disabled={cancelando}
              data-ayuda={tx("Detiene la corrida en GitHub. Los datos ya publicados no se pierden; la siguiente actualización automática vuelve a empezar desde el principio.", "Stops the run on GitHub. Already-published data is kept; the next automatic update starts over.")}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-rose-300 text-rose-800 text-xs font-semibold disabled:opacity-60">
              <Square className="w-3.5 h-3.5" /> {cancelando ? tx("Cancelando…", "Cancelling…") : tx("Cancelar", "Cancel")}
            </button>
          )}
          <a href={corrida.url} target="_blank" rel="noreferrer" data-ayuda={tx("Abre esta corrida en GitHub Actions, con el registro técnico completo.", "Opens this run in GitHub Actions with the full technical log.")}
            className="inline-flex items-center gap-1 min-h-[36px] px-2 text-xs font-semibold text-[#0E5A6B]">GitHub <ExternalLink className="w-3.5 h-3.5" /></a>
        </div>
      }>
      {/* Barra de avance */}
      <div className="space-y-1.5">
        <div className="h-3 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(a.fraccion * 100)}>
          <div className={`h-full rounded-full transition-all duration-1000 ${!enCurso && corrida.conclusion !== "success" ? "bg-rose-500" : enCurso ? "bg-sky-600" : "bg-emerald-600"}`}
            style={{ width: `${Math.max(2, a.fraccion * 100)}%` }} />
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-700">
          <span className="font-semibold">{enCurso ? `${Math.round(a.fraccion * 100)}%` : r.texto}
            {det?.etapa_actual && enCurso ? ` · ${tx("etapa", "stage")} ${det.etapa_indice}/${det.etapas_total}: ${nombres[det.etapa_actual] ?? det.etapa_actual}` : ""}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            {enCurso
              ? `${tx("transcurrido", "elapsed")} ${formatoDuracion(a.transcurrido)}${a.restante !== null ? (a.excedido ? tx(" · tarda más de lo habitual", " · taking longer than usual") : ` · ${tx("faltan ~", "~")}${formatoDuracion(a.restante)}${en ? " left" : ""}`) : ""}`
              : `${tx("duró", "took")} ${formatoDuracion(corrida.duracion_s)}`}
          </span>
        </div>
        {corrida.estimado_s && enCurso && (
          <p className="text-[11px] text-slate-500">{tx(`Estimación basada en la mediana de las últimas corridas iguales (${formatoDuracion(corrida.estimado_s)}).`, `Estimate from the median of recent identical runs (${formatoDuracion(corrida.estimado_s)}).`)}</p>
        )}
      </div>
      <Mensaje aviso={aviso} />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,320px)_1fr] gap-4">
        <div className="space-y-4">
          <div>
            <h3 className="text-xs font-bold text-slate-700 mb-1.5">{tx("Pasos en GitHub", "GitHub steps")}</h3>
            {pasos.length === 0 ? <p className="text-xs text-slate-500">{tx("Aún sin pasos.", "No steps yet.")}</p> : (
              <ol className="space-y-1">
                {pasos.map((p, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs">
                    <IconoEstado estado={p.estado} conclusion={p.conclusion} />
                    <span className={`flex-1 ${p.estado === "in_progress" ? "font-bold text-slate-900" : "text-slate-700"}`}>{p.nombre}</span>
                    <span className="text-slate-500 tabular-nums">{p.inicio && p.fin ? formatoDuracion(Math.round((new Date(p.fin).getTime() - new Date(p.inicio).getTime()) / 1000)) : ""}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          {plan.length > 0 && (
            <div>
              <h3 className="text-xs font-bold text-slate-700 mb-1.5">{tx("Etapas del proceso", "Pipeline stages")}</h3>
              <ol className="space-y-1">
                {plan.concat(det?.etapas_estado?.vigilancia && !plan.includes("vigilancia") ? ["vigilancia"] : []).map((e) => {
                  const est = det?.etapas_estado?.[e] ?? "pendiente";
                  return (
                    <li key={e} className="flex items-start gap-2 text-xs">
                      <IconoEstado estado={est} />
                      <span className={`flex-1 ${est === "en_curso" ? "font-bold text-slate-900" : "text-slate-700"}`}>{nombres[e] ?? e}</span>
                      <span className="text-slate-500 tabular-nums">{det?.duraciones?.[e] !== undefined ? formatoDuracion(det.duraciones[e]) : ""}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>

        <div>
          <h3 className="text-xs font-bold text-slate-700 mb-1.5">{tx("Qué está haciendo el sistema", "What the system is doing")}</h3>
          {det === undefined ? (
            <p className="text-xs text-slate-500">{tx("Conectando…", "Connecting…")}</p>
          ) : !det ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {tx(
                "No hay mensajes detallados para esta corrida. Aparecen cuando el secreto FIREBASE_SERVICE_ACCOUNT está configurado en GitHub (corridas posteriores a ese cambio). Mientras tanto se muestran los pasos de GitHub.",
                "No detailed messages for this run. They appear once the FIREBASE_SERVICE_ACCOUNT secret is set in GitHub (runs after that change). Meanwhile, GitHub steps are shown."
              )}
            </div>
          ) : (
            <div ref={caja} onScroll={(e) => {
              const el = e.currentTarget;
              pegado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }} className="h-[420px] overflow-y-auto rounded-xl border border-slate-200 bg-slate-950 text-slate-100 p-3 font-mono text-[11.5px] leading-relaxed" aria-live="polite">
              {mensajes.map((m, i) => (
                <div key={i} className={
                  m.n === "error" ? "text-rose-300" : m.n === "aviso" ? "text-amber-300" : m.n === "ok" ? "text-emerald-300" : m.n === "etapa" ? "text-sky-300 font-bold mt-1.5" : "text-slate-200"
                }>
                  <span className="text-slate-500 mr-2">{hora(m.t)}</span>{m.x}
                </div>
              ))}
              {enCurso && <div className="text-slate-500 animate-pulse">▍</div>}
            </div>
          )}
        </div>
      </div>
    </Tarjeta>
  );
};
