import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Crosshair,
  Droplets,
  Flower2,
  MapPin,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trees,
} from "lucide-react";
import * as maplibregl from "maplibre-gl";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { MAPA_CONFIG } from "../config/capas";
import { dataProvider } from "../data/DataProvider";
import type {
  FeatureCollection,
  ReporteCiudadano,
  RiskProps,
  TipoCriadero,
} from "../data/types";
import { useI18n } from "../i18n";
import { enviarReporteCiudadano } from "../services/reportes";
import { getHoyMeridaIso } from "../utils/fechas";
import { encontrarZonaPorCoordenada, redondearUbicacionPublica } from "../utils/geo";
import { comprimirYLimpiarExif, type ImagenProcesada } from "../utils/imagen";
import { encolarReporteOffline } from "../utils/offlineQueue";
import { useAyuda } from "../config/ayudas";

interface ReportarPageProps {
  isOnline: boolean;
  zonaInicial?: { zona: RiskProps; centro: [number, number] } | null;
  onReporteEnviado: () => void;
  onColaActualizada: () => void;
  onVolverMapa: () => void;
}

const TIPOS_CRIADERO: { id: TipoCriadero; icon: React.ReactNode }[] = [
  { id: "llanta", icon: <CircleDot className="w-7 h-7" /> },
  { id: "cubeta_tambo", icon: <Droplets className="w-7 h-7" /> },
  { id: "lote_baldio", icon: <Trees className="w-7 h-7" /> },
  { id: "alcantarilla", icon: <AlertCircle className="w-7 h-7" /> },
  { id: "florero_panteon", icon: <Flower2 className="w-7 h-7" /> },
  { id: "otro", icon: <Package className="w-7 h-7" /> },
];

/** Zona inicial del reporte según la zona desde la que se abrió (o Mérida por defecto). */
function zonaDesdeInicial(zona?: RiskProps): { municipio_id: string; colonia_id: string; nombre: string } {
  if (zona?.tipo === "colonia") {
    return { municipio_id: zona.id.slice(0, 5), colonia_id: zona.id, nombre: zona.nombre };
  }
  if (zona?.tipo === "municipio") {
    return { municipio_id: zona.id, colonia_id: `${zona.id}-000`, nombre: zona.nombre };
  }
  return { municipio_id: MAPA_CONFIG.municipioPilotoId, colonia_id: `${MAPA_CONFIG.municipioPilotoId}-000`, nombre: "Mérida" };
}

export const ReportarPage: React.FC<ReportarPageProps> = ({
  isOnline,
  zonaInicial,
  onReporteEnviado,
  onColaActualizada,
  onVolverMapa,
}) => {
  const { idioma, t } = useI18n();
  const ay = useAyuda();
  const [paso, setPaso] = useState<1 | 2 | 3 | 4>(1);

  // Paso 1: Foto
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [foto, setFoto] = useState<ImagenProcesada | null>(null);
  const [procesandoFoto, setProcesandoFoto] = useState(false);

  // Paso 2: Ubicación
  const miniMapRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number }>(() =>
    zonaInicial
      ? { lat: zonaInicial.centro[1], lng: zonaInicial.centro[0] }
      : { lat: MAPA_CONFIG.centroMerida[1], lng: MAPA_CONFIG.centroMerida[0] }
  );
  const [coloniasCache, setColoniasCache] =
    useState<FeatureCollection<RiskProps> | null>(null);
  const [municipiosCache, setMunicipiosCache] =
    useState<FeatureCollection<RiskProps> | null>(null);
  const [zonaDetectada, setZonaDetectada] = useState<{
    municipio_id: string;
    colonia_id: string;
    nombre: string;
  }>({
    ...zonaDesdeInicial(zonaInicial?.zona),
  });
  const [gpsEstado, setGpsEstado] = useState<string | null>(null);

  // Paso 3: Tipo + comentario
  const [tipo, setTipo] = useState<TipoCriadero>("cubeta_tambo");
  const [comentario, setComentario] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Paso 4: Resultado final
  const [resultadoOnline, setResultadoOnline] = useState<ReporteCiudadano | null>(null);
  const [guardadoOffline, setGuardadoOffline] = useState(false);
  const [checklist, setChecklist] = useState({
    lava: false,
    tapa: false,
    voltea: false,
    tira: false,
  });

  // Sincronizar ubicación inicial si se navega desde la ficha de una zona
  useEffect(() => {
    if (!zonaInicial) return;
    setCoords({ lat: zonaInicial.centro[1], lng: zonaInicial.centro[0] });
    setZonaDetectada(zonaDesdeInicial(zonaInicial.zona));
  }, [zonaInicial]);

  // Cargar municipios de referencia para identificar dónde está el reporte
  useEffect(() => {
    dataProvider
      .getMunicipios(getHoyMeridaIso())
      .then(setMunicipiosCache)
      .catch(() => {
        // Sin municipios: se conserva la zona por defecto
      });
  }, []);

  // Municipio del punto y, con sus colonias cargadas, la colonia (AGEB) del punto
  const municipioDelPunto = useMemo(
    () => (municipiosCache ? encontrarZonaPorCoordenada(coords.lat, coords.lng, municipiosCache) : null),
    [coords, municipiosCache]
  );
  const idMunicipioDelPunto = municipioDelPunto?.properties.id ?? null;

  useEffect(() => {
    if (!idMunicipioDelPunto) return;
    let activo = true;
    dataProvider
      .getColonias(idMunicipioDelPunto, getHoyMeridaIso())
      .then((cols) => {
        if (activo) setColoniasCache(cols);
      })
      .catch(() => {
        if (activo) setColoniasCache(null);
      });
    return () => {
      activo = false;
    };
  }, [idMunicipioDelPunto]);

  // Actualizar zona detectada cuando cambian las coordenadas
  useEffect(() => {
    const col = coloniasCache
      ? encontrarZonaPorCoordenada(coords.lat, coords.lng, coloniasCache)
      : null;
    if (col) {
      setZonaDetectada({
        municipio_id: col.properties.id.slice(0, 5),
        colonia_id: col.properties.id,
        nombre: col.properties.nombre,
      });
      return;
    }
    if (municipioDelPunto) {
      setZonaDetectada({
        municipio_id: municipioDelPunto.properties.id,
        colonia_id: `${municipioDelPunto.properties.id}-000`,
        nombre: municipioDelPunto.properties.nombre,
      });
    }
  }, [coords, coloniasCache, municipioDelPunto]);

  // Inicializar mini mapa interactivo al llegar al paso 2
  useEffect(() => {
    if (paso !== 2 || !miniMapRef.current) return;

    const map = new maplibregl.Map({
      container: miniMapRef.current,
      style: MAPA_CONFIG.baseStyleUrl,
      center: [coords.lng, coords.lat],
      zoom: 15.2,
      attributionControl: false,
    });
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: MAPA_CONFIG.atribucion,
      }),
      "bottom-right"
    );

    const marker = new maplibregl.Marker({ color: "#0E5A6B", draggable: true })
      .setLngLat([coords.lng, coords.lat])
      .addTo(map);

    marker.on("dragend", () => {
      const lngLat = marker.getLngLat();
      setCoords({ lat: lngLat.lat, lng: lngLat.lng });
    });

    map.on("click", (e: maplibregl.MapMouseEvent) => {
      marker.setLngLat([e.lngLat.lng, e.lngLat.lat]);
      setCoords({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    });

    mapInstanceRef.current = map;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
  }, [paso]);

  // Intentar GPS automático al entrar al paso 2 si no viene de una zona preseleccionada
  const obtenerGps = () => {
    if (!navigator.geolocation) {
      setGpsEstado(t("mapa.miUbicacionError"));
      return;
    }
    setGpsEstado(t("app.cargando"));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCoords(next);
        markerRef.current?.setLngLat([next.lng, next.lat]);
        mapInstanceRef.current?.flyTo({ center: [next.lng, next.lat], zoom: 16 });
        setGpsEstado(null);
      },
      () => {
        setGpsEstado(t("mapa.miUbicacionError"));
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  useEffect(() => {
    if (paso === 2 && !zonaInicial) {
      obtenerGps();
    }
  }, [paso]);

  const manejarArchivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErrorMsg(null);
    setProcesandoFoto(true);
    try {
      const procesada = await comprimirYLimpiarExif(file);
      setFoto(procesada);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t("reportar.errorFoto")
      );
    } finally {
      setProcesandoFoto(false);
    }
  };

  const manejarEnvio = async () => {
    if (!foto) {
      setErrorMsg(t("reportar.fotoRequerida"));
      setPaso(1);
      return;
    }
    setEnviando(true);
    setErrorMsg(null);

    const payload = {
      blob: foto.blob,
      base64SinPrefijo: foto.base64SinPrefijo,
      mimeType: foto.mimeType,
      lat: coords.lat,
      lng: coords.lng,
      tipo,
      comentario,
      municipio_id: zonaDetectada.municipio_id,
      colonia_id: zonaDetectada.colonia_id,
      colonia_nombre: zonaDetectada.nombre,
      language: idioma,
    };

    if (!isOnline || !navigator.onLine) {
      try {
        await encolarReporteOffline(payload);
        setGuardadoOffline(true);
        setResultadoOnline(null);
        onColaActualizada();
        setPaso(4);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : t("reportar.errorOffline")
        );
      } finally {
        setEnviando(false);
      }
      return;
    }

    const esErrorDeRed = (err: unknown): boolean => {
      if (!navigator.onLine) return true;
      if (err instanceof TypeError) return true;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      return (
        msg.includes("failed to fetch") ||
        msg.includes("network") ||
        msg.includes("offline") ||
        msg.includes("unavailable")
      );
    };

    try {
      const res = await enviarReporteCiudadano(payload);
      setResultadoOnline(res);
      setGuardadoOffline(false);
      onReporteEnviado();
      setPaso(4);
    } catch (err) {
      // Si falla por desconexión o falla de red, encolar automáticamente en IndexedDB
      if (esErrorDeRed(err)) {
        try {
          await encolarReporteOffline(payload);
          setGuardadoOffline(true);
          setResultadoOnline(null);
          onColaActualizada();
          setPaso(4);
        } catch (idbErr) {
          setErrorMsg(
            idbErr instanceof Error ? idbErr.message : t("reportar.errorOffline")
          );
        }
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : t("reportar.errorEnvio")
        );
      }
    } finally {
      setEnviando(false);
    }
  };

  const reiniciar = () => {
    setFoto(null);
    setComentario("");
    setResultadoOnline(null);
    setGuardadoOffline(false);
    setErrorMsg(null);
    setPaso(1);
  };

  const publica = redondearUbicacionPublica(coords.lat, coords.lng);

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 pb-24 md:pb-10">
      <div className="mb-5">
        <h1 className="text-2xl font-bold text-slate-900">{t("reportar.titulo")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("reportar.subtitulo")}</p>
      </div>

      {/* Indicador de pasos */}
      {paso < 4 && (
        <div className="grid grid-cols-3 gap-2 mb-6">
          {[
            { num: 1, label: t("reportar.paso1") },
            { num: 2, label: t("reportar.paso2") },
            { num: 3, label: t("reportar.paso3") },
          ].map((item) => {
            const activo = paso === item.num;
            const completado = paso > item.num;
            return (
              <div
                key={item.num}
                className={`px-3 py-2 rounded-xl border text-xs font-bold text-center transition-colors ${
                  activo
                    ? "bg-[#0E5A6B] text-white border-[#0E5A6B]"
                    : completado
                      ? "bg-[#EAF7EF] text-[#165730] border-[#2E9E5B]/45"
                      : "bg-white text-slate-700 border-slate-300"
                }`}
              >
                {item.label}
              </div>
            );
          })}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="mb-4 rounded-xl bg-rose-50 border border-rose-300 p-3.5 text-sm font-medium text-rose-900"
        >
          {errorMsg}
        </div>
      )}

      {/* PASO 1: FOTO */}
      {paso === 1 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void manejarArchivo(e)}
            className="hidden"
          />

          {foto ? (
            <div className="space-y-4">
              <div className="relative rounded-2xl overflow-hidden bg-slate-100 border border-slate-200 aspect-[4/3]">
                <img
                  src={foto.dataUrl}
                  alt={t("reportar.fotoAlt")}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-mono tabular-nums">
                  {foto.width}×{foto.height} px · {t("reportar.exifEliminado")}
                </span>
                <button data-ayuda={ay("reportar.cambiarFoto")}
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-slate-800 font-semibold hover:bg-slate-50"
                >
                  <RefreshCw className="w-4 h-4" />
                  {t("reportar.cambiarFoto")}
                </button>
              </div>
            </div>
          ) : (
            <button data-ayuda={ay("reportar.tomarFoto")}
              type="button"
              disabled={procesandoFoto}
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[220px] rounded-2xl border-2 border-dashed border-[#0E5A6B]/45 bg-[#0E5A6B]/5 hover:bg-[#0E5A6B]/10 transition-colors flex flex-col items-center justify-center gap-3 p-6 text-center"
            >
              <div className="w-14 h-14 rounded-2xl bg-[#0E5A6B] text-white flex items-center justify-center shadow-sm">
                <Camera className="w-7 h-7" />
              </div>
              <span className="text-base font-bold text-[#0E5A6B]">
                {procesandoFoto ? t("app.cargando") : t("reportar.tomarFoto")}
              </span>
              <span className="text-xs text-slate-700 max-w-sm">
                {t("reportar.fotoDesc")}
              </span>
            </button>
          )}

          <button data-ayuda={ay("reportar.siguiente")}
            type="button"
            onClick={() => {
              if (!foto) {
                setErrorMsg(t("reportar.fotoRequerida"));
                return;
              }
              setErrorMsg(null);
              setPaso(2);
            }}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0E5A6B] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#0b4856] transition-colors"
          >
            <span>{t("reportar.siguiente")}</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* PASO 2: UBICACIÓN */}
      {paso === 2 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              {t("reportar.ubicacionTitulo")}
            </h2>
            <button data-ayuda={ay("reportar.gps")}
              type="button"
              onClick={obtenerGps}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-[#0E5A6B] hover:bg-slate-50"
            >
              <Crosshair className="w-4 h-4" />
              {t("reportar.usarGps")}
            </button>
          </div>

          {gpsEstado && <p className="text-xs font-medium text-amber-800">{gpsEstado}</p>}

          <div
            ref={miniMapRef}
            className="w-full h-64 sm:h-72 rounded-2xl overflow-hidden border border-slate-200 bg-slate-100"
          />

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
              <MapPin className="w-4 h-4 text-[#0E5A6B]" />
              <span>{t("reportar.zonaDetectada", { zona: zonaDetectada.nombre })}</span>
            </div>
            <div className="font-mono text-[11px] text-slate-600 tabular-nums">
              {t("reportar.coordsDetalle", {
                lat: coords.lat.toFixed(5),
                lng: coords.lng.toFixed(5),
                pubLat: publica.lat_publica.toFixed(3),
                pubLng: publica.lng_publica.toFixed(3),
              })}
            </div>
            <p className="text-slate-700">{t("reportar.ubicacionPrivacidad")}</p>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button data-ayuda={ay("reportar.atras")}
              type="button"
              onClick={() => setPaso(1)}
              className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
              {t("reportar.atras")}
            </button>
            <button data-ayuda={ay("reportar.siguiente")}
              type="button"
              onClick={() => setPaso(3)}
              className="min-h-[48px] px-4 py-3 rounded-xl bg-[#0E5A6B] text-white text-sm font-bold flex items-center justify-center gap-1.5 hover:bg-[#0b4856]"
            >
              <span>{t("reportar.siguiente")}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* PASO 3: TIPO DE CRIADERO + COMENTARIO */}
      {paso === 3 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
          <h2 className="text-base font-bold text-slate-900">
            {t("reportar.tipoTitulo")}
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {TIPOS_CRIADERO.map((item) => {
              const seleccionado = tipo === item.id;
              return (
                <button data-ayuda={ay("reportar.tipo")}
                  key={item.id}
                  type="button"
                  onClick={() => setTipo(item.id)}
                  className={`min-h-[96px] p-3 rounded-2xl border flex flex-col items-center justify-center gap-2 text-center transition-all ${
                    seleccionado
                      ? "bg-[#0E5A6B] text-white border-[#0E5A6B] shadow-sm"
                      : "bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100"
                  }`}
                >
                  {item.icon}
                  <span className="text-xs font-bold leading-tight">
                    {t(`reportar.tipos.${item.id}`)}
                  </span>
                </button>
              );
            })}
          </div>

          <div>
            <label
              htmlFor="reportar-comentario"
              className="block text-xs font-semibold text-slate-800 mb-1.5"
            >
              {t("reportar.comentarioLabel")}
            </label>
            <textarea
              id="reportar-comentario"
              rows={3}
              maxLength={500}
              value={comentario}
              onChange={(e) => setComentario(e.target.value)}
              placeholder={t("reportar.comentarioPlaceholder")}
              className="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700">
            <ShieldCheck className="w-4 h-4 text-[#0E5A6B] shrink-0 mt-0.5" />
            <span>{t("reportar.privacidadAviso")}</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button data-ayuda={ay("reportar.atras")}
              type="button"
              disabled={enviando}
              onClick={() => setPaso(2)}
              className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 text-slate-800 text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50 disabled:opacity-50"
            >
              <ChevronLeft className="w-4 h-4" />
              {t("reportar.atras")}
            </button>
            <button data-ayuda={ay("reportar.enviar")}
              type="button"
              disabled={enviando}
              onClick={() => void manejarEnvio()}
              className="min-h-[48px] px-4 py-3 rounded-xl bg-[#0E5A6B] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#0b4856] disabled:opacity-60"
            >
              {enviando && <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{enviando ? t("reportar.enviando") : t("reportar.enviar")}</span>
            </button>
          </div>
        </div>
      )}

      {/* PASO 4: CONFIRMACIÓN Y CHECKLIST SEMANAL */}
      {paso === 4 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
          <div className="text-center space-y-3">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-[#EAF7EF] text-[#2E9E5B] flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-slate-900">
              {t("reportar.graciasTitulo")}
            </h2>
            {guardadoOffline && (
              <p className="text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
                {t("reportar.graciasOffline")}
              </p>
            )}
          </div>

          {resultadoOnline && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#0E5A6B]">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  {t("reportar.iaResultado")}
                </span>
                {resultadoOnline.estado !== "pendiente" && (
                  <span className="font-mono tabular-nums">
                    {t("reportar.iaConfianza", {
                      pct: Math.round(resultadoOnline.ia.confianza * 100),
                    })}
                  </span>
                )}
              </div>
              {resultadoOnline.estado === "pendiente" ? (
                <p className="text-xs text-slate-600">{t("reportar.iaPendienteNota")}</p>
              ) : (
                <>
                  <div className="text-sm font-semibold text-slate-900">
                    {resultadoOnline.ia.tipo_detectado}
                  </div>
                  <p className="text-xs text-slate-600">{resultadoOnline.ia.explicacion}</p>
                </>
              )}
            </div>
          )}

          {/* Lista interactiva semanal Lava, Tapa, Voltea y Tira */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
            <h3 className="text-sm font-bold text-slate-900">
              {t("reportar.checklistTitulo")}
            </h3>
            {(["lava", "tapa", "voltea", "tira"] as const).map((accion) => (
              <label
                key={accion}
                className="flex items-start gap-3 min-h-[44px] p-2 rounded-xl hover:bg-slate-50 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checklist[accion]}
                  onChange={() =>
                    setChecklist((prev) => ({ ...prev, [accion]: !prev[accion] }))
                  }
                  className="mt-0.5 h-5 w-5 accent-[#0E5A6B] rounded"
                />
                <span className="text-sm text-slate-700">{t(`ficha.${accion}`)}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button data-ayuda={ay("reportar.nuevo")}
              type="button"
              onClick={reiniciar}
              className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-200 text-slate-800 text-sm font-bold hover:bg-slate-50"
            >
              {t("reportar.nuevoReporte")}
            </button>
            <button data-ayuda={ay("reportar.volverMapa")}
              type="button"
              onClick={onVolverMapa}
              className="min-h-[48px] px-4 py-3 rounded-xl bg-[#0E5A6B] text-white text-sm font-bold hover:bg-[#0b4856]"
            >
              {t("reportar.volverMapa")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
