import { Lock, LogOut, ShieldAlert } from "lucide-react";
import React, { useState } from "react";
import type { AuthState } from "../hooks/useAuth";
import { EstadoAcceso } from "./SolicitudAcceso";
import { useI18n } from "../i18n";
import { useAyuda } from "../config/ayudas";
import {
  cerrarSesion,
  loginConCorreo,
  loginConGoogle,
  registrarConCorreo,
} from "../services/firebase";

interface AuthGateProps {
  authState: AuthState;
  children: React.ReactNode;
  /** Nivel mínimo: "consultar" (cualquier rol aprobado), "campo" (brigadista o más), "municipal" o "admin". */
  requiere?: "consultar" | "campo" | "municipal" | "admin";
}

export const AuthGate: React.FC<AuthGateProps> = ({ authState, children, requiere = "consultar" }) => {
  const { t } = useI18n();
  const ay = useAyuda();
  const [modoRegistro, setModoRegistro] = useState(false);
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (authState.loading) {
    return (
      <div className="p-6 max-w-lg mx-auto" role="status" aria-live="polite">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0E5A6B]/10 animate-pulse" />
            <div className="flex-1 space-y-2">
              <div className="h-5 bg-slate-200 rounded w-1/2 animate-pulse" />
              <div className="h-3.5 bg-slate-100 rounded w-2/3 animate-pulse" />
            </div>
          </div>
          <div className="h-12 bg-slate-200 rounded-xl animate-pulse" />
          <p className="text-xs font-medium text-slate-600 text-center">
            {t("auth.iniciandoSesion")}
          </p>
        </div>
      </div>
    );
  }

  if (!authState.user) {
    const handleGoogle = async () => {
      setErrorMsg(null);
      setEnviando(true);
      try {
        await loginConGoogle();
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : t("auth.errorGoogle")
        );
      } finally {
        setEnviando(false);
      }
    };

    const handleEmailSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setErrorMsg(null);
      setEnviando(true);
      try {
        if (modoRegistro) {
          await registrarConCorreo(email, password, nombre);
        } else {
          await loginConCorreo(email, password);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("operation-not-allowed")) {
          setErrorMsg(t("auth.notaEmailProvider"));
        } else {
          setErrorMsg(msg);
        }
      } finally {
        setEnviando(false);
      }
    };

    return (
      <div className="min-h-[calc(100dvh-10rem)] md:min-h-[calc(100dvh-5rem)] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8">
          <div className="w-12 h-12 rounded-xl bg-[#0E5A6B]/10 text-[#0E5A6B] flex items-center justify-center mb-4">
            <Lock className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">{t("auth.titulo")}</h1>
          <p className="mt-1.5 text-sm text-slate-700">{t("auth.subtitulo")}</p>

          <button data-ayuda={ay("acceso.google")}
            type="button"
            disabled={enviando}
            onClick={() => void handleGoogle()}
            className="mt-5 w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0E5A6B] text-white text-sm font-bold hover:bg-[#0b4856] disabled:opacity-60 transition-colors"
          >
            {enviando ? t("auth.iniciandoSesion") : t("auth.googleBtn")}
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-xs font-medium text-slate-600">{t("auth.oCorreo")}</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
            {modoRegistro && (
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  {t("auth.nombre")}
                </label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                {t("auth.correo")}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                {t("auth.contrasena")}
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-300 p-3 text-xs font-medium text-rose-900"
              >
                {errorMsg}
              </div>
            )}

            <button data-ayuda={ay(modoRegistro ? "acceso.crear" : "acceso.entrar")}
              type="submit"
              disabled={enviando}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60 transition-colors"
            >
              {modoRegistro ? t("auth.crearCuenta") : t("auth.iniciarSesion")}
            </button>
          </form>

          <button data-ayuda={ay("acceso.alternar")}
            type="button"
            onClick={() => {
              setModoRegistro((v) => !v);
              setErrorMsg(null);
            }}
            className="mt-3 w-full min-h-[44px] text-center text-xs font-semibold text-[#0E5A6B] hover:underline py-2 rounded-xl"
          >
            {modoRegistro ? t("auth.modoLogin") : t("auth.modoRegistro")}
          </button>

          <p className="mt-2 text-xs text-slate-600 text-center leading-relaxed">
            {t("auth.notaEmailProvider")}
          </p>
        </div>
      </div>
    );
  }

  // Correo sin verificar, sin solicitud, solicitud pendiente o rechazada, cuenta desactivada
  if (!authState.user.emailVerified || !authState.aprobado) {
    return <EstadoAcceso authState={authState} />;
  }

  const permitido =
    requiere === "admin" ? authState.esAdmin
      : requiere === "municipal" ? authState.esMunicipalOAdmin
        : requiere === "campo" ? authState.puedeRegistrarCampo
          : authState.puedeConsultar;
  if (!permitido) {
    return (
      <div className="min-h-[calc(100dvh-10rem)] md:min-h-[calc(100dvh-5rem)] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-sm">
          <div className="mx-auto w-12 h-12 rounded-xl bg-amber-50 text-amber-800 flex items-center justify-center mb-4">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {t("auth.sinPermisosTitulo")}
          </h2>
          <p className="mt-2 text-sm text-slate-700">
            {t("auth.sinPermisosDesc", { email: authState.user.email ?? "" })}
          </p>
          <button data-ayuda={ay("barra.cerrarSesion")}
            type="button"
            onClick={() => void cerrarSesion()}
            className="mt-5 inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <LogOut className="w-4 h-4" />
            {t("auth.cerrarSesion")}
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
