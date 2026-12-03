import { Activity, Download, FileText, Sparkles } from "lucide-react";
import * as maplibregl from "maplibre-gl";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AuthGate } from "../components/AuthGate";
import { MAPA_CONFIG } from "../config/capas";
import { SEMAFORO } from "../config/semaforo";
import { dataProvider, isMockDataMode } from "../data/DataProvider";
import type {
  GeoFeature,
  Meta,
  ReporteCiudadano,
  RiskProps,
  SimulacionResultado,
} from "../data/types";
import type { AuthState } from "../hooks/useAuth";
import { useI18n } from "../i18n";
import { suscribirReportesCompletos } from "../services/reportes";
import { getHoyMeridaIso } from "../utils/fechas";
import { generarReporteMensualPdf } from "../utils/pdf";
import { calcularBounds } from "../utils/geo";
import { useAyuda } from "../config/ayudas";

const ESTADOS_SIM: Record<string, string> = { "04": "Campeche", "23": "Quintana Roo", "31": "Yucatán" };

interface SimuladorPageProps {
  authState: AuthState;
  meta: Meta | null;
}

export const SimuladorPage: React.FC<SimuladorPageProps> = ({ authState, meta }) => {
  const { t } = useI18n();
  const ay = useAyuda();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const [colonias, setColonias] = useState<GeoFeature<RiskProps>[]>([]);
  const [municipioSel, setMunicipioSel] = useState<string>(MAPA_CONFIG.municipioPilotoId);
  const [listaMunicipios, setListaMunicipios] = useState<GeoFeature<RiskProps>[]>([]);
  const [cargandoColonias, setCargandoColonias] = useState(true);
  const [simulando, setSimulando] = useState(false);
  const [seleccionadas, setSeleccionadas] = useState<string[]>([]);
  const [porcentaje, setPorcentaje] = useState(60);
  const [semanaIntervencion, setSemanaIntervencion] = useState<1 | 2 | 3>(1);
  const [resultado, setResultado] = useState<SimulacionResultado | null>(null);
  const [reportes, setReportes] = useState<ReporteCiudadano[]>([]);
  const [generandoPdf, setGenerandoPdf] = useState(false);

  useEffect(() => {
    dataProvider
      .getMunicipios(getHoyMeridaIso())
      .then((m) =>
        setListaMunicipios(
          [...m.features].sort((a, b) => a.properties.nombre.localeCompare(b.properties.nombre, "es"))
        )
      )
      .catch(() => setListaMunicipios([]));
  }, []);

  useEffect(() => {
    let activo = true;
    setCargandoColonias(true);
    dataProvider
      .getColonias(municipioSel, getHoyMeridaIso())
      .then((col) => {
        if (!activo) return;
        setColonias(col.features);
        const top10 = [...col.features]
          .sort((a, b) => b.properties.irv - a.properties.irv)
          .slice(0, 10)
          .map((f) => f.properties.id);
        setSeleccionadas(top10);
      })
      .catch(() => {
        if (activo) setColonias([]);
      })
      .finally(() => {
        if (activo) setCargandoColonias(false);
      });
    return () => {
      activo = false;
    };
  }, [municipioSel]);

  const nombreMunicipio =
    listaMunicipios.find((m) => m.properties.id === municipioSel)?.properties.nombre ?? "Mérida";

  useEffect(() => {
    if (!authState.esMunicipalOAdmin) return;
    return suscribirReportesCompletos(setReportes);
  }, [authState.esMunicipalOAdmin]);

  // Ejecutar simulación al cambiar parámetros o selección
  useEffect(() => {
    if (seleccionadas.length === 0) {
      setResultado(null);
      setSimulando(false);
      return;
    }
    let activo = true;
    setSimulando(true);
    dataProvider
      .simular({
        zonaIds: seleccionadas,
        porcentajeEliminacion: porcentaje,
        semanaIntervencion,
      })
      .then((res) => {
        if (activo) setResultado(res);
      })
      .finally(() => {
        if (activo) setSimulando(false);
      });
    return () => {
      activo = false;
    };
  }, [seleccionadas, porcentaje, semanaIntervencion]);

  // Mapa interactivo para elegir colonias con un clic
  useEffect(() => {
    if (!authState.esMunicipalOAdmin || !mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: MAPA_CONFIG.baseStyleUrl,
      center: MAPA_CONFIG.centroMerida,
      zoom: 11.3,
      attributionControl: false,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: MAPA_CONFIG.atribucion,
      }),
      "bottom-right"
    );

    map.on("load", () => {
      map.addSource("sim-colonias", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "sim-fill",
        type: "fill",
        source: "sim-colonias",
        paint: {
          "fill-color": [
            "match",
            ["get", "nivel"],
            "verde",
            SEMAFORO.verde.color,
            "amarillo",
            SEMAFORO.amarillo.color,
            "naranja",
            SEMAFORO.naranja.color,
            "rojo",
            SEMAFORO.rojo.color,
            "#94a3b8",
          ],
          "fill-opacity": [
            "case",
            ["boolean", ["get", "seleccionada"], false],
            0.78,
            0.32,
          ],
        },
      });
      map.addLayer({
        id: "sim-line",
        type: "line",
        source: "sim-colonias",
        paint: {
          "line-color": [
            "case",
            ["boolean", ["get", "seleccionada"], false],
            "#0E5A6B",
            "#64748b",
          ],
          "line-width": [
            "case",
            ["boolean", ["get", "seleccionada"], false],
            2.6,
            1,
          ],
        },
      });

      map.on("mouseenter", "sim-fill", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "sim-fill", () => {
        map.getCanvas().style.cursor = "";
      });
      map.on("click", "sim-fill", (e: maplibregl.MapLayerMouseEvent) => {
        const id = String((e.features?.[0]?.properties as Record<string, unknown>)?.id ?? "");
        if (!id) return;
        setSeleccionadas((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
      });

      setMapReady(true);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [authState.esMunicipalOAdmin]);

  useEffect(() => {
    if (!mapReady || !mapRef.current || colonias.length === 0) return;
    const src = mapRef.current.getSource("sim-colonias") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: colonias.map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          seleccionada: seleccionadas.includes(f.properties.id),
        },
      })),
    } as unknown as Parameters<maplibregl.GeoJSONSource["setData"]>[0]);
  }, [mapReady, colonias, seleccionadas]);

  // Encuadrar el mapa al municipio elegido
  useEffect(() => {
    if (!mapReady || !mapRef.current || colonias.length === 0) return;
    const bounds = calcularBounds(colonias);
    if (bounds) mapRef.current.fitBounds(bounds, { padding: 24, maxZoom: 13.5, duration: 600 });
  }, [mapReady, colonias]);

  const elegir10MasCriticas = () => {
    const top10 = [...colonias]
      .sort((a, b) => b.properties.irv - a.properties.irv)
      .slice(0, 10)
      .map((f) => f.properties.id);
    setSeleccionadas(top10);
  };

  const chartData = useMemo(() => {
    return resultado?.curva ?? [];
  }, [resultado]);

  const descargarPdf = async () => {
    setGenerandoPdf(true);
    try {
      await generarReporteMensualPdf({
        meta,
        colonias: colonias.map((c) => c.properties),
        reportes: reportes.filter((r) => !r.municipio_id || r.municipio_id === municipioSel),
        municipioNombre: `${nombreMunicipio}, ${ESTADOS_SIM[municipioSel.slice(0, 2)] ?? ""}`,
        mapContainer: mapContainerRef.current,
        esDemo: isMockDataMode(),
      });
    } finally {
      setGenerandoPdf(false);
    }
  };

  return (
    <AuthGate authState={authState}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-24 md:pb-10">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{t("simulador.titulo")}</h1>
            <p className="text-sm text-slate-600">{t("simulador.subtitulo")}</p>
            <label htmlFor="simulador-municipio" className="sr-only">
              {t("tablero.municipio")}
            </label>
            <select
              id="simulador-municipio"
              value={municipioSel}
              onChange={(e) => setMunicipioSel(e.target.value)}
              className="mt-2 min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
            >
              {listaMunicipios.length === 0 && <option value={municipioSel}>Mérida (Yucatán)</option>}
              {listaMunicipios.map((m) => (
                <option key={m.properties.id} value={m.properties.id}>
                  {m.properties.nombre} ({ESTADOS_SIM[m.properties.id.slice(0, 2)] ?? ""})
                </option>
              ))}
            </select>
          </div>
          {resultado?.es_ilustrativa && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800">
              <Sparkles className="w-3.5 h-3.5" />
              {t("simulador.etiquetaIlustrativa")}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Selector de colonias en mapa */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900">
                {t("simulador.zonasSeleccionadas", { count: seleccionadas.length })}
              </span>
              <div className="flex flex-wrap gap-2">
                <button data-ayuda={ay("simulador.criticas")}
                  type="button"
                  onClick={elegir10MasCriticas}
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0E5A6B] text-white text-xs font-bold hover:bg-[#0b4856]"
                >
                  {t("simulador.diezMasCriticas")}
                </button>
                <button data-ayuda={ay("simulador.limpiar")}
                  type="button"
                  onClick={() => setSeleccionadas([])}
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  {t("simulador.limpiarSeleccion")}
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-600">{t("simulador.seleccionarZonas")}</p>

            <div className="relative w-full h-72 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              <div ref={mapContainerRef} className="w-full h-full" />
              {cargandoColonias && (
                <div className="absolute inset-0 bg-slate-100/80 flex items-center justify-center text-xs font-semibold text-slate-700">
                  {t("app.cargando")}
                </div>
              )}
            </div>

            {/* Controles de intervención */}
            <div className="space-y-4 pt-1">
              <div>
                <label
                  htmlFor="sim-slider"
                  className="flex justify-between text-xs font-semibold text-slate-800 mb-1.5"
                >
                  <span>{t("simulador.porcentajeEliminados", { pct: porcentaje })}</span>
                </label>
                <input
                  id="sim-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={porcentaje}
                  onChange={(e) => setPorcentaje(Number(e.target.value))}
                  className="w-full h-9 accent-[#0E5A6B] cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                  {t("simulador.semanaIntervencion")}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([1, 2, 3] as const).map((sem) => (
                    <button data-ayuda={ay("simulador.semana")}
                      key={sem}
                      type="button"
                      onClick={() => setSemanaIntervencion(sem)}
                      className={`min-h-[44px] px-2 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                        semanaIntervencion === sem
                          ? "bg-[#0E5A6B] text-white border-[#0E5A6B]"
                          : "bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      {t(`simulador.semana${sem}`)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Curva proyectada + Reporte Mensual PDF */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#EAF7EF] border border-[#2E9E5B]/40 p-4">
                  <div className="text-xs font-semibold text-[#165730]">
                    {t("simulador.casosEvitados")}
                  </div>
                  <div className="mt-1 text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#165730]">
                    {simulando ? "…" : (resultado?.casos_evitados ?? 0)}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4">
                  <div className="text-xs font-semibold text-slate-700">
                    {t("simulador.reduccionIrv")}
                  </div>
                  <div className="mt-1 text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#0E5A6B]">
                    {simulando
                      ? "…"
                      : `-${resultado?.reduccion_irv_promedio ?? 0} ${t("simulador.pts")}`}
                  </div>
                </div>
              </div>

              <div className="h-72 w-full">
                {simulando && !resultado ? (
                  <div className="h-full rounded-xl bg-slate-100 flex items-center justify-center text-xs font-medium text-slate-600 animate-pulse">
                    {t("simulador.cargandoSimulacion")}
                  </div>
                ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="semanaLabel" tick={{ fontSize: 12, fill: "#475569" }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#475569" }} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: "12px",
                        borderColor: "#e2e8f0",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Line
                      type="monotone"
                      dataKey="irvSinIntervencion"
                      name={t("simulador.sinIntervencion")}
                      stroke="#D7263D"
                      strokeWidth={3}
                      dot={{ r: 4 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="irvConIntervencion"
                      name={t("simulador.conIntervencion")}
                      stroke="#2E9E5B"
                      strokeWidth={3}
                      dot={{ r: 4 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Tarjeta de descarga de Reporte Mensual PDF */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3 max-w-lg">
                <div className="w-11 h-11 rounded-xl bg-[#0E5A6B]/10 text-[#0E5A6B] flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {t("simulador.pdfTitulo")}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">{t("simulador.pdfDesc")}</p>
                </div>
              </div>

              <button data-ayuda={ay("simulador.pdf")}
                type="button"
                disabled={generandoPdf}
                onClick={() => void descargarPdf()}
                className="inline-flex items-center gap-2 min-h-[48px] px-5 py-3 rounded-xl bg-[#0E5A6B] text-white text-sm font-bold hover:bg-[#0b4856] disabled:opacity-60 transition-colors"
              >
                {generandoPdf ? (
                  <>
                    <Activity className="w-4 h-4 animate-spin" />
                    <span>{t("simulador.generandoPdf")}</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>{t("simulador.descargarPdf")}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </AuthGate>
  );
};
