import {
  Activity,
  AlertTriangle,
  Calendar,
  Camera,
  Hospital,
  Info,
  Minus,
  School,
  Share2,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import { Termino } from "./Termino";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { SEMAFORO } from "../config/semaforo";
import { dataProvider } from "../data/DataProvider";
import type { RiskProps, SeriePunto } from "../data/types";
import { useI18n } from "../i18n";
import { NivelBadge, NivelIcon } from "./NivelBadge";
import { useAyuda } from "../config/ayudas";

/** Entidades de la Península según la clave INEGI del municipio. */
const ESTADOS: Record<string, string> = { "04": "Campeche", "23": "Quintana Roo", "31": "Yucatán" };

interface FichaZonaProps {
  zona: RiskProps;
  centroZona: [number, number];
  fechaActivaLabel?: string;
  esPronosticoActivo?: boolean;
  onClose: () => void;
  onReportarAqui: (zona: RiskProps, centro: [number, number]) => void;
}

export const FichaZona: React.FC<FichaZonaProps> = ({
  zona,
  centroZona,
  fechaActivaLabel,
  esPronosticoActivo = false,
  onClose,
  onReportarAqui,
}) => {
  const { t, idioma } = useI18n();
  const ay = useAyuda();
  const tx = (es: string, en: string) => (idioma === "en" ? en : es);
  const [serie, setSerie] = useState<SeriePunto[]>([]);
  const [copiado, setCopiado] = useState(false);

  /** Enlace directo a esta zona en el mapa (se abre con la ficha). */
  const compartir = async () => {
    const url = new URL(window.location.origin + "/");
    url.searchParams.set("zona", zona.id);
    const texto = `${zona.nombre}: ${tx("riesgo", "risk")} ${zona.nivel.toUpperCase()} (IRV ${zona.irv}/100) · VigiVector`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "VigiVector", text: texto, url: url.toString() });
        return;
      }
      await navigator.clipboard.writeText(`${texto}\n${url.toString()}`);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      /* el usuario canceló */
    }
  };
  const [cargandoSerie, setCargandoSerie] = useState(true);

  useEffect(() => {
    let activo = true;
    setCargandoSerie(true);
    dataProvider
      .getSerie(zona.id)
      .then((pts) => {
        if (activo) setSerie(pts);
      })
      .catch(() => {
        if (activo) setSerie([]);
      })
      .finally(() => {
        if (activo) setCargandoSerie(false);
      });
    return () => {
      activo = false;
    };
  }, [zona.id]);

  const cfg = SEMAFORO[zona.nivel];

  const renderTendencia = () => {
    if (zona.tendencia === "sube") {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D7263D]">
          <TrendingUp className="w-4 h-4" aria-hidden="true" />
          {t("ficha.tendenciaSube")}
        </span>
      );
    }
    if (zona.tendencia === "baja") {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2E9E5B]">
          <TrendingDown className="w-4 h-4" aria-hidden="true" />
          {t("ficha.tendenciaBaja")}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
        <Minus className="w-4 h-4" aria-hidden="true" />
        {t("ficha.tendenciaEstable")}
      </span>
    );
  };

  // Preparamos dos series separadas para distinguir línea sólida (historia) vs punteada (pronóstico)
  const ultimoHistoriaIdx = serie.reduce(
    (acc, p, idx) => (!p.es_pronostico ? idx : acc),
    -1
  );
  const chartData = serie.map((p, idx) => ({
    fecha: p.fecha.slice(5),
    historia: !p.es_pronostico ? p.irv : null,
    pronostico:
      p.es_pronostico || idx === ultimoHistoriaIdx ? p.irv : null,
  }));

  const fechaHoyLabel =
    ultimoHistoriaIdx >= 0 ? serie[ultimoHistoriaIdx]?.fecha.slice(5) : undefined;

  const casos14 = zona.casos_pronostico?.find((c) => c.horizonte_dias === 14);

  const componentes = [
    { key: "clima", label: t("ficha.clima"), value: zona.componentes.clima, termino: "compClima" as const },
    { key: "casos", label: t("ficha.casos"), value: zona.componentes.casos, termino: "compCasos" as const },
    { key: "estructura", label: t("ficha.estructura"), value: zona.componentes.estructura, termino: "compEstructura" as const },
    { key: "reportes", label: t("ficha.reportes"), value: zona.componentes.reportes, termino: "compReportes" as const },
  ];

  const tieneCasosSemana =
    zona.tipo === "municipio" && typeof zona.casos_semana === "number";

  return (
    <aside
      aria-label={zona.nombre}
      className="fixed inset-x-0 bottom-16 md:bottom-4 md:top-20 md:left-auto md:right-4 md:w-[404px] z-30 max-h-[72dvh] md:max-h-[calc(100dvh-6rem)] bg-white rounded-t-3xl md:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
    >
      {/* Barra de arrastre visual en móvil */}
      <div className="md:hidden pt-2.5 pb-1 flex justify-center shrink-0">
        <div className="w-10 h-1.5 rounded-full bg-slate-300" />
      </div>

      {/* Cabecera */}
      <div className="px-5 pt-2 md:pt-5 pb-4 border-b border-slate-200 shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-slate-600 font-medium">
              {zona.tipo === "colonia"
                ? t("ficha.subtituloColonia")
                : t("ficha.subtituloMunicipio", { estado: ESTADOS[zona.id.slice(0, 2)] ?? "" })}{" "}
              <span className="font-mono">({zona.id})</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 truncate mt-0.5">
              {zona.nombre}
            </h2>
          </div>
          <div className="flex items-center -mr-2 -mt-2">
            <button data-ayuda={ay("ficha.compartir")}
              type="button"
              onClick={() => void compartir()}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label={tx("Compartir enlace a esta zona", "Share a link to this area")}
            >
              <Share2 className="w-5 h-5" />
            </button>
            <button data-ayuda={ay("general.cerrar")}
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label={t("app.cerrar")}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <NivelBadge nivel={zona.nivel} size="lg" irv={zona.irv} />
          {renderTendencia()}
        </div>

        {fechaActivaLabel && (
          <div className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-600">
            <Calendar className="w-3.5 h-3.5 text-[#0E5A6B] shrink-0" aria-hidden="true" />
            <span>{t("ficha.corteFecha", { fecha: fechaActivaLabel })}</span>
            {esPronosticoActivo && (
              <span className="ml-1 px-1.5 py-0.5 rounded-md border border-dashed border-amber-400 bg-amber-50 text-[10px] font-bold text-amber-900">
                {t("ficha.pronostico")}
              </span>
            )}
          </div>
        )}

        <p className="mt-1.5 text-xs font-medium text-slate-700">
          {esPronosticoActivo ? t("ficha.significadoHorizonte") : t("ficha.significadoMes")}
        </p>

        {copiado && (
          <p role="status" className="mt-2 text-xs font-semibold text-emerald-800">{tx("Enlace copiado al portapapeles.", "Link copied to clipboard.")}</p>
        )}
        {zona.es_estimacion && (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-600">
            <Info className="w-3.5 h-3.5 text-[#0E5A6B] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {zona.tipo === "municipio"
                ? tx("La Secretaría de Salud registra los casos de este municipio junto con su municipio de origen; los casos mostrados se repartieron por población.",
                     "The Ministry of Health records this municipality's cases together with its municipality of origin; the cases shown were split by population.")
                : t("ficha.notaEstimacion")}
            </span>
          </p>
        )}
        {zona.estructura_imputada && (
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-600">
            <Info className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{tx("Esta AGEB no tiene datos del Censo 2020; su vulnerabilidad se estimó con las AGEB vecinas.",
                      "This AGEB has no 2020 Census data; its vulnerability was estimated from neighboring AGEBs.")}</span>
          </p>
        )}
      </div>

      {/* Contenido desplazable */}
      <div className="p-5 space-y-5 overflow-y-auto flex-1">
        {/* Métricas de contexto */}
        <div
          className={`grid ${
            tieneCasosSemana ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"
          } gap-2 text-center bg-slate-50 rounded-xl p-3 border border-slate-200`}
        >
          <div>
            <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-slate-600">
              <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t("ficha.poblacion")}</span>
            </div>
            <div className="mt-0.5 text-sm font-bold font-mono tabular-nums text-slate-900">
              {(zona.poblacion ?? 0).toLocaleString("es-MX")}
            </div>
          </div>
          {tieneCasosSemana && (
            <div>
              <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-slate-600">
                <Activity className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t("ficha.casosSemana")}</span>
              </div>
              <div className="mt-0.5 text-sm font-bold font-mono tabular-nums text-slate-900">
                {zona.casos_semana}
              </div>
            </div>
          )}
          <div>
            <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-slate-600">
              <School className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t("ficha.escuelas")}</span>
            </div>
            <div className="mt-0.5 text-sm font-bold font-mono tabular-nums text-slate-900">
              {zona.escuelas_cercanas ?? 0}
            </div>
          </div>
          <div>
            <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-slate-600">
              <Hospital className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t("ficha.clinicas")}</span>
            </div>
            <div className="mt-0.5 text-sm font-bold font-mono tabular-nums text-slate-900">
              {zona.clinicas_cercanas ?? 0}
            </div>
          </div>
        </div>

        {/* Casos esperados (0.4): cifra aproximada con aviso de incertidumbre y señal de aumento del riesgo */}
        {zona.tipo === "municipio" && casos14 && (
          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">{t("ficha.casosEsperados")}</span>
              <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                {t("ficha.casosEsperadosValor", { casos: casos14.casos })}
              </span>
            </div>
            {zona.riesgo_sube_14d && (
              <div className="inline-flex items-center gap-1 rounded-md bg-orange-50 border border-orange-300 px-1.5 py-0.5 text-[11px] font-bold text-orange-900">
                <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" /> {t("ficha.riesgoSube")}
              </div>
            )}
            <p className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-600">
              <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0 text-amber-600" aria-hidden="true" />
              <span>
                {t("ficha.avisoCasos")}{" "}
                <a href="/conoceme#validacion" className="font-semibold text-[#0E5A6B] underline">{t("ficha.verValidacion")}</a>
              </span>
            </p>
          </div>
        )}

        {/* ¿Por qué este nivel? */}
        <div>
          <h3 className="text-sm font-bold text-slate-900 mb-3">
            {t("ficha.porqueNivel")}
          </h3>
          <div className="space-y-2.5">
            {componentes.map((comp) => (
              <div key={comp.key}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-slate-700 font-medium"><Termino id={comp.termino}>{comp.label}</Termino></span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {comp.value}/100
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${comp.value}%`,
                      backgroundColor: cfg.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Mini gráfica historia + pronóstico y resumen +7/+14/+21 días */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-bold text-slate-900">
              {t("ficha.serieTitulo")}
            </h3>
            <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
              <span className="flex items-center gap-1">
                <span className="w-3 h-0.5 bg-[#0E5A6B] inline-block" />
                {t("ficha.historia")}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-0.5 border-t-2 border-dashed border-[#F07C1E] inline-block" />
                {t("ficha.pronostico")}
              </span>
            </div>
          </div>
          {cargandoSerie ? (
            <div
              className="h-36 rounded-xl bg-slate-100 border border-slate-200 p-3 flex flex-col justify-between animate-pulse"
              aria-label={t("app.cargando")}
            >
              <div className="h-3 w-1/3 rounded bg-slate-200" />
              <div className="h-20 w-full rounded bg-slate-200/70" />
            </div>
          ) : chartData.length === 0 ? (
            <div className="h-28 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center p-4 text-xs text-slate-600 text-center">
              {t("ficha.sinSerie")}
            </div>
          ) : (
            <div className="h-36 w-full bg-slate-50 rounded-xl p-2 border border-slate-200">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="fecha" tick={{ fontSize: 10, fill: "#475569" }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "#475569" }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: "10px",
                      borderColor: "#cbd5e1",
                      fontSize: "12px",
                    }}
                  />
                  {fechaHoyLabel && (
                    <ReferenceLine x={fechaHoyLabel} stroke="#64748b" strokeDasharray="2 2" />
                  )}
                  <Line
                    type="monotone"
                    dataKey="historia"
                    name={t("ficha.historia")}
                    stroke="#0E5A6B"
                    strokeWidth={2.5}
                    dot={{ r: 2.5 }}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="pronostico"
                    name={t("ficha.pronostico")}
                    stroke="#F07C1E"
                    strokeWidth={2.5}
                    strokeDasharray="5 4"
                    dot={{ r: 3 }}
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {zona.pronostico.length > 0 && (
            <div className="mt-2.5">
              <div className="text-xs font-semibold text-slate-700 mb-1.5">
                {t("ficha.pronosticoProximo")}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {zona.pronostico.map((p) => {
                  const pCfg = SEMAFORO[p.nivel];
                  return (
                    <div
                      key={p.horizonte_dias}
                      className="rounded-xl border border-dashed px-2 py-1.5 text-center"
                      style={{
                        backgroundColor: pCfg.bgSoft,
                        borderColor: pCfg.borderColor,
                        color: pCfg.textColor,
                      }}
                    >
                      <div className="text-[11px] font-bold font-mono">
                        +{p.horizonte_dias}d
                      </div>
                      <div className="mt-0.5 inline-flex items-center justify-center gap-1 text-[11px] font-bold">
                        <NivelIcon nivel={p.nivel} className="w-3 h-3 shrink-0" />
                        <span className="truncate">{t(pCfg.shortLabelKey)}</span>
                      </div>
                      <div className="text-[11px] font-mono font-semibold tabular-nums">
                        {t("semaforo.irvCorto")} {p.irv}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Recomendaciones Lava, Tapa, Voltea y Tira */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-2">
            {t("ficha.recomendacionesTitulo")}
          </h3>
          <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
            <li>{t("ficha.lava")}</li>
            <li>{t("ficha.tapa")}</li>
            <li>{t("ficha.voltea")}</li>
            <li>{t("ficha.tira")}</li>
          </ul>
        </div>
      </div>

      {/* Acción principal */}
      <div className="p-4 border-t border-slate-100 bg-white shrink-0">
        <button data-ayuda={ay("ficha.reportarAqui")}
          type="button"
          onClick={() => onReportarAqui(zona, centroZona)}
          className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#0E5A6B] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#0b4856] transition-colors shadow-sm"
        >
          <Camera className="w-4 h-4" aria-hidden="true" />
          <span>{t("ficha.reportarAqui")}</span>
        </button>
      </div>
    </aside>
  );
};
