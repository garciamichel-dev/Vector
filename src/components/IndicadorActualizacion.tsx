import { Clock, Database, X } from "lucide-react";
import React, { useEffect, useState } from "react";
import type { Meta } from "../data/types";
import { useI18n } from "../i18n";
import { formatearFechaMerida, formatearTiempoRelativo } from "../utils/fechas";

interface IndicadorActualizacionProps {
  meta: Meta | null;
}

/** Indicador superior obligatorio de última actualización en hora de Mérida y panel de Fuentes de datos. */
export const IndicadorActualizacion: React.FC<IndicadorActualizacionProps> = ({ meta }) => {
  const { idioma, t } = useI18n();
  const [abierto, setAbierto] = useState(false);
  const [, setTick] = useState(0);

  // Refrescar el tiempo relativo ("hace 3 h") cada minuto
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Cerrar panel con Escape
  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abierto]);

  if (!meta) {
    return (
      <div className="h-9 w-48 rounded-xl bg-slate-100 animate-pulse" aria-hidden="true" />
    );
  }

  const hayRetraso = meta.fuentes.some((f) => f.estado !== "al_dia");
  const fechaFormateada = formatearFechaMerida(meta.generado_en, idioma);
  const relativo = formatearTiempoRelativo(meta.generado_en, idioma);

  const labelFrecuencia = (f: Meta["fuentes"][number]["frecuencia"]) => {
    switch (f) {
      case "tiempo_real":
        return t("actualizacion.frecuenciaTiempoReal");
      case "diaria":
        return t("actualizacion.frecuenciaDiaria");
      case "semanal":
        return t("actualizacion.frecuenciaSemanal");
      default:
        return t("actualizacion.frecuenciaEstatica");
    }
  };

  const labelEstado = (e: Meta["fuentes"][number]["estado"]) => {
    if (e === "al_dia") return t("actualizacion.estadoAlDia");
    if (e === "retrasada") return t("actualizacion.estadoRetrasada");
    return t("actualizacion.estadoSinDatos");
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        className="flex items-center gap-2 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors text-left shadow-2xs max-w-full"
        aria-expanded={abierto}
      >
        <span
          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
            hayRetraso ? "bg-amber-500" : "bg-[#2E9E5B]"
          }`}
          aria-hidden="true"
        />
        <span className="text-xs text-slate-700 font-medium truncate">
          {t("actualizacion.actualizado", { fecha: fechaFormateada })}
        </span>
        <span className="text-xs font-mono text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
          · {relativo}
        </span>
      </button>

      {abierto && (
        <>
          <div
            className="fixed inset-0 z-40 bg-slate-900/20"
            onClick={() => setAbierto(false)}
          />
          <div
            role="dialog"
            aria-label={t("actualizacion.fuentesTitulo")}
            className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-16 sm:top-12 z-50 sm:w-[460px] max-h-[78vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-xl p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#0E5A6B] shrink-0" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-900">
                  {t("actualizacion.fuentesTitulo")}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAbierto(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center -mr-1.5 -mt-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                aria-label={t("app.cerrar")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              {t("actualizacion.fuentesResumen")}
            </p>
            <p className="mt-1 text-[11px] font-medium text-[#0E5A6B]">
              {t("actualizacion.zonaHorariaNota")}
            </p>

            <div className="mt-3.5 divide-y divide-slate-100">
              {meta.fuentes.map((fuente) => (
                <div
                  key={fuente.id}
                  className="py-2.5 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {fuente.nombre}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-slate-500 font-mono tabular-nums">
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{formatearFechaMerida(fuente.ultima_actualizacion, idioma)}</span>
                      <span>·</span>
                      <span>{formatearTiempoRelativo(fuente.ultima_actualizacion, idioma)}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        fuente.estado === "al_dia"
                          ? "text-[#165730]"
                          : fuente.estado === "retrasada"
                            ? "text-amber-700"
                            : "text-slate-500"
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          fuente.estado === "al_dia"
                            ? "bg-[#2E9E5B]"
                            : fuente.estado === "retrasada"
                              ? "bg-amber-500"
                              : "bg-slate-400"
                        }`}
                        aria-hidden="true"
                      />
                      <span>{labelEstado(fuente.estado)}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {labelFrecuencia(fuente.frecuencia)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
