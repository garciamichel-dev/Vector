import { CheckCircle2, Clock, Loader2, LogOut, MailCheck, ShieldAlert, Send } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { dataProvider } from "../data/DataProvider";
import type { RolUsuario, UsuarioPerfil } from "../data/types";
import type { AuthState } from "../hooks/useAuth";
import { useI18n } from "../i18n";
import { cerrarSesion, recargarUsuario, reenviarVerificacion } from "../services/firebase";
import { enviarSolicitudAcceso } from "../services/usuarios";
import { getHoyMeridaIso } from "../utils/fechas";
import { useAyuda } from "../config/ayudas";

type RolSolicitable = Exclude<RolUsuario, "ciudadano">;

export const NOMBRES_ROL: Record<RolUsuario, { es: string; en: string; desc: { es: string; en: string } }> = {
  admin: { es: "Administrador", en: "Administrator", desc: { es: "Toda la plataforma y la gestión de usuarios.", en: "The whole platform and user management." } },
  municipio: { es: "Municipal", en: "Municipal", desc: { es: "Tablero, bandeja de reportes y brigadas de sus municipios.", en: "Dashboard, report inbox and field crews of their municipalities." } },
  brigadista: { es: "Brigadista", en: "Field crew", desc: { es: "Registra acciones de campo, ovitrampas y encuestas larvarias.", en: "Records field actions, ovitraps and larval surveys." } },
  consulta: { es: "Consulta / investigación", en: "Read-only / research", desc: { es: "Solo lectura del Tablero y del Histórico, sin datos personales.", en: "Read-only dashboard and history, no personal data." } },
  ciudadano: { es: "Sin acceso", en: "No access", desc: { es: "Puede reportar criaderos sin registrarse.", en: "Can report breeding sites without an account." } },
};

const tarjeta = "w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-6 shadow-sm";
const contenedor = "min-h-[calc(100dvh-10rem)] md:min-h-[calc(100dvh-5rem)] flex items-center justify-center p-4";

const BotonSalir: React.FC<{ texto: string }> = ({ texto }) => (
  <button type="button" onClick={() => void cerrarSesion()} data-ayuda={texto}
    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800 hover:bg-slate-50">
    <LogOut className="w-4 h-4" /> {texto}
  </button>
);

/** Pantallas previas al acceso: verificar correo, solicitar acceso, solicitud en revisión o cuenta suspendida. */
export const EstadoAcceso: React.FC<{ authState: AuthState }> = ({ authState }) => {
  const { idioma } = useI18n();
  const ay = useAyuda();
  const tx = (es: string, en: string) => (idioma === "en" ? en : es);
  const [editando, setEditando] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const user = authState.user!;
  const perfil = authState.perfil;

  if (!user.emailVerified) {
    return (
      <div className={contenedor}>
        <div className={`${tarjeta} text-center space-y-3`}>
          <MailCheck className="w-10 h-10 mx-auto text-[#0E5A6B]" />
          <h2 className="text-lg font-bold text-slate-900">{tx("Verifica tu correo", "Verify your email")}</h2>
          <p className="text-sm text-slate-700">
            {tx(`Enviamos un enlace de verificación a ${user.email}. Ábrelo y luego vuelve aquí.`,
                `We sent a verification link to ${user.email}. Open it and then come back here.`)}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button data-ayuda={ay("acceso.yaVerifique")} type="button" className="min-h-[44px] px-4 rounded-xl bg-[#0E5A6B] text-white text-sm font-semibold"
              onClick={async () => { if (await recargarUsuario()) { await authState.recargar(); window.location.reload(); } else setMsg(tx("Aún no aparece verificado.", "Not verified yet.")); }}>
              {tx("Ya lo verifiqué", "I verified it")}
            </button>
            <button data-ayuda={ay("acceso.reenviar")} type="button" className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold"
              onClick={async () => { await reenviarVerificacion(); setMsg(tx("Correo reenviado.", "Email resent.")); }}>
              {tx("Reenviar correo", "Resend email")}
            </button>
            <BotonSalir texto={tx("Cerrar sesión", "Sign out")} />
          </div>
          {msg && <p role="status" className="text-xs text-slate-600">{msg}</p>}
        </div>
      </div>
    );
  }

  if (!perfil) {
    return (
      <div className={contenedor}>
        <div className={`${tarjeta} text-center space-y-3`}>
          <ShieldAlert className="w-10 h-10 mx-auto text-amber-700" />
          <p className="text-sm text-slate-700">{tx("No se pudo cargar tu perfil. Revisa tu conexión.", "Your profile could not be loaded. Check your connection.")}</p>
          <div className="flex justify-center gap-2">
            <button data-ayuda={ay("acceso.reintentar")} type="button" onClick={() => void authState.recargar()} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold">{tx("Reintentar", "Retry")}</button>
            <BotonSalir texto={tx("Cerrar sesión", "Sign out")} />
          </div>
        </div>
      </div>
    );
  }

  const estado = perfil.estado ?? "sin_solicitud";
  if (estado === "suspendido" || estado === "eliminado") {
    return (
      <div className={contenedor}>
        <div className={`${tarjeta} text-center space-y-3`}>
          <ShieldAlert className="w-10 h-10 mx-auto text-amber-700" />
          <h2 className="text-lg font-bold text-slate-900">{tx("Acceso desactivado", "Access disabled")}</h2>
          <p className="text-sm text-slate-700">{tx("Un administrador desactivó el acceso de esta cuenta. Si crees que es un error, contacta al equipo de VigiVector.",
            "An administrator disabled this account's access. If you think this is a mistake, contact the VigiVector team.")}</p>
          <BotonSalir texto={tx("Cerrar sesión", "Sign out")} />
        </div>
      </div>
    );
  }

  if (estado === "pendiente" && !editando) {
    return (
      <div className={contenedor}>
        <div className={`${tarjeta} text-center space-y-3`}>
          <Clock className="w-10 h-10 mx-auto text-[#0E5A6B]" />
          <h2 className="text-lg font-bold text-slate-900">{tx("Solicitud en revisión", "Request under review")}</h2>
          <p className="text-sm text-slate-700">
            {tx(`Pediste acceso como ${NOMBRES_ROL[perfil?.solicitud?.rol ?? "consulta"].es}. Un administrador la revisará y recibirás un correo con la respuesta.`,
                `You requested ${NOMBRES_ROL[perfil?.solicitud?.rol ?? "consulta"].en} access. An administrator will review it and you will receive an email with the decision.`)}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button data-ayuda={ay("acceso.corregir")} type="button" onClick={() => setEditando(true)} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold">
              {tx("Corregir mi solicitud", "Edit my request")}
            </button>
            <button data-ayuda={ay("acceso.actualizar")} type="button" onClick={() => void authState.recargar()} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold">
              {tx("Actualizar", "Refresh")}
            </button>
            <BotonSalir texto={tx("Cerrar sesión", "Sign out")} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <FormularioSolicitud
      perfil={perfil}
      rechazada={estado === "rechazado"}
      onEnviada={async () => { setEditando(false); await authState.recargar(); }}
    />
  );
};

const FormularioSolicitud: React.FC<{ perfil: UsuarioPerfil | null; rechazada: boolean; onEnviada: () => Promise<void> }> = ({
  perfil,
  rechazada,
  onEnviada,
}) => {
  const { idioma } = useI18n();
  const ay = useAyuda();
  const l = idioma === "en" ? "en" : "es";
  const tx = (es: string, en: string) => (l === "es" ? es : en);
  const [nombre, setNombre] = useState(perfil?.nombre ?? "");
  const [institucion, setInstitucion] = useState(perfil?.institucion ?? "");
  const [cargo, setCargo] = useState(perfil?.cargo ?? "");
  const [telefono, setTelefono] = useState(perfil?.telefono ?? "");
  const [rol, setRol] = useState<RolSolicitable>(perfil?.solicitud?.rol ?? "municipio");
  const [municipios, setMunicipios] = useState<string[]>(perfil?.solicitud?.municipios ?? []);
  const [opciones, setOpciones] = useState<{ id: string; nombre: string }[]>([]);
  const [filtro, setFiltro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dataProvider.getMunicipios(getHoyMeridaIso())
      .then((m) => setOpciones(m.features.map((f) => ({ id: f.properties.id, nombre: f.properties.nombre }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))))
      .catch(() => setOpciones([]));
  }, []);
  const visibles = useMemo(() => opciones.filter((o) => o.nombre.toLowerCase().includes(filtro.toLowerCase())), [opciones, filtro]);
  const necesitaMunicipio = rol === "municipio" || rol === "brigadista";

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (necesitaMunicipio && municipios.length === 0) {
      setError(tx("Elige al menos un municipio.", "Choose at least one municipality."));
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await enviarSolicitudAcceso(perfil!.uid, { nombre, institucion, cargo, telefono, rol, municipios: necesitaMunicipio ? municipios : [] });
      await onEnviada();
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("No se pudo enviar.", "Could not send."));
    } finally {
      setEnviando(false);
    }
  };

  const campo = "w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]";
  return (
    <div className={contenedor}>
      <form onSubmit={enviar} className={`${tarjeta} space-y-3`}>
        <h2 className="text-lg font-bold text-slate-900">{tx("Solicitud de acceso", "Access request")}</h2>
        <p className="text-sm text-slate-700">
          {rechazada
            ? tx("Tu solicitud anterior no fue aprobada. Puedes corregirla y enviarla de nuevo.", "Your previous request was not approved. You can correct it and send it again.")
            : tx("Completa tus datos. Un administrador revisará tu solicitud antes de darte acceso.", "Fill in your details. An administrator will review your request before granting access.")}
        </p>
        <label className="block text-xs font-semibold text-slate-700">{tx("Nombre completo", "Full name")}
          <input required maxLength={120} className={campo} value={nombre} onChange={(e) => setNombre(e.target.value)} /></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs font-semibold text-slate-700">{tx("Institución", "Institution")}
            <input required maxLength={200} className={campo} value={institucion} onChange={(e) => setInstitucion(e.target.value)}
              placeholder={tx("Ej. Servicios de Salud de Yucatán", "e.g. Yucatán Health Services")} /></label>
          <label className="block text-xs font-semibold text-slate-700">{tx("Cargo", "Position")}
            <input required maxLength={120} className={campo} value={cargo} onChange={(e) => setCargo(e.target.value)} /></label>
        </div>
        <label className="block text-xs font-semibold text-slate-700">{tx("Teléfono", "Phone")}
          <input required type="tel" inputMode="tel" maxLength={20} className={campo} value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="+52 999 000 0000" /></label>
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-semibold text-slate-700">{tx("Acceso que solicitas", "Access requested")}</legend>
          {(["municipio", "brigadista", "consulta", "admin"] as RolSolicitable[]).map((r) => (
            <label key={r} className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer ${rol === r ? "border-[#0E5A6B] bg-[#0E5A6B]/5" : "border-slate-200"}`}>
              <input type="radio" name="rol" className="mt-1" checked={rol === r} onChange={() => setRol(r)} />
              <span><span className="block text-sm font-semibold text-slate-900">{NOMBRES_ROL[r][l]}</span>
                <span className="block text-xs text-slate-600">{NOMBRES_ROL[r].desc[l]}</span></span>
            </label>
          ))}
        </fieldset>
        {necesitaMunicipio && (
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700">{tx("Municipios", "Municipalities")} ({municipios.length})</div>
            <input className={campo} placeholder={tx("Buscar municipio…", "Search municipality…")} value={filtro} onChange={(e) => setFiltro(e.target.value)} />
            <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 p-2 grid grid-cols-1 sm:grid-cols-2 gap-1">
              {visibles.map((o) => (
                <label key={o.id} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={municipios.includes(o.id)}
                    onChange={(e) => setMunicipios(e.target.checked ? [...municipios, o.id] : municipios.filter((x) => x !== o.id))} />
                  {o.nombre}
                </label>
              ))}
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-xs font-semibold text-rose-800">{error}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <button data-ayuda={ay("acceso.enviarSolicitud")} type="submit" disabled={enviando} className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0E5A6B] text-white text-sm font-semibold disabled:opacity-60">
            {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} {tx("Enviar solicitud", "Send request")}
          </button>
          <BotonSalir texto={tx("Cerrar sesión", "Sign out")} />
        </div>
        <p className="text-[11px] text-slate-500 flex items-start gap-1"><CheckCircle2 className="w-3.5 h-3.5 mt-0.5" />
          {tx("Tus datos solo los ven los administradores de VigiVector.", "Your details are only visible to VigiVector administrators.")}</p>
      </form>
    </div>
  );
};
