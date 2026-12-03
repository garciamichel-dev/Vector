/** Indicador en la barra superior mientras corre el proceso de datos, y aviso cuando termina. */
import { CheckCircle2, Loader2, RefreshCw, X, XCircle } from "lucide-react";
import React, { useEffect, useState } from "react";
import { useCorridasOpcional } from "../../hooks/useCorridas";
import { useI18n } from "../../i18n";
import { avance, describirCorrida, formatoDuracion, verboCorrida } from "../../services/corridas";

/** Lleva a Administración → Modelo y corridas sin recargar la página. */
export function irAPanelCorridas(onIr: () => void) {
  const u = new URL(window.location.href);
  u.pathname = "/administracion";
  u.search = "?seccion=modelo";
  window.history.pushState(window.history.state, "", u.toString());
  window.dispatchEvent(new CustomEvent("vv:seccion-admin", { detail: "modelo" }));
  onIr();
}

export const IndicadorCorrida: React.FC<{ esAdmin: boolean; onIrAdmin: () => void; compacto?: boolean }> = ({ esAdmin, onIrAdmin, compacto }) => {
  const ctx = useCorridasOpcional();
  const { idioma } = useI18n();
  const en = idioma === "en";
  const [, setTic] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTic((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const c = ctx?.activa;
  if (!c) return null;
  const a = avance(c, ctx.pasos, null);
  const enCola = c.estado !== "in_progress";
  const texto = enCola
    ? (en ? "Update queued…" : "Actualización en cola…")
    : `${Math.round(a.fraccion * 100)}% · ${verboCorrida(c.etapas, en)}…`;
  const ayuda = en
    ? `The system is running: ${describirCorrida(c.etapas, true)}${c.programada ? " (scheduled)" : ""}. ${a.restante !== null ? `About ${formatoDuracion(a.restante)} left.` : ""} The map keeps showing the previous data until it finishes.${esAdmin ? " Click to follow it live." : ""}`
    : `El sistema está trabajando: ${describirCorrida(c.etapas)}${c.programada ? " (automática)" : ""}. ${a.restante !== null ? `Faltan unos ${formatoDuracion(a.restante)}.` : ""} El mapa sigue mostrando los datos anteriores hasta que termine.${esAdmin ? " Clic para seguirla en vivo." : ""}`;
  const contenido = (
    <>
      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
      <span className={compacto ? "sr-only" : "truncate"}>{texto}</span>
      {compacto && !enCola && <span>{Math.round(a.fraccion * 100)}%</span>}
    </>
  );
  const clases = "inline-flex items-center gap-1.5 min-h-[32px] max-w-[260px] px-2.5 rounded-full border border-sky-300 bg-sky-50 text-sky-900 text-[11px] font-bold";
  return esAdmin ? (
    <button type="button" className={`${clases} hover:bg-sky-100`} data-ayuda={ayuda} onClick={() => irAPanelCorridas(onIrAdmin)}>
      {contenido}
    </button>
  ) : (
    <span role="status" tabIndex={0} className={clases} data-ayuda={ayuda}>{contenido}</span>
  );
};

/** Aviso flotante al terminar una corrida (para todos si hay datos nuevos; con detalle para administradores). */
export const AvisoTerminoCorrida: React.FC<{ esAdmin: boolean; onIrAdmin: () => void }> = ({ esAdmin, onIrAdmin }) => {
  const ctx = useCorridasOpcional();
  const { idioma } = useI18n();
  const en = idioma === "en";
  const t = ctx?.termino;
  if (!t) return null;
  const c = t.corrida;
  const ok = c.conclusion === "success";
  const cambiaDatos = c.etapas !== "boletin";
  // Las personas sin cuenta de administración solo ven el aviso cuando hay datos nuevos
  if (!esAdmin && !(ok && cambiaDatos)) return null;
  const titulo = ok
    ? (cambiaDatos ? (en ? "Data updated" : "Datos actualizados") : (en ? "Run finished" : "Corrida terminada"))
    : c.conclusion === "cancelled" ? (en ? "Run cancelled" : "Corrida cancelada") : (en ? "The run failed" : "La corrida falló");
  return (
    <div role="status" className="fixed z-50 right-3 bottom-20 md:bottom-4 max-w-sm w-[calc(100%-1.5rem)] sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-xl p-4 flex gap-3">
      {ok ? <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0" /> : <XCircle className="w-6 h-6 text-rose-700 shrink-0" />}
      <div className="flex-1 min-w-0 space-y-1">
        <p className="text-sm font-bold text-slate-900">{titulo}</p>
        <p className="text-xs text-slate-600">
          {describirCorrida(c.etapas, en)}{c.duracion_s ? ` · ${formatoDuracion(c.duracion_s)}` : ""}
          {ok && cambiaDatos ? (en ? ". Reload to see the new forecast." : ". Recarga para ver el pronóstico nuevo.") : ""}
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {ok && cambiaDatos && (
            <button type="button" onClick={() => window.location.reload()} data-ayuda={en ? "Reloads the page to show the newly published data." : "Vuelve a cargar la página para mostrar los datos recién publicados."}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[#0E5A6B] text-white text-xs font-semibold">
              <RefreshCw className="w-3.5 h-3.5" /> {en ? "Reload" : "Recargar"}
            </button>
          )}
          {esAdmin && (
            <button type="button" onClick={() => { ctx.cerrarTermino(); irAPanelCorridas(onIrAdmin); }}
              data-ayuda={en ? "Opens the run log: what each stage did and any errors." : "Abre el registro de la corrida: qué hizo cada etapa y si hubo errores."}
              className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800">
              {en ? "See details" : "Ver detalle"}
            </button>
          )}
        </div>
      </div>
      <button type="button" onClick={ctx.cerrarTermino} aria-label={en ? "Close" : "Cerrar"} data-ayuda={en ? "Hide this notice." : "Ocultar este aviso."}
        className="self-start -mr-1 -mt-1 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
