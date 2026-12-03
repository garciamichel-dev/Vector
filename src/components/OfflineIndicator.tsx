import { CloudOff, RefreshCw } from "lucide-react";
import React from "react";
import { useI18n } from "../i18n";
import { useAyuda } from "../config/ayudas";

interface OfflineIndicatorProps {
  isOnline: boolean;
  pendientesCount: number;
  mensajeSync: string | null;
  sincronizando?: boolean;
  onSincronizar?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  isOnline,
  pendientesCount,
  mensajeSync,
  sincronizando = false,
  onSincronizar,
}) => {
  const { t } = useI18n();
  const ay = useAyuda();

  if (isOnline && pendientesCount === 0 && !mensajeSync) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 left-3 right-3 sm:right-auto z-40 flex flex-col gap-2 sm:max-w-xs pointer-events-none"
    >
      {!isOnline && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-amber-700 px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg">
          <CloudOff className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t("pwa.offlineBanner")}</span>
        </div>
      )}
      {pendientesCount > 0 && (
        <div className="pointer-events-auto flex items-center justify-between gap-2.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
          <div className="flex items-center gap-2 min-w-0">
            <RefreshCw
              className={`w-4 h-4 shrink-0 ${sincronizando ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span className="leading-snug">
              {t("pwa.colaPendiente", { count: pendientesCount })}
            </span>
          </div>
          {isOnline && onSincronizar && (
            <button data-ayuda={ay("general.sincronizar")}
              type="button"
              disabled={sincronizando}
              onClick={onSincronizar}
              className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0E5A6B] hover:bg-[#137287] text-white text-xs font-bold shrink-0 disabled:opacity-50"
            >
              {t("pwa.sincronizarAhora")}
            </button>
          )}
        </div>
      )}
      {mensajeSync && (
        <div className="pointer-events-auto rounded-xl bg-[#1D6B3C] px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg">
          {mensajeSync}
        </div>
      )}
    </div>
  );
};
