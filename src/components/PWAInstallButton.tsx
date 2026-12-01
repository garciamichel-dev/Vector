import { Download, Share, X } from "lucide-react";
import React, { useState } from "react";
import { usePWAInstall } from "../hooks/usePWAInstall";
import { useI18n } from "../i18n";

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t } = useI18n();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#0E5A6B] text-white text-xs font-semibold hover:bg-[#0b4856] transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">{t("pwa.instalar")}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-[#0E5A6B]" aria-hidden="true" />
          <span className="hidden sm:inline">{t("pwa.instalarIOS")}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-200">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-bold text-slate-900">{t("pwa.iosTitulo")}</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-2 -mr-2 -mt-2 text-slate-500 hover:text-slate-900 rounded-lg"
                  aria-label={t("app.cerrar")}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-slate-700">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#0E5A6B]">1.</span>
                  <span className="flex items-center gap-1.5 flex-wrap">
                    {t("pwa.iosPaso1")} <Share className="w-4 h-4 text-[#0E5A6B] inline" />
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#0E5A6B]">2.</span>
                  <span>{t("pwa.iosPaso2")}</span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#0E5A6B] text-white text-sm font-semibold hover:bg-[#0b4856] transition-colors"
              >
                {t("app.cerrar")}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
