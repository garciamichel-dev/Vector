import { Lock, LogOut, ShieldAlert } from "lucide-react";
import React, { useState } from "react";
import type { AuthState } from "../hooks/useAuth";
import { useI18n } from "../i18n";
import {
  cerrarSesion,
  loginConCorreo,
  loginConGoogle,
  registrarConCorreo,
} from "../services/firebase";

interface AuthGateProps {
  authState: AuthState;
  children: React.ReactNode;
}

export const AuthGate: React.FC<AuthGateProps> = ({ authState, children }) => {
  const { t } = useI18n();
  const [modoRegistro, setModoRegistro] = useState(false);
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (authState.loading) {
    return (
      <div className="p-6 max-w-lg mx-auto">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4 animate-pulse">
          <div className="h-6 bg-slate-200 rounded w-1/2" />
          <div className="h-4 bg-slate-100 rounded w-3/4" />
          <div className="h-12 bg-slate-200 rounded-xl" />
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
          err instanceof Error ? err.message : "No se pudo iniciar sesión con Google."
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
      <div className="min-h-[calc(100vh-8rem)] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8">
          <div className="w-12 h-12 rounded-xl bg-[#0E5A6B]/10 text-[#0E5A6B] flex items-center justify-center mb-4">
            <Lock className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">{t("auth.titulo")}</h1>
          <p className="mt-1.5 text-sm text-slate-600">{t("auth.subtitulo")}</p>

          <button
            type="button"
            disabled={enviando}
            onClick={() => void handleGoogle()}
            className="mt-5 w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0E5A6B] text-white text-sm font-bold hover:bg-[#0b4856] disabled:opacity-60 transition-colors"
          >
            {t("auth.googleBtn")}
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-xs text-slate-500">{t("auth.oCorreo")}</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
            {modoRegistro && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t("auth.nombre")}
                </label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t("auth.correo")}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t("auth.contrasena")}
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={enviando}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60 transition-colors"
            >
              {modoRegistro ? t("auth.crearCuenta") : t("auth.iniciarSesion")}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setModoRegistro((v) => !v);
              setErrorMsg(null);
            }}
            className="mt-4 w-full text-center text-xs font-semibold text-[#0E5A6B] hover:underline py-2"
          >
            {modoRegistro ? t("auth.modoLogin") : t("auth.modoRegistro")}
          </button>

          <p className="mt-3 text-[11px] text-slate-500 text-center">
            {t("auth.notaEmailProvider")}
          </p>
        </div>
      </div>
    );
  }

  if (!authState.esMunicipalOAdmin) {
    return (
      <div className="min-h-[calc(100vh-8rem)] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-sm">
          <div className="mx-auto w-12 h-12 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center mb-4">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {t("auth.sinPermisosTitulo")}
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            {t("auth.sinPermisosDesc", { email: authState.user.email ?? "" })}
          </p>
          <button
            type="button"
            onClick={() => void cerrarSesion()}
            className="mt-5 inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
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
