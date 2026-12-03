import {
  Activity,
  BookOpen,
  Camera,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Settings,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import { isMockDataMode } from "../data/DataProvider";
import type { Meta } from "../data/types";
import type { AuthState } from "../hooks/useAuth";
import { useI18n, type Idioma } from "../i18n";
import { cerrarSesion } from "../services/firebase";
import { APP_VERSION } from "../version";
import { IndicadorActualizacion } from "./IndicadorActualizacion";
import { IndicadorCorrida } from "./corridas/IndicadorCorrida";
import { LogoVigiVector } from "./LogoVigiVector";
import { PWAInstallButton } from "./PWAInstallButton";
import { useAyuda } from "../config/ayudas";

export type VistaActiva = "mapa" | "reportar" | "tablero" | "simulador" | "conoceme" | "administracion";

interface LayoutProps {
  vista: VistaActiva;
  onChangeVista: (v: VistaActiva) => void;
  meta: Meta | null;
  metaError?: boolean;
  onRetryMeta?: () => void;
  authState: AuthState;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  vista,
  onChangeVista,
  meta,
  metaError = false,
  onRetryMeta,
  authState,
  children,
}) => {
  const { idioma, setIdioma, t } = useI18n();
  const ay = useAyuda();
  const mockMode = isMockDataMode();

  const navItems: { id: VistaActiva; label: string; icon: React.ReactNode }[] = [
    { id: "mapa", label: t("nav.mapa"), icon: <MapIcon className="w-5 h-5" /> },
    { id: "reportar", label: t("nav.reportar"), icon: <Camera className="w-5 h-5" /> },
    { id: "tablero", label: t("nav.tablero"), icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: "simulador", label: t("nav.simulador"), icon: <Activity className="w-5 h-5" /> },
    { id: "conoceme", label: t("nav.conoceme"), icon: <BookOpen className="w-5 h-5" /> },
    // Solo administradores aprobados ven el acceso a Administración (debajo de Conóceme)
    ...(authState.esAdmin
      ? [{ id: "administracion" as const, label: t("nav.administracion"), icon: <Settings className="w-5 h-5" /> }]
      : []),
  ];

  // Aviso legal configurable desde Administración → Contenido institucional
  const [avisoLegal, setAvisoLegal] = useState<string | null>(null);
  useEffect(() => {
    void import("../services/configuracion")
      .then((m) => m.leerConfigPublica())
      .then((c) => setAvisoLegal(c?.aviso_legal?.trim() || null))
      .catch(() => {});
  }, []);

  const idiomas: { id: Idioma; label: string }[] = [
    { id: "es", label: t("idioma.es") },
    { id: "en", label: t("idioma.en") },
    { id: "yua", label: t("idioma.yua") },
  ];

  return (
    <div
      className={`${
        vista === "mapa" ? "h-[100dvh] overflow-hidden" : "min-h-[100dvh]"
      } flex flex-col bg-slate-50 text-slate-900`}
    >
      {/* Barra superior compacta */}
      <header className="sticky top-0 z-40 h-14 shrink-0 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button data-ayuda={ay("barra.logo")}
            type="button"
            onClick={() => onChangeVista("mapa")}
            aria-label={t("app.nombre")}
            className="min-h-[44px] flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A6B] rounded-lg"
          >
            <LogoVigiVector />
          </button>

          <div className="hidden lg:flex items-center gap-2 min-w-0">
            <IndicadorActualizacion
              meta={meta}
              metaError={metaError}
              onRetry={onRetryMeta}
            />
            <IndicadorCorrida esAdmin={authState.esAdmin} onIrAdmin={() => onChangeVista("administracion")} />
          </div>
          {/* Celular y tableta: indicador compacto dentro de la barra (ahorra una franja completa) */}
          <div className="lg:hidden flex items-center gap-1.5 min-w-0">
            <IndicadorActualizacion
              meta={meta}
              metaError={metaError}
              onRetry={onRetryMeta}
              compacto
            />
            <IndicadorCorrida esAdmin={authState.esAdmin} onIrAdmin={() => onChangeVista("administracion")} compacto />
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {mockMode && (
            <span className="hidden xl:inline-block text-[11px] font-mono font-semibold tracking-wide text-amber-900 bg-amber-50 border border-amber-300 px-2.5 py-1 rounded-lg whitespace-nowrap">
              {t("app.demoBadge")}
            </span>
          )}

          {mockMode && (
            <span className="lg:hidden text-[10px] font-mono font-bold text-amber-900 bg-amber-50 border border-amber-300 px-1.5 py-1 rounded-md whitespace-nowrap">
              DEMO
            </span>
          )}

          {/* Selector de idioma: menú compacto en celular, botones en pantallas medianas y grandes */}
          <label className="sm:hidden">
            <span className="sr-only">{t("idioma.selectorLabel")}</span>
            <select
              value={idioma}
              onChange={(e) => setIdioma(e.target.value as Idioma)}
              className="min-h-[44px] pl-2 pr-6 rounded-xl border border-slate-300 bg-slate-100 text-xs font-bold text-[#0E5A6B]"
            >
              {idiomas.map((lang) => (
                <option key={lang.id} value={lang.id}>
                  {lang.label}
                </option>
              ))}
            </select>
          </label>
          <div
            role="group"
            aria-label={t("idioma.selectorLabel")}
            className="hidden sm:flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-300"
          >
            {idiomas.map((lang) => (
              <button data-ayuda={ay("barra.idioma", { idioma: ({ es: "español", en: "English", yua: "maya yucateco" } as Record<string, string>)[lang.id] ?? lang.label })}
                key={lang.id}
                type="button"
                onClick={() => setIdioma(lang.id)}
                aria-pressed={idioma === lang.id}
                className={`min-h-[40px] sm:min-h-[36px] px-2.5 py-1 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                  idioma === lang.id
                    ? "bg-white text-[#0E5A6B] shadow-2xs"
                    : "text-slate-700 hover:text-slate-900"
                }`}
              >
                {lang.label}
              </button>
            ))}
          </div>

          <PWAInstallButton />

          {authState.user && (
            <>
              <button data-ayuda={ay("barra.cerrarSesion")}
                type="button"
                onClick={() => void cerrarSesion()}
                aria-label={t("auth.cerrarSesion")}
                className="md:hidden inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl border border-slate-300 text-slate-800 hover:bg-slate-50"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
              </button>
              <button data-ayuda={ay("barra.cerrarSesion")}
                type="button"
                onClick={() => void cerrarSesion()}
                aria-label={t("auth.cerrarSesion")}
                className="hidden md:inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="max-w-[110px] truncate">{authState.perfil?.nombre ?? authState.user.email}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Aviso breve de traducción al maya pendiente de revisión */}
      {idioma === "yua" && (
        <div className="shrink-0 bg-[#0E5A6B]/10 border-b border-[#0E5A6B]/20 px-4 py-1 text-center text-[11px] font-semibold text-[#0E5A6B]">
          {t("idioma.notaMaya")}
        </div>
      )}

      {/* Cuerpo principal con barra lateral en escritorio */}
      <div className="flex-1 flex min-h-0 relative">
        <aside className="hidden md:flex flex-col justify-between w-56 shrink-0 bg-white border-r border-slate-200 p-3 z-20 md:sticky md:top-14 md:self-start md:h-[calc(100dvh-3.5rem)]">
          <nav className="space-y-1" aria-label={t("nav.principalLabel")}>
            {navItems.map((item) => {
              const activo = vista === item.id;
              return (
                <button data-ayuda={ay(`nav.${item.id}`)}
                  key={item.id}
                  type="button"
                  onClick={() => onChangeVista(item.id)}
                  aria-current={activo ? "page" : undefined}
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

          <footer className="pt-4 border-t border-slate-200 text-xs text-slate-600 space-y-1.5 px-1">
            <p className="leading-snug">{avisoLegal ?? t("app.avisoLegal")}</p>
            <p className="font-mono text-slate-600 font-semibold">
              {t("app.nombre")} {t("app.version", { version: APP_VERSION })}
            </p>
          </footer>
        </aside>

        <main
          className={`flex-1 min-w-0 min-h-0 relative pb-16 md:pb-0 ${
            vista === "mapa" ? "flex flex-col" : ""
          }`}
        >
          {children}
        </main>
      </div>

      {/* Navegación inferior en móvil */}
      <nav
        aria-label={t("nav.movilLabel")}
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/95 backdrop-blur-md border-t border-slate-200 grid ${navItems.length > 5 ? "grid-cols-6" : "grid-cols-5"} items-center`}
      >
        {navItems.map((item) => {
          const activo = vista === item.id;
          return (
            <button data-ayuda={ay(`nav.${item.id}`)}
              key={item.id}
              type="button"
              onClick={() => onChangeVista(item.id)}
              aria-current={activo ? "page" : undefined}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
                activo ? "text-[#0E5A6B]" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {activo && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#0E5A6B]"
                />
              )}
              {item.icon}
              <span className="truncate max-w-[70px] text-[10.5px]">{item.id === "administracion" ? t("nav.administracionCorto") : item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
