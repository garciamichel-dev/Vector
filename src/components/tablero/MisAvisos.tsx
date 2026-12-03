import { Bell, BellOff, CheckCircle2, FileText, Loader2, Mail, MessageCircle, Smartphone } from "lucide-react";
import React, { useEffect, useState } from "react";
import { baseDatos } from "../../config/datos";
import type { PreferenciasAvisos, UsuarioPerfil } from "../../data/types";
import { useI18n } from "../../i18n";
import { guardarPreferenciasAvisos } from "../../services/gestion";
import { activarPush, estadoPush, type EstadoPush } from "../../services/push";
import { useAyuda } from "../../config/ayudas";

/**
 * Preferencias de avisos del usuario: correo, notificaciones push en este dispositivo, WhatsApp
 * (cuando se active) y boletín semanal. Los avisos llegan cuando un municipio asignado sube a naranja
 * o rojo; los administradores reciben los de toda la Península.
 */
export const MisAvisos: React.FC<{ perfil: UsuarioPerfil; nombresMunicipios: Map<string, string> }> = ({
  perfil,
  nombresMunicipios,
}) => {
  const { idioma } = useI18n();
  const ay = useAyuda();
  const tx = (es: string, en: string) => (idioma === "en" ? en : es);
  const esGestor = perfil.rol === "municipio" || perfil.rol === "admin";
  const [pref, setPref] = useState<PreferenciasAvisos>({
    correo: perfil.avisos?.correo ?? esGestor,
    push: perfil.avisos?.push ?? false,
    whatsapp: perfil.avisos?.whatsapp ?? false,
    boletin: perfil.avisos?.boletin ?? esGestor,
  });
  const [telefono, setTelefono] = useState(perfil.telefono ?? "");
  const [push, setPush] = useState<EstadoPush>("inactivo");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);

  useEffect(() => {
    void estadoPush().then(setPush);
  }, []);

  const guardar = async (nuevo: PreferenciasAvisos) => {
    setPref(nuevo);
    setGuardando(true);
    setMensaje(null);
    try {
      await guardarPreferenciasAvisos(perfil.uid, nuevo, telefono);
      setMensaje(tx("Preferencias guardadas.", "Preferences saved."));
    } catch (e) {
      setMensaje(e instanceof Error ? e.message : tx("No se pudo guardar.", "Could not save."));
    } finally {
      setGuardando(false);
    }
  };

  const activar = async () => {
    setGuardando(true);
    try {
      const r = await activarPush(perfil.uid);
      setPush(r);
      if (r === "activo") await guardar({ ...pref, push: true });
    } catch (e) {
      setMensaje(e instanceof Error ? e.message : tx("No se pudieron activar las notificaciones.", "Could not enable notifications."));
    } finally {
      setGuardando(false);
    }
  };

  const textoPush: Record<EstadoPush, string> = {
    no_configurado: tx("Las notificaciones push aún no están configuradas en el sistema.", "Push notifications are not configured yet."),
    no_soportado: tx("Este navegador no admite notificaciones push. En iPhone, instale la app en la pantalla de inicio.", "This browser does not support push notifications. On iPhone, install the app to the home screen."),
    bloqueado: tx("Las notificaciones están bloqueadas para este sitio; actívelas en la configuración del navegador.", "Notifications are blocked for this site; enable them in your browser settings."),
    activo: tx("Notificaciones activas en este dispositivo.", "Notifications enabled on this device."),
    inactivo: tx("Notificaciones desactivadas en este dispositivo.", "Notifications disabled on this device."),
  };

  const municipios = (perfil.municipios ?? []).map((m) => nombresMunicipios.get(m) ?? m);
  const fila = "flex items-start justify-between gap-3 py-3";
  const interruptor = (activo: boolean, onChange: (v: boolean) => void, deshabilitado = false) => (
    <button data-ayuda={ay("tablero.avisoCanal")}
      type="button"
      role="switch"
      aria-checked={activo}
      disabled={deshabilitado || guardando}
      onClick={() => onChange(!activo)}
      className={`relative shrink-0 w-12 h-7 rounded-full transition-colors disabled:opacity-50 ${activo ? "bg-[#0E5A6B]" : "bg-slate-300"}`}
    >
      <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-all ${activo ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-3">
      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
        <Bell className="w-4 h-4 text-[#0E5A6B]" /> {tx("Mis avisos", "My alerts")}
      </h2>
      <p className="text-xs text-slate-600">
        {perfil.rol === "admin"
          ? tx("Como administrador recibe los avisos de todos los municipios.", "As an administrator you receive alerts for every municipality.")
          : municipios.length
            ? tx(`Recibe avisos cuando estos municipios suben a naranja o rojo: ${municipios.join(", ")}.`,
                 `You get alerts when these municipalities rise to orange or red: ${municipios.join(", ")}.`)
            : tx("Aún no tiene municipios asignados. Un administrador puede asignarlos en la pestaña Equipo.",
                 "You have no municipalities assigned yet. An administrator can assign them in the Team tab.")}
      </p>
      <div className="divide-y divide-slate-100">
        <div className={fila}>
          <div className="flex gap-2"><Mail className="w-4 h-4 mt-0.5 text-slate-500" />
            <div><div className="text-sm font-semibold text-slate-900">{tx("Correo", "Email")}</div>
              <div className="text-xs text-slate-600">{perfil.email}</div></div></div>
          {interruptor(!!pref.correo, (v) => void guardar({ ...pref, correo: v }))}
        </div>
        <div className={fila}>
          <div className="flex gap-2"><Smartphone className="w-4 h-4 mt-0.5 text-slate-500" />
            <div><div className="text-sm font-semibold text-slate-900">{tx("Notificaciones en este dispositivo", "Notifications on this device")}</div>
              <div className="text-xs text-slate-600">{textoPush[push]}</div></div></div>
          {push === "activo" || push === "inactivo" ? (
            push === "activo" ? interruptor(!!pref.push, (v) => void guardar({ ...pref, push: v })) : (
              <button data-ayuda={ay("tablero.activarPush")} type="button" onClick={() => void activar()} disabled={guardando}
                className="shrink-0 min-h-[40px] px-3 rounded-xl bg-[#0E5A6B] text-white text-xs font-semibold">
                {tx("Activar", "Enable")}
              </button>
            )
          ) : <BellOff className="w-5 h-5 text-slate-400" />}
        </div>
        <div className={fila}>
          <div className="flex gap-2"><MessageCircle className="w-4 h-4 mt-0.5 text-slate-500" />
            <div className="space-y-1"><div className="text-sm font-semibold text-slate-900">WhatsApp</div>
              <div className="text-xs text-slate-600">{tx("Próximamente: se activará cuando el sistema tenga cuenta de WhatsApp Business.", "Coming soon: will be enabled once the system has a WhatsApp Business account.")}</div>
              <input type="tel" inputMode="tel" placeholder="+52 999 000 0000" value={telefono} maxLength={20}
                onChange={(e) => setTelefono(e.target.value)} onBlur={() => void guardar(pref)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm" aria-label={tx("Teléfono para WhatsApp", "WhatsApp phone")} />
            </div></div>
          {interruptor(!!pref.whatsapp, (v) => void guardar({ ...pref, whatsapp: v }))}
        </div>
        <div className={fila}>
          <div className="flex gap-2"><FileText className="w-4 h-4 mt-0.5 text-slate-500" />
            <div><div className="text-sm font-semibold text-slate-900">{tx("Boletín semanal (PDF, viernes 8:00)", "Weekly bulletin (PDF, Fridays 8:00)")}</div>
              <div className="text-xs text-slate-600">{tx("Por correo, con el resumen de la Península.", "By email, with the Peninsula summary.")}</div></div></div>
          {interruptor(!!pref.boletin, (v) => void guardar({ ...pref, boletin: v }))}
        </div>
      </div>
      {(guardando || mensaje) && (
        <p role="status" className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
          {guardando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />}
          {guardando ? tx("Guardando…", "Saving…") : mensaje}
        </p>
      )}
    </div>
  );
};

/** Boletines semanales publicados por el pipeline (PDF). */
export const ListaBoletines: React.FC = () => {
  const { idioma } = useI18n();
  const tx = (es: string, en: string) => (idioma === "en" ? en : es);
  const [base, setBase] = useState<string | null>(null);
  const [lista, setLista] = useState<string[] | null>(null);
  useEffect(() => {
    void baseDatos().then((b) => {
      setBase(b);
      fetch(`${b}/boletines/index.json`)
        .then((r) => (r.ok ? r.json() : { boletines: [] }))
        .then((d: { boletines: string[] }) => setLista(d.boletines))
        .catch(() => setLista([]));
    });
  }, []);
  const fmt = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(idioma === "en" ? "en-US" : "es-MX", { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-3">
      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
        <FileText className="w-4 h-4 text-[#0E5A6B]" /> {tx("Boletines semanales", "Weekly bulletins")}
      </h2>
      <p className="text-xs text-slate-600">
        {tx("Se generan cada viernes a las 8:00 (hora de Mérida) con el riesgo de la semana más reciente.",
            "Generated every Friday at 8:00 (Mérida time) with the latest week's risk.")}
      </p>
      {lista === null ? (
        <Loader2 className="w-5 h-5 animate-spin text-[#0E5A6B]" />
      ) : lista.length === 0 ? (
        <p className="text-sm text-slate-600">{tx("Todavía no hay boletines publicados.", "No bulletins published yet.")}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {lista.map((f) => (
            <li key={f} className="py-2 flex items-center justify-between gap-3">
              <span className="text-sm text-slate-900">{tx("Semana del", "Week of")} {fmt(f)}</span>
              <a href={`${base}/boletines/${f}.pdf`} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-[#0E5A6B] hover:bg-slate-50">
                <FileText className="w-4 h-4" /> PDF
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
