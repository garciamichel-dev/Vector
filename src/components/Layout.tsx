import {
  Activity,
  Camera,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
} from "lucide-react";
import React from "react";
import { isMockDataMode } from "../data/DataProvider";
import type { Meta } from "../data/types";
import type { AuthState } from "../hooks/useAuth";
import { useI18n, type Idioma } from "../i18n";
import { cerrarSesion } from "../services/firebase";
import { APP_VERSION } from "../version";
import { IndicadorActualizacion } from "./IndicadorActualizacion";
import { LogoVigiVector } from "./LogoVigiVector";
import { PWAInstallButton } from "./PWAInstallButton";

export type VistaActiva = "mapa" | "reportar" | "tablero" | "simulador";

interface LayoutProps {
  vista: VistaActiva;
  onChangeVista: (v: VistaActiva) => void;
  meta: Meta | null;
  authState: AuthState;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  vista,
  onChangeVista,
  meta,
  authState,
  children,
}) => {
  const { idioma, setIdioma, t } = useI18n();
  const mockMode = isMockDataMode();

  const navItems: { id: VistaActiva; label: string; icon: React.ReactNode }[] = [
    { id: "mapa", label: t("nav.mapa"), icon: <MapIcon className="w-5 h-5" /> },
    { id: "reportar", label: t("nav.reportar"), icon: <Camera className="w-5 h-5" /> },
    { id: "tablero", label: t("nav.tablero"), icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: "simulador", label: t("nav.simulador"), icon: <Activity className="w-5 h-5" /> },
  ];

  const idiomas: { id: Idioma; label: string }[] = [
    { id: "es", label: t("idioma.es") },
    { id: "en", label: t("idioma.en") },
    { id: "yua", label: t("idioma.yua") },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Barra superior compacta */}
      <header className="sticky top-0 z-40 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onChangeVista("mapa")}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A6B] rounded-lg"
          >
            <LogoVigiVector />
          </button>

          <div className="hidden lg:block min-w-0">
            <IndicadorActualizacion meta={meta} />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {mockMode && (
            <span className="hidden xl:inline-block text-[11px] font-mono font-semibold tracking-wide text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg whitespace-nowrap">
              {t("app.demoBadge")}
            </span>
          )}

          {/* Selector de idioma ES / EN / MAYA */}
          <div
            role="group"
            aria-label="Idioma"
            className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200"
          >
            {idiomas.map((lang) => (
              <button
                key={lang.id}
                type="button"
                onClick={() => setIdioma(lang.id)}
                className={`min-h-[34px] px-2.5 py-1 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                  idioma === lang.id
                    ? "bg-white text-[#0E5A6B] shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {lang.label}
              </button>
            ))}
          </div>

          <PWAInstallButton />

          {authState.user && (
            <button
              type="button"
              onClick={() => void cerrarSesion()}
              title={t("auth.cerrarSesion")}
              className="hidden md:inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="max-w-[110px] truncate">{authState.perfil?.nombre ?? authState.user.email}</span>
            </button>
          )}
        </div>
      </header>

      {/* Franja móvil compacta de actualización + etiqueta demo */}
      <div className="lg:hidden bg-white border-b border-slate-200 px-3 py-1.5 flex items-center justify-between gap-2 z-30">
        <div className="min-w-0 flex-1">
          <IndicadorActualizacion meta={meta} />
        </div>
        {mockMode && (
          <span className="text-[10px] font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
            {t("app.demoBadge")}
          </span>
        )}
      </div>

      {/* Aviso breve de traducción al maya pendiente de revisión */}
      {idioma === "yua" && (
        <div className="bg-[#0E5A6B]/10 border-b border-[#0E5A6B]/20 px-4 py-1 text-center text-[11px] font-medium text-[#0E5A6B]">
          {t("idioma.notaMaya")}
        </div>
      )}

      {/* Cuerpo principal con barra lateral en escritorio */}
      <div className="flex-1 flex min-h-0 relative">
        <aside className="hidden md:flex flex-col justify-between w-56 shrink-0 bg-white border-r border-slate-200 p-3 z-20">
          <nav className="space-y-1" aria-label="Navegación principal">
            {navItems.map((item) => {
              const activo = vista === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeVista(item.id)}
                  className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
                    activo
                      ? "bg-[#0E5A6B] text-white shadow-xs"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <footer className="pt-4 border-t border-slate-100 text-[11px] text-slate-500 space-y-1.5 px-1">
            <p className="leading-snug">{t("app.avisoLegal")}</p>
            <p className="font-mono text-slate-400">
              VigiVector {t("app.version", { version: APP_VERSION })}
            </p>
          </footer>
        </aside>

        <main className="flex-1 min-w-0 relative pb-16 md:pb-0">
          {children}
        </main>
      </div>

      {/* Navegación inferior en móvil (Mapa · Reportar · Tablero) */}
      <nav
        aria-label="Navegación móvil"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 items-center"
      >
        {navItems.map((item) => {
          const activo = vista === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeVista(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                activo ? "text-[#0E5A6B]" : "text-slate-500"
              }`}
            >
              {item.icon}
              <span className="truncate max-w-[78px]">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
