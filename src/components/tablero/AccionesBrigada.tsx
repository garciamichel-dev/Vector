import { CheckCircle2, ClipboardList, Loader2, WifiOff } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { AccionBrigada, GeoFeature, RiskProps, TipoAccionBrigada } from "../../data/types";
import { useI18n } from "../../i18n";
import { listarAccionesBrigada, registrarAccionBrigada } from "../../services/gestion";
import { getHoyMeridaIso } from "../../utils/fechas";
import { useAyuda } from "../../config/ayudas";

/**
 * Registro de acciones de campo de las brigadas. Sirve para (1) llevar el control de lo realizado y
 * (2) distinguir en el histórico las "falsas alarmas" que tuvieron acción (posibles brotes evitados).
 * Funciona sin conexión: Firestore guarda la acción y la envía al reconectar.
 */
const TIPOS: Record<TipoAccionBrigada, { es: string; en: string }> = {
  descacharrizacion: { es: "Descacharrización", en: "Container removal" },
  nebulizacion: { es: "Nebulización (fumigación espacial)", en: "Space spraying (fogging)" },
  rociado_intradomiciliar: { es: "Rociado intradomiciliar", en: "Indoor residual spraying" },
  control_larvario: { es: "Control larvario (larvicida)", en: "Larval control (larvicide)" },
  visita_casa: { es: "Visita casa por casa", en: "House-to-house visit" },
  promocion: { es: "Promoción de la salud", en: "Health promotion" },
  otro: { es: "Otra", en: "Other" },
};

export const AccionesBrigada: React.FC<{ municipioId: string; colonias: GeoFeature<RiskProps>[] }> = ({
  municipioId,
  colonias,
}) => {
  const { idioma } = useI18n();
  const ay = useAyuda();
  const l = idioma === "en" ? "en" : "es";
  const tx = (es: string, en: string) => (l === "es" ? es : en);
  const [fecha, setFecha] = useState(getHoyMeridaIso());
  const [tipo, setTipo] = useState<TipoAccionBrigada>("descacharrizacion");
  const [ageb, setAgeb] = useState("");
  const [viviendas, setViviendas] = useState("");
  const [criaderos, setCriaderos] = useState("");
  const [notas, setNotas] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [acciones, setAcciones] = useState<AccionBrigada[]>([]);
  const [cargando, setCargando] = useState(true);

  const opcionesAgeb = useMemo(
    () => [...colonias].map((c) => c.properties).sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    [colonias]
  );

  const cargar = useCallback(() => {
    setCargando(true);
    listarAccionesBrigada(municipioId)
      .then(setAcciones)
      .catch(() => setAcciones([]))
      .finally(() => setCargando(false));
  }, [municipioId]);

  useEffect(cargar, [cargar]);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    setMensaje(null);
    const zona = opcionesAgeb.find((c) => c.id === ageb);
    try {
      await registrarAccionBrigada({
        fecha,
        municipio_id: municipioId,
        ageb_id: zona?.id,
        ageb_nombre: zona?.nombre,
        tipo,
        viviendas_visitadas: viviendas === "" ? undefined : Number(viviendas),
        criaderos_eliminados: criaderos === "" ? undefined : Number(criaderos),
        notas,
      });
      setMensaje({
        tipo: "ok",
        texto: navigator.onLine
          ? tx("Acción registrada.", "Action recorded.")
          : tx("Sin conexión: la acción se guardó en este dispositivo y se enviará al reconectar.",
               "Offline: the action was saved on this device and will be sent when back online."),
      });
      setViviendas("");
      setCriaderos("");
      setNotas("");
      if (navigator.onLine) cargar();
    } catch (err) {
      setMensaje({ tipo: "error", texto: err instanceof Error ? err.message : tx("No se pudo registrar.", "Could not save.") });
    } finally {
      setGuardando(false);
    }
  };

  const resumen = useMemo(() => {
    const desde = new Date(Date.now() - 28 * 86400000).toISOString().slice(0, 10);
    const r: Partial<Record<TipoAccionBrigada, number>> = {};
    let viv = 0;
    for (const a of acciones) {
      if (a.fecha < desde) continue;
      r[a.tipo] = (r[a.tipo] ?? 0) + 1;
      viv += a.viviendas_visitadas ?? 0;
    }
    return { r, viv };
  }, [acciones]);

  const campo = "min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]";

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
      <div>
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-[#0E5A6B]" />
          {tx("Registro de acciones de brigada", "Field crew action log")}
        </h2>
        <p className="text-xs text-slate-600 mt-1">
          {tx(
            "Registre cada acción de campo. Además del control operativo, permite saber si una alerta que no terminó en brote tuvo intervención (posible brote evitado).",
            "Record every field action. Besides operational tracking, it shows whether an alert that did not become an outbreak had an intervention (possible prevented outbreak)."
          )}
        </p>
      </div>
      <form onSubmit={enviar} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
          {tx("Fecha", "Date")}
          <input type="date" required value={fecha} max={getHoyMeridaIso()} onChange={(e) => setFecha(e.target.value)} className={campo} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
          {tx("Tipo de acción", "Action type")}
          <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoAccionBrigada)} className={campo}>
            {(Object.keys(TIPOS) as TipoAccionBrigada[]).map((k) => (
              <option key={k} value={k}>{TIPOS[k][l]}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
          {tx("Colonia (AGEB), opcional", "Neighborhood (AGEB), optional")}
          <select value={ageb} onChange={(e) => setAgeb(e.target.value)} className={campo}>
            <option value="">{tx("Todo el municipio / no especificada", "Whole municipality / not specified")}</option>
            {opcionesAgeb.map((c) => (
              <option key={c.id} value={c.id}>{c.nombre}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
          {tx("Viviendas visitadas", "Homes visited")}
          <input type="number" min={0} inputMode="numeric" value={viviendas} onChange={(e) => setViviendas(e.target.value)} className={campo} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
          {tx("Criaderos eliminados", "Breeding sites removed")}
          <input type="number" min={0} inputMode="numeric" value={criaderos} onChange={(e) => setCriaderos(e.target.value)} className={campo} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
          {tx("Notas (sin datos personales)", "Notes (no personal data)")}
          <textarea value={notas} maxLength={500} rows={2} onChange={(e) => setNotas(e.target.value)} className={`${campo} py-2`} />
        </label>
        <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
          <button data-ayuda={ay("tablero.registrarAccion")} type="submit" disabled={guardando}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0E5A6B] text-white text-sm font-semibold disabled:opacity-60">
            {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
            {tx("Registrar acción", "Record action")}
          </button>
          {!navigator.onLine && (
            <span className="inline-flex items-center gap-1 text-xs text-amber-900">
              <WifiOff className="w-3.5 h-3.5" /> {tx("Sin conexión: se enviará después", "Offline: will be sent later")}
            </span>
          )}
          {mensaje && (
            <span role="status" className={`inline-flex items-center gap-1 text-xs font-semibold ${mensaje.tipo === "ok" ? "text-emerald-800" : "text-rose-800"}`}>
              {mensaje.tipo === "ok" && <CheckCircle2 className="w-3.5 h-3.5" />} {mensaje.texto}
            </span>
          )}
        </div>
      </form>

      <div>
        <h3 className="text-sm font-bold text-slate-900 mb-2">{tx("Últimas 4 semanas", "Last 4 weeks")}</h3>
        <div className="flex flex-wrap gap-2 text-xs">
          {Object.entries(resumen.r).map(([k, v]) => (
            <span key={k} className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 font-semibold">
              {TIPOS[k as TipoAccionBrigada][l]}: {v}
            </span>
          ))}
          <span className="px-2.5 py-1 rounded-full bg-[#0E5A6B]/10 text-[#0E5A6B] font-semibold">
            {tx("Viviendas visitadas", "Homes visited")}: {resumen.viv.toLocaleString("es-MX")}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
        {cargando ? (
          <div className="py-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#0E5A6B]" /></div>
        ) : acciones.length === 0 ? (
          <p className="py-4 text-sm text-slate-600">{tx("Aún no hay acciones registradas en este municipio.", "No actions recorded in this municipality yet.")}</p>
        ) : (
          <table className="w-full min-w-[560px] text-xs border-collapse">
            <thead className="sticky top-0 bg-white">
              <tr className="text-left text-slate-600 border-b border-slate-200">
                <th className="py-1.5 pr-2">{tx("Fecha", "Date")}</th>
                <th className="py-1.5 pr-2">{tx("Acción", "Action")}</th>
                <th className="py-1.5 pr-2">{tx("Colonia", "Neighborhood")}</th>
                <th className="py-1.5 pr-2">{tx("Viviendas", "Homes")}</th>
                <th className="py-1.5 pr-2">{tx("Criaderos", "Sites")}</th>
                <th className="py-1.5">{tx("Notas", "Notes")}</th>
              </tr>
            </thead>
            <tbody>
              {acciones.map((a) => (
                <tr key={a.id} className="border-b border-slate-100">
                  <td className="py-1.5 pr-2 tabular-nums">{a.fecha}</td>
                  <td className="py-1.5 pr-2">{TIPOS[a.tipo]?.[l] ?? a.tipo}</td>
                  <td className="py-1.5 pr-2">{a.ageb_nombre ?? "—"}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{a.viviendas_visitadas ?? "—"}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{a.criaderos_eliminados ?? "—"}</td>
                  <td className="py-1.5 text-slate-600">{a.notas ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
