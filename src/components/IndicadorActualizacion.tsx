import { AlertCircle, Clock, Database, RefreshCw, X } from "lucide-react";
import React, { useEffect, useState } from "react";
import type { Meta } from "../data/types";
import { useI18n } from "../i18n";
import { formatearFechaMerida, formatearTiempoRelativo } from "../utils/fechas";
import { APP_VERSION } from "../version";
import { useAyuda } from "../config/ayudas";

interface IndicadorActualizacionProps {
  meta: Meta | null;
  metaError?: boolean;
  onRetry?: () => void;
  /** Versión para la barra superior del celular: dot + fecha/hora corta + "hace …" en dos líneas. */
  compacto?: boolean;
}

/** Indicador superior obligatorio de última actualización en hora de Mérida y panel de Fuentes de datos. */
export const IndicadorActualizacion: React.FC<IndicadorActualizacionProps> = ({
  meta,
  metaError = false,
  onRetry,
  compacto = false,
}) => {
  const { idioma, t } = useI18n();
  const ay = useAyuda();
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
    if (metaError) {
      return (
        <div className="inline-flex items-center gap-2 min-h-[40px] px-3 py-1 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{t("app.sinConexionMeta")}</span>
          {onRetry && (
            <button data-ayuda={ay("barra.reintentarDatos")}
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-900 text-white hover:bg-amber-800 text-[11px] font-bold shrink-0"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              {t("app.reintentar")}
            </button>
          )}
        </div>
      );
    }
    return (
      <div
        className="min-h-[40px] w-full max-w-[260px] rounded-xl bg-slate-100 border border-slate-200 px-3 flex items-center gap-2 animate-pulse"
        aria-label={t("app.cargando")}
      >
        <span className="w-2.5 h-2.5 rounded-full bg-slate-300 shrink-0" />
        <span className="h-3 w-36 rounded bg-slate-200" />
      </div>
    );
  }

  // Ámbar: alguna fuente atrasada. Rojo: el proceso automático no actualiza desde hace más de 30 h.
  const hayRetraso = meta.fuentes.some((f) => f.estado === "retrasada");
  const horasSinActualizar = (Date.now() - new Date(meta.generado_en).getTime()) / 3_600_000;
  const datosViejos = horasSinActualizar > 30;
  const colorPunto = datosViejos ? "bg-[#D7263D]" : hayRetraso ? "bg-amber-600" : "bg-[#2E9E5B]";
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

  const fechaCorta = new Intl.DateTimeFormat(idioma === "en" ? "en-US" : "es-MX", {
    timeZone: "America/Merida",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(new Date(meta.generado_en))
    .replace(".", "");

  return (
    <div className="relative">
      {compacto ? (
        <button data-ayuda={ay("barra.actualizacion")}
          type="button"
          onClick={() => setAbierto((v) => !v)}
          className="flex items-center gap-1.5 min-h-[44px] px-2 py-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-left"
          aria-expanded={abierto}
          aria-label={`${t("actualizacion.actualizado", { fecha: fechaFormateada })} · ${relativo}. ${t("actualizacion.verFuentes")}`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${colorPunto}`}
            aria-hidden="true"
          />
          <span className="flex flex-col leading-tight">
            <span className="text-[11px] font-bold text-slate-900 whitespace-nowrap tabular-nums">{fechaCorta}</span>
            <span className="text-[10px] font-mono font-semibold text-[#0E5A6B] whitespace-nowrap">{relativo}</span>
          </span>
        </button>
      ) : (
      <button data-ayuda={ay("barra.actualizacion")}
        type="button"
        onClick={() => setAbierto((v) => !v)}
        className="flex items-center justify-between gap-2 min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 transition-colors text-left shadow-2xs w-full sm:w-auto max-w-full"
        aria-expanded={abierto}
        aria-label={`${t("actualizacion.actualizado", { fecha: fechaFormateada })} · ${relativo}. ${t("actualizacion.verFuentes")}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${colorPunto}`}
            aria-hidden="true"
          />
          <span className="hidden sm:inline text-xs text-slate-800 font-semibold truncate">
            {t("actualizacion.actualizado", { fecha: fechaFormateada })}
          </span>
          <span className="sm:hidden text-xs text-slate-800 font-semibold truncate">
            {t("actualizacion.actualizadoCorto", { fecha: fechaFormateada })}
          </span>
        </div>
        <span className="text-xs font-mono font-bold text-[#0E5A6B] bg-[#0E5A6B]/10 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 tabular-nums">
          {relativo}
        </span>
      </button>
      )}

      {abierto && (
        <>
          <div
            className="fixed inset-0 z-40 bg-slate-900/25"
            onClick={() => setAbierto(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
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
              <button data-ayuda={ay("general.cerrar")}
                type="button"
                onClick={() => setAbierto(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center -mr-2 -mt-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl"
                aria-label={t("app.cerrar")}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {datosViejos && (
              <p role="alert" className="mt-2 text-xs font-semibold text-rose-900 bg-rose-50 border border-rose-200 rounded-lg p-2">
                {idioma === "en"
                  ? `The automatic update has not run for ${Math.floor(horasSinActualizar)} hours. The risk shown may be out of date.`
                  : `El proceso automático no se ha actualizado en ${Math.floor(horasSinActualizar)} horas. El riesgo mostrado puede estar desactualizado.`}
              </p>
            )}
            <p className="mt-2 text-xs text-slate-700 leading-relaxed">
              {t("actualizacion.fuentesResumen")}
            </p>
            <p className="mt-1 text-xs font-semibold text-[#0E5A6B]">
              {t("actualizacion.zonaHorariaNota")}
            </p>

            <div className="mt-3.5 divide-y divide-slate-200">
              {meta.fuentes.map((fuente) => (
                <div
                  key={fuente.id}
                  className="py-3 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {fuente.nombre}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-slate-600 font-mono tabular-nums">
                      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {!fuente.ultima_actualizacion ? (
                        <span>{t("actualizacion.sinRegistros")}</span>
                      ) : fuente.frecuencia === "estatica" ? (
                        <span>{t("actualizacion.datosDe", { anio: fuente.ultima_actualizacion.slice(0, 4) })}</span>
                      ) : (
                        <>
                          <span>{formatearFechaMerida(fuente.ultima_actualizacion, idioma)}</span>
                          <span>·</span>
                          <span>{formatearTiempoRelativo(fuente.ultima_actualizacion, idioma)}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        fuente.estado === "al_dia"
                          ? "text-[#165730]"
                          : fuente.estado === "retrasada"
                            ? "text-amber-800"
                            : "text-slate-700"
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          fuente.estado === "al_dia"
                            ? "bg-[#2E9E5B]"
                            : fuente.estado === "retrasada"
                              ? "bg-amber-600"
                              : "bg-slate-500"
                        }`}
                        aria-hidden="true"
                      />
                      <span>{labelEstado(fuente.estado)}</span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {labelFrecuencia(fuente.frecuencia)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 pt-3 border-t border-slate-200 text-[11px] text-slate-600 leading-snug">
              {t("app.avisoLegal")} · v{APP_VERSION}
            </p>
          </div>
        </>
      )}
    </div>
  );
};
