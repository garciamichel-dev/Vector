import {
  Crosshair,
  Layers,
  MapPin,
  Pause,
  Play,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import * as maplibregl from "maplibre-gl";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { AvisoMapa } from "../components/AvisoMapa";
import { FichaZona } from "../components/FichaZona";
import { NivelBadge, NivelIcon } from "../components/NivelBadge";
import {
  buildNasaGibsRainUrl,
  resolverFechaLluviaGibs,
  CAPAS_CONFIG,
  MAPA_CONFIG,
  type CapaId,
} from "../config/capas";
import { NIVELES_LEYENDA, SEMAFORO } from "../config/semaforo";
import { dataProvider } from "../data/DataProvider";
import type {
  FeatureCollection,
  GeoFeature,
  IndiceZona,
  Nivel,
  PuntoInfraestructura,
  ReportePublico,
  RiskProps,
} from "../data/types";
import { useI18n } from "../i18n";
import { useAyuda } from "../config/ayudas";
import {
  construirPasosLineaTiempo,
  formatearFechaMerida,
  formatearTiempoRelativo,
} from "../utils/fechas";
import {
  calcularBounds,
  encontrarZonaPorCoordenada,
  getCentroidePoligono,
} from "../utils/geo";

interface MapaPublicoPageProps {
  reportesPublicos: ReportePublico[];
  nuevoReporteToast: ReportePublico | null;
  focusZona?: { id: string; tipo: "municipio" | "colonia" } | null;
  onClearFocus?: () => void;
  onReportarEnZona: (zona: RiskProps, centro: [number, number]) => void;
}

export const MapaPublicoPage: React.FC<MapaPublicoPageProps> = ({
  reportesPublicos,
  nuevoReporteToast,
  focusZona,
  onClearFocus,
  onReportarEnZona,
}) => {
  const { idioma, t } = useI18n();
  const ay = useAyuda();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const layersBoxRef = useRef<HTMLDivElement | null>(null);
  const timelineBtnRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const isColoniasRef = useRef<boolean>(
    MAPA_CONFIG.zoomInicial >= MAPA_CONFIG.zoomCambioColonias
  );

  const [mapReady, setMapReady] = useState(false);

  const pasos = useMemo(
    () => construirPasosLineaTiempo(idioma, t("mapa.hoy")),
    [idioma, t]
  );
  const [pasoIdx, setPasoIdx] = useState(8); // "Hoy" es índice 8
  const [reproduciendo, setReproduciendo] = useState(false);

  const [zoomActual, setZoomActual] = useState<number>(MAPA_CONFIG.zoomInicial);
  const [municipios, setMunicipios] = useState<FeatureCollection<RiskProps> | null>(null);
  const [colonias, setColonias] = useState<FeatureCollection<RiskProps> | null>(null);
  /** Municipios cuyas colonias (AGEB) están cargadas: los que se ven en pantalla al acercar. */
  const [munsColonias, setMunsColonias] = useState<string[]>([MAPA_CONFIG.municipioPilotoId]);
  /** Colonia por seleccionar en cuanto se carguen las colonias de su municipio. */
  const [pendiente, setPendiente] = useState<string | null>(null);
  /** Punto de "Mi ubicación" cuya colonia se selecciona en cuanto se carguen sus colonias. */
  const [puntoPendiente, setPuntoPendiente] = useState<{ lat: number; lng: number } | null>(null);
  const [indiceColonias, setIndiceColonias] = useState<IndiceZona[]>([]);
  const [infraestructura, setInfraestructura] = useState<PuntoInfraestructura[]>([]);
  /** Día de lluvia NASA mostrado: undefined = buscando, null = no disponible. */
  const [fechaLluvia, setFechaLluvia] = useState<string | null | undefined>(undefined);
  const [cargandoDatos, setCargandoDatos] = useState(true);
  const [errorDatos, setErrorDatos] = useState<string | null>(null);

  const [zonaSeleccionada, setZonaSeleccionada] = useState<{
    props: RiskProps;
    centro: [number, number];
  } | null>(null);
  const [nivelFoco, setNivelFoco] = useState<Nivel | null>(null);
  const [avisoNivel, setAvisoNivel] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [busqueda, setBusqueda] = useState("");
  const [busquedaAbierta, setBusquedaAbierta] = useState(false);
  const [capasAbiertas, setCapasAbiertas] = useState(false);
  const [leyendaMovilAbierta, setLeyendaMovilAbierta] = useState(false);
  const [capasActivas, setCapasActivas] = useState<Record<CapaId, boolean>>({
    riesgo: true,
    reportes: true,
    infraestructura: false,
    lluvia: false,
  });

  const [miUbicacionMsg, setMiUbicacionMsg] = useState<{
    texto: string;
    nivel?: Nivel;
    irv?: number;
  } | null>(null);

  // Refs para etiquetas traducidas usadas dentro de popups de MapLibre
  const i18nPopupRef = useRef({ t, idioma });
  useEffect(() => {
    i18nPopupRef.current = { t, idioma };
  }, [t, idioma]);

  const pasoActual = pasos[pasoIdx] ?? pasos[8];
  const mostrandoColonias = zoomActual >= MAPA_CONFIG.zoomCambioColonias;

  const pasosHistoricos = useMemo(
    () => pasos.filter((p) => !p.esPronostico),
    [pasos]
  );
  const pasosPronostico = useMemo(
    () => pasos.filter((p) => p.esPronostico),
    [pasos]
  );

  // 1. Cargar municipios para la fecha seleccionada
  useEffect(() => {
    let activo = true;
    setCargandoDatos(true);
    setErrorDatos(null);

    dataProvider
      .getMunicipios(pasoActual.fechaIso)
      .then((munData) => {
        if (!activo) return;
        setMunicipios(munData);
        setZonaSeleccionada((prev) => {
          if (!prev || prev.props.tipo === "colonia") return prev;
          const actualizada = munData.features.find((f) => f.properties.id === prev.props.id);
          return actualizada
            ? {
                props: actualizada.properties,
                centro: getCentroidePoligono(actualizada.geometry.coordinates),
              }
            : prev;
        });
      })
      .catch((err) => {
        if (!activo) return;
        setErrorDatos(err instanceof Error ? err.message : t("app.errorGenerico"));
      })
      .finally(() => {
        if (activo) setCargandoDatos(false);
      });

    return () => {
      activo = false;
    };
  }, [pasoActual.fechaIso, reloadNonce, t]);

  // 1b. Cargar colonias (AGEB urbanas y rurales) de los municipios visibles
  const clavesMunsColonias = munsColonias.join(",");
  useEffect(() => {
    let activo = true;
    const ids = clavesMunsColonias ? clavesMunsColonias.split(",") : [];
    Promise.all(ids.map((id) => dataProvider.getColonias(id, pasoActual.fechaIso).catch(() => null)))
      .then((resultados) => {
        if (!activo) return;
        const features = resultados.flatMap((r) => r?.features ?? []);
        const colData: FeatureCollection<RiskProps> = { type: "FeatureCollection", features };
        setColonias(colData);
        setZonaSeleccionada((prev) => {
          if (!prev || prev.props.tipo !== "colonia") return prev;
          const actualizada = features.find((f) => f.properties.id === prev.props.id);
          return actualizada
            ? {
                props: actualizada.properties,
                centro: getCentroidePoligono(actualizada.geometry.coordinates),
              }
            : prev;
        });
      });
    return () => {
      activo = false;
    };
  }, [clavesMunsColonias, pasoActual.fechaIso, reloadNonce]);

  // 1c. Escuelas/clínicas e índice del buscador (una sola vez)
  useEffect(() => {
    dataProvider.getInfraestructura().then(setInfraestructura).catch(() => setInfraestructura([]));
    dataProvider.getIndiceColonias?.().then(setIndiceColonias).catch(() => setIndiceColonias([]));
  }, []);

  /** Agrega un municipio a los que tienen colonias cargadas (sin duplicar; máximo 16). */
  const asegurarColoniasDe = (municipioId: string) => {
    setMunsColonias((prev) =>
      prev.includes(municipioId) ? prev : [municipioId, ...prev].slice(0, 16)
    );
  };

  // Seleccionar la colonia pendiente en cuanto llegan sus datos
  useEffect(() => {
    if (!pendiente || !colonias) return;
    const feat = colonias.features.find((f) => f.properties.id === pendiente);
    if (feat) {
      setZonaSeleccionada({
        props: feat.properties,
        centro: getCentroidePoligono(feat.geometry.coordinates),
      });
      setPendiente(null);
    }
  }, [pendiente, colonias]);

  useEffect(() => {
    if (!puntoPendiente || !colonias) return;
    const col = encontrarZonaPorCoordenada(puntoPendiente.lat, puntoPendiente.lng, colonias);
    if (col) {
      setZonaSeleccionada({ props: col.properties, centro: getCentroidePoligono(col.geometry.coordinates) });
      setMiUbicacionMsg({ texto: col.properties.nombre, nivel: col.properties.nivel, irv: col.properties.irv });
      setPuntoPendiente(null);
    }
  }, [puntoPendiente, colonias]);

  // Cajas envolventes de cada municipio para saber cuáles se ven en pantalla
  const cajasMunicipios = useMemo(() => {
    return (municipios?.features ?? []).map((f) => {
      let w = 180, s2 = 90, e = -180, n = -90;
      for (const [x, y] of f.geometry.coordinates[0] ?? []) {
        if (x < w) w = x;
        if (x > e) e = x;
        if (y < s2) s2 = y;
        if (y > n) n = y;
      }
      return { id: f.properties.id, w, s: s2, e, n };
    });
  }, [municipios]);

  // Al acercar el mapa, cargar las colonias de los municipios visibles (los más cercanos al centro)
  useEffect(() => {
    const handler = (ev: Event) => {
      const d = (ev as CustomEvent<{ w: number; s: number; e: number; n: number; zoom: number }>).detail;
      if (!d || d.zoom < MAPA_CONFIG.zoomCambioColonias - 0.5) return;
      const cx = (d.w + d.e) / 2;
      const cy = (d.s + d.n) / 2;
      const visibles = cajasMunicipios
        .filter((b) => b.e >= d.w && b.w <= d.e && b.n >= d.s && b.s <= d.n)
        .map((b) => ({ id: b.id, dist: Math.hypot((b.w + b.e) / 2 - cx, (b.s + b.n) / 2 - cy) }))
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 12)
        .map((b) => b.id);
      if (!visibles.length) return;
      setMunsColonias((prev) => {
        const nuevos = [...visibles, ...prev.filter((id) => !visibles.includes(id))].slice(0, 16);
        return nuevos.join(",") === prev.join(",") ? prev : nuevos;
      });
    };
    window.addEventListener("vigivector-vista", handler);
    return () => window.removeEventListener("vigivector-vista", handler);
  }, [cajasMunicipios]);

  // 2. Animación automática de la línea de tiempo y desplazamiento suave al botón activo
  useEffect(() => {
    if (!reproduciendo) return;
    const timer = window.setInterval(() => {
      setPasoIdx((prev) => (prev >= pasos.length - 1 ? 0 : prev + 1));
    }, 1150);
    return () => window.clearInterval(timer);
  }, [reproduciendo, pasos.length]);

  useEffect(() => {
    // En "Hoy" o en el pronóstico, mostrar el final de la línea de tiempo (+7, +14 y +21 días completos)
    if (pasoIdx >= 8 && timelineScrollRef.current) {
      const el = timelineScrollRef.current;
      el.scrollTo({ left: el.scrollWidth, behavior: "smooth" });
      return;
    }
    const btn = timelineBtnRefs.current[pasoIdx];
    if (btn) {
      btn.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
  }, [pasoIdx]);

  // Cerrar menús flotantes al hacer clic fuera o presionar Escape
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchBoxRef.current && !searchBoxRef.current.contains(target)) {
        setBusquedaAbierta(false);
      }
      if (layersBoxRef.current && !layersBoxRef.current.contains(target)) {
        setCapasAbiertas(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setBusquedaAbierta(false);
        setCapasAbiertas(false);
        setLeyendaMovilAbierta(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // 3. Inicializar MapLibre GL JS (OpenFreeMap Liberty)
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = new maplibregl.Map({
      container,
      style: MAPA_CONFIG.baseStyleUrl,
      center: MAPA_CONFIG.centroMerida,
      zoom: MAPA_CONFIG.zoomInicial,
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
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    // En celular la atribución inicia contraída (botón "i") para no tapar el mapa
    map.once("load", () => {
      if (window.innerWidth < 768) {
        container.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      }
    });

    map.on("error", (ev) => {
      const msg = ev?.error?.message ?? String(ev?.error ?? "");
      if (msg) {
        console.warn("MapLibre notice:", msg);
      }
    });

    // Cambio inmediato al cruzar zoom >= 12 durante el desplazamiento, sin esperar a zoomend
    map.on("zoom", () => {
      const z = map.getZoom();
      const esCol = z >= MAPA_CONFIG.zoomCambioColonias;
      if (esCol !== isColoniasRef.current) {
        isColoniasRef.current = esCol;
        setZoomActual(z);
      }
    });

    map.on("zoomend", () => {
      const z = map.getZoom();
      isColoniasRef.current = z >= MAPA_CONFIG.zoomCambioColonias;
      setZoomActual(z);
    });

    // Avisar qué parte del mapa se ve (para cargar las colonias de esos municipios)
    map.on("moveend", () => {
      const b = map.getBounds();
      window.dispatchEvent(
        new CustomEvent("vigivector-vista", {
          detail: { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth(), zoom: map.getZoom() },
        })
      );
    });

    map.on("load", () => {
      // Fuente de lluvia satelital NASA GIBS (opcional)
      map.addSource("nasa-rain-source", {
        type: "raster",
        tiles: [buildNasaGibsRainUrl(pasoActual.fechaIso)],
        tileSize: 256,
        maxzoom: 6,
      });
      map.addLayer({
        id: "nasa-rain-layer",
        type: "raster",
        source: "nasa-rain-source",
        layout: { visibility: "none" },
        paint: { "raster-opacity": 0.7 },
      });

      // Fuente de polígonos de riesgo
      map.addSource("riesgo-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "riesgo-fill",
        type: "fill",
        source: "riesgo-source",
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
          "fill-opacity": 0.55,
          "fill-opacity-transition": { duration: 300 },
        },
      });

      // Capa adicional con pulso suave únicamente para zonas en alerta roja
      map.addLayer({
        id: "riesgo-rojo-pulse",
        type: "fill",
        source: "riesgo-source",
        filter: ["==", ["get", "nivel"], "rojo"],
        paint: {
          "fill-color": SEMAFORO.rojo.color,
          "fill-opacity": 0.16,
        },
      });

      // Brillo suave exterior en zonas rojas
      map.addLayer({
        id: "riesgo-rojo-glow",
        type: "line",
        source: "riesgo-source",
        filter: ["==", ["get", "nivel"], "rojo"],
        paint: {
          "line-color": SEMAFORO.rojo.color,
          "line-width": 6,
          "line-blur": 4,
          "line-opacity": 0.42,
        },
      });

      map.addLayer({
        id: "riesgo-line",
        type: "line",
        source: "riesgo-source",
        paint: {
          "line-color": [
            "match",
            ["get", "nivel"],
            "verde",
            SEMAFORO.verde.borderColor,
            "amarillo",
            SEMAFORO.amarillo.borderColor,
            "naranja",
            SEMAFORO.naranja.borderColor,
            "rojo",
            SEMAFORO.rojo.borderColor,
            "#475569",
          ],
          "line-width": [
            "case",
            ["==", ["get", "nivel"], "rojo"],
            2.4,
            1.6,
          ],
          "line-opacity-transition": { duration: 300 },
        },
      });

      // Resaltado de contorno para la zona seleccionada
      map.addLayer({
        id: "riesgo-selected-line",
        type: "line",
        source: "riesgo-source",
        filter: ["==", ["get", "id"], ""],
        paint: {
          "line-color": "#0E5A6B",
          "line-width": 3.4,
          "line-opacity": 0.95,
        },
      });

      map.addLayer({
        id: "riesgo-labels",
        type: "symbol",
        source: "riesgo-source",
        layout: {
          "text-field": ["get", "nombre"],
          "text-size": 11,
          "text-font": ["Noto Sans Regular"],
          "text-allow-overlap": false,
        },
        paint: {
          "text-color": "#0f172a",
          "text-halo-color": "#ffffff",
          "text-halo-width": 1.6,
        },
      });

      // Capa de reportes ciudadanos (ubicación aproximada ~100 m)
      map.addSource("reportes-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "reportes-halo",
        type: "circle",
        source: "reportes-source",
        filter: ["==", ["get", "es_nuevo"], true],
        paint: {
          "circle-radius": 18,
          "circle-color": "#0E5A6B",
          "circle-opacity": 0.28,
        },
      });

      map.addLayer({
        id: "reportes-dots",
        type: "circle",
        source: "reportes-source",
        paint: {
          "circle-radius": 7,
          "circle-color": [
            "match",
            ["get", "estado"],
            "atendido",
            SEMAFORO.verde.color,
            "rechazado_ia",
            "#94a3b8",
            "#0E5A6B",
          ],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#FFFFFF",
        },
      });

      // Capa de escuelas y clínicas
      map.addSource("infra-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "infra-dots",
        type: "circle",
        source: "infra-source",
        layout: { visibility: "none" },
        paint: {
          "circle-radius": 6.5,
          "circle-color": [
            "match",
            ["get", "tipo"],
            "clinica",
            "#0284c7",
            "#7c3aed",
          ],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#FFFFFF",
        },
      });

      // Cursores interactivos
      for (const layerId of ["riesgo-fill", "reportes-dots", "infra-dots"]) {
        map.on("mouseenter", layerId, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
        });
      }

      // Clic en puntos de reportes ciudadanos (~100 m)
      map.on("click", "reportes-dots", (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        if (!feat || feat.geometry.type !== "Point") return;
        const coords = feat.geometry.coordinates as [number, number];
        const props = feat.properties as Record<string, unknown>;
        const tipo = String(props.tipo ?? "otro");
        const estado = String(props.estado ?? "pendiente");
        const creadoEn = String(props.creado_en ?? "");
        const { t: translate, idioma: lang } = i18nPopupRef.current;

        const box = document.createElement("div");
        box.className = "p-1 text-xs text-slate-800 space-y-1 max-w-[220px]";

        const title = document.createElement("div");
        title.className = "font-bold text-slate-900";
        title.textContent = translate(`reportar.tipos.${tipo}`);
        box.appendChild(title);

        const statusEl = document.createElement("div");
        statusEl.className = "text-[11px] font-semibold text-[#0E5A6B]";
        statusEl.textContent = translate(`tablero.estados.${estado}`);
        box.appendChild(statusEl);

        if (creadoEn) {
          const dateEl = document.createElement("div");
          dateEl.className = "text-[11px] text-slate-500 font-mono";
          dateEl.textContent = `${formatearFechaMerida(creadoEn, lang)} · ${formatearTiempoRelativo(creadoEn, lang)}`;
          box.appendChild(dateEl);
        }

        const privEl = document.createElement("div");
        privEl.className = "text-[10px] text-slate-500 border-t border-slate-100 pt-1";
        privEl.textContent = translate("mapa.reporteAprox");
        box.appendChild(privEl);

        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ offset: 10, closeButton: true })
          .setLngLat(coords)
          .setDOMContent(box)
          .addTo(map);
      });

      // Clic en escuelas y clínicas
      map.on("click", "infra-dots", (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        if (!feat || feat.geometry.type !== "Point") return;
        const coords = feat.geometry.coordinates as [number, number];
        const props = feat.properties as Record<string, unknown>;
        const nombre = String(props.nombre ?? "");
        const tipo = String(props.tipo ?? "escuela");
        const colonia = String(props.coloniaNombre ?? "");
        const { t: translate } = i18nPopupRef.current;

        const box = document.createElement("div");
        box.className = "p-1 text-xs text-slate-800 space-y-0.5 max-w-[220px]";

        const badge = document.createElement("div");
        badge.className =
          tipo === "clinica"
            ? "text-[10px] font-bold uppercase tracking-wide text-sky-700"
            : "text-[10px] font-bold uppercase tracking-wide text-violet-700";
        badge.textContent =
          tipo === "clinica" ? translate("mapa.clinica") : translate("mapa.escuela");
        box.appendChild(badge);

        const title = document.createElement("div");
        title.className = "font-bold text-slate-900";
        title.textContent = nombre;
        box.appendChild(title);

        if (colonia) {
          const colEl = document.createElement("div");
          colEl.className = "text-[11px] text-slate-500";
          colEl.textContent = colonia;
          box.appendChild(colEl);
        }

        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ offset: 10, closeButton: true })
          .setLngLat(coords)
          .setDOMContent(box)
          .addTo(map);
      });

      // Clic en polígonos de riesgo (ignorar si se clicó un marcador encima)
      map.on("click", "riesgo-fill", (e: maplibregl.MapLayerMouseEvent) => {
        const hitOverlay = map.queryRenderedFeatures(e.point, {
          layers: ["reportes-dots", "infra-dots"].filter((l) => Boolean(map.getLayer(l))),
        });
        if (hitOverlay.length > 0) return;

        const feature = e.features?.[0];
        if (!feature) return;
        const propsRaw = feature.properties as Record<string, unknown>;
        const id = String(propsRaw.id ?? "");
        const geom = feature.geometry as unknown as GeoFeature["geometry"];
        const centro =
          geom?.type === "Polygon"
            ? getCentroidePoligono(geom.coordinates)
            : ([e.lngLat.lng, e.lngLat.lat] as [number, number]);

        window.dispatchEvent(
          new CustomEvent("vigivector-select-zone", {
            detail: { id, centro },
          })
        );
      });

      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Escuchar selección de zona desde el clic en MapLibre usando estado fresco
  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id: string; centro: [number, number] }>).detail;
      if (!detail) return;
      const pool = [
        ...(colonias?.features ?? []),
        ...(municipios?.features ?? []),
      ];
      const found = pool.find((f) => f.properties.id === detail.id);
      if (found) {
        setZonaSeleccionada({
          props: found.properties,
          centro: detail.centro,
        });
      }
    };
    window.addEventListener("vigivector-select-zone", handler);
    return () => window.removeEventListener("vigivector-select-zone", handler);
  }, [colonias, municipios]);

  // Resaltar borde de zona seleccionada en el mapa
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const map = mapRef.current;
    if (map.getLayer("riesgo-selected-line")) {
      map.setFilter("riesgo-selected-line", [
        "==",
        ["get", "id"],
        zonaSeleccionada?.props.id ?? "",
      ]);
    }
  }, [mapReady, zonaSeleccionada?.props.id]);

  // Pulso sutil para las zonas rojas respetando prefers-reduced-motion
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;

    let animId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const map = mapRef.current;
      if (map && map.getLayer("riesgo-rojo-pulse")) {
        const wave = (Math.sin(((now - start) / 1000) * 2.4) + 1) / 2;
        map.setPaintProperty("riesgo-rojo-pulse", "fill-opacity", 0.05 + wave * 0.22);
      }
      if (map && map.getLayer("riesgo-rojo-glow")) {
        const wave = (Math.sin(((now - start) / 1000) * 2.4) + 1) / 2;
        map.setPaintProperty("riesgo-rojo-glow", "line-opacity", 0.22 + wave * 0.35);
      }
      animId = requestAnimationFrame(tick);
    };
    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [mapReady]);

  // Escuelas y clínicas reales (OpenStreetMap) en su capa
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const src = mapRef.current.getSource("infra-source") as maplibregl.GeoJSONSource | undefined;
    src?.setData({
      type: "FeatureCollection",
      features: infraestructura.map((pt) => ({
        type: "Feature",
        properties: { id: pt.id, nombre: pt.nombre, tipo: pt.tipo, coloniaNombre: pt.coloniaNombre },
        geometry: { type: "Point", coordinates: [pt.lng, pt.lat] },
      })),
    } as unknown as Parameters<maplibregl.GeoJSONSource["setData"]>[0]);
  }, [mapReady, infraestructura]);

  // Sincronizar polígonos activos (municipios o colonias según zoom)
  const coleccionActiva = mostrandoColonias ? colonias : municipios;

  useEffect(() => {
    if (!mapReady || !mapRef.current || !coleccionActiva) return;
    const src = mapRef.current.getSource("riesgo-source") as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData(coleccionActiva as unknown as Parameters<maplibregl.GeoJSONSource["setData"]>[0]);
    }
  }, [mapReady, coleccionActiva]);

  // Sincronizar reportes públicos en tiempo real
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const src = mapRef.current.getSource("reportes-source") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (!src) return;
    const features = reportesPublicos.map((r) => ({
      type: "Feature" as const,
      properties: {
        id: r.id,
        tipo: r.tipo,
        estado: r.estado,
        creado_en: r.creado_en,
        es_nuevo: Boolean(r.es_nuevo),
      },
      geometry: {
        type: "Point" as const,
        coordinates: [r.lng_publica, r.lat_publica],
      },
    }));
    src.setData({ type: "FeatureCollection", features });
  }, [mapReady, reportesPublicos]);

  // Visibilidad de capas
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const map = mapRef.current;
    const vis = (activo: boolean) => (activo ? "visible" : "none");
    if (map.getLayer("riesgo-fill")) {
      map.setLayoutProperty("riesgo-fill", "visibility", vis(capasActivas.riesgo));
      map.setLayoutProperty("riesgo-rojo-pulse", "visibility", vis(capasActivas.riesgo));
      map.setLayoutProperty("riesgo-rojo-glow", "visibility", vis(capasActivas.riesgo));
      map.setLayoutProperty("riesgo-line", "visibility", vis(capasActivas.riesgo));
      map.setLayoutProperty("riesgo-selected-line", "visibility", vis(capasActivas.riesgo));
      map.setLayoutProperty("riesgo-labels", "visibility", vis(capasActivas.riesgo));
    }
    if (map.getLayer("reportes-dots")) {
      map.setLayoutProperty("reportes-dots", "visibility", vis(capasActivas.reportes));
      map.setLayoutProperty("reportes-halo", "visibility", vis(capasActivas.reportes));
    }
    if (map.getLayer("infra-dots")) {
      map.setLayoutProperty("infra-dots", "visibility", vis(capasActivas.infraestructura));
    }
    if (map.getLayer("nasa-rain-layer")) {
      map.setLayoutProperty("nasa-rain-layer", "visibility", vis(capasActivas.lluvia));
      // La lluvia se dibuja encima del semáforo (las zonas sin lluvia son transparentes) y debajo de los puntos
      if (capasActivas.lluvia && map.getLayer("reportes-dots")) {
        map.moveLayer("nasa-rain-layer", "reportes-dots");
      }
    }
  }, [mapReady, capasActivas]);

  // Actualizar tiles de lluvia NASA GIBS con el día disponible más cercano a la fecha de la línea de tiempo
  useEffect(() => {
    if (!mapReady || !mapRef.current || !capasActivas.lluvia) return;
    let activo = true;
    setFechaLluvia(undefined);
    resolverFechaLluviaGibs(pasoActual.fechaIso).then((fecha) => {
      if (!activo || !mapRef.current) return;
      setFechaLluvia(fecha);
      if (!fecha) return;
      const src = mapRef.current.getSource("nasa-rain-source") as
        | (maplibregl.RasterTileSource & { setTiles?: (tiles: string[]) => void })
        | undefined;
      src?.setTiles?.([buildNasaGibsRainUrl(fecha)]);
    });
    return () => {
      activo = false;
    };
  }, [mapReady, capasActivas.lluvia, pasoActual.fechaIso]);

  // Enfocar zona si viene desde "Ver en mapa" del Tablero Municipal
  useEffect(() => {
    if (!focusZona || !mapReady || !mapRef.current) return;
    const pool =
      focusZona.tipo === "colonia" ? colonias?.features : municipios?.features;
    const target = pool?.find((f) => f.properties.id === focusZona.id);
    if (!target) {
      // Colonia de otro municipio: cargar sus colonias y reintentar cuando lleguen
      if (focusZona.tipo === "colonia") asegurarColoniasDe(focusZona.id.slice(0, 5));
      return;
    }
    const centro = getCentroidePoligono(target.geometry.coordinates);
    mapRef.current.flyTo({
      center: centro,
      zoom: focusZona.tipo === "colonia" ? MAPA_CONFIG.zoomColonia : 10.6,
      duration: 900,
    });
    setZonaSeleccionada({ props: target.properties, centro });
    onClearFocus?.();
  }, [focusZona, mapReady, colonias, municipios, onClearFocus]);

  // Contadores de resumen superior (municipios o colonias según escala visible)
  const resumen = useMemo(() => {
    const feats = coleccionActiva?.features ?? [];
    return {
      rojo: feats.filter((f) => f.properties.nivel === "rojo").length,
      naranja: feats.filter((f) => f.properties.nivel === "naranja").length,
      amarillo: feats.filter((f) => f.properties.nivel === "amarillo").length,
      tipoLabel: mostrandoColonias ? t("mapa.tipoColonias") : t("mapa.tipoMunicipios"),
    };
  }, [coleccionActiva, mostrandoColonias, t]);

  const enfocarNivel = (nivel: Nivel) => {
    setNivelFoco(nivel);
    setAvisoNivel(null);
    const feats = (coleccionActiva?.features ?? []).filter(
      (f) => f.properties.nivel === nivel
    );
    if (feats.length === 0 || !mapRef.current) {
      setAvisoNivel(
        t("mapa.sinZonasNivel", { nivel: t(SEMAFORO[nivel].shortLabelKey).toLowerCase() })
      );
      window.setTimeout(() => setAvisoNivel(null), 3200);
      return;
    }
    if (feats.length === 1) {
      const centro = getCentroidePoligono(feats[0].geometry.coordinates);
      mapRef.current.flyTo({
        center: centro,
        zoom: feats[0].properties.tipo === "colonia" ? MAPA_CONFIG.zoomColonia : 10.5,
        duration: 750,
      });
      setZonaSeleccionada({ props: feats[0].properties, centro });
      return;
    }
    const bounds = calcularBounds(feats);
    if (bounds) {
      // Mantener la escala actual (si estamos en municipios, no rebasar zoom 12 al encuadrar)
      mapRef.current.fitBounds(bounds, {
        padding: 80,
        maxZoom: mostrandoColonias ? 13.5 : 10.6,
        duration: 750,
      });
    }
  };

  // Alternar manualmente entre vista de municipios y vista detallada de colonias de Mérida
  const alternarEscala = () => {
    if (!mapRef.current) return;
    setNivelFoco(null);
    const centroActual = mapRef.current.getCenter();
    const centro: [number, number] = [centroActual.lng, centroActual.lat];
    if (mostrandoColonias) {
      mapRef.current.flyTo({ center: centro, zoom: MAPA_CONFIG.zoomInicial, duration: 850 });
    } else {
      // Acercar a la zona en pantalla (o a la zona seleccionada, si hay una)
      mapRef.current.flyTo({
        center: zonaSeleccionada?.centro ?? centro,
        zoom: 12.6,
        duration: 850,
      });
    }
  };

  // Buscador de colonias y municipios
  const normalizar = (txt: string) =>
    txt.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  const resultadosBusqueda = useMemo(() => {
    const q = normalizar(busqueda.trim());
    if (!q) return [];
    const todos = [
      ...(municipios?.features ?? []),
      ...(colonias?.features ?? []),
    ];
    return todos.filter((f) => normalizar(f.properties.nombre).includes(q)).slice(0, 8);
  }, [busqueda, colonias, municipios]);

  /** Colonias de toda la región que coinciden con la búsqueda pero aún no están cargadas. */
  const resultadosIndice = useMemo(() => {
    const q = normalizar(busqueda.trim());
    if (q.length < 3) return [];
    const cargadas = new Set((colonias?.features ?? []).map((f) => f.properties.id));
    const nombreMun = new Map((municipios?.features ?? []).map((f) => [f.properties.id, f.properties.nombre]));
    return indiceColonias
      .filter((z) => !cargadas.has(z.id) && normalizar(z.nombre).includes(q))
      .slice(0, Math.max(0, 8 - resultadosBusqueda.length))
      .map((z) => ({ ...z, municipioNombre: nombreMun.get(z.municipio_id) ?? "" }));
  }, [busqueda, indiceColonias, colonias, municipios, resultadosBusqueda.length]);

  const seleccionarDelIndice = (z: IndiceZona) => {
    asegurarColoniasDe(z.municipio_id);
    setPendiente(z.id);
    mapRef.current?.flyTo({ center: [z.lng, z.lat], zoom: MAPA_CONFIG.zoomColonia, duration: 850 });
    setBusqueda("");
    setBusquedaAbierta(false);
  };

  const seleccionarResultado = (feat: GeoFeature<RiskProps>) => {
    const centro = getCentroidePoligono(feat.geometry.coordinates);
    mapRef.current?.flyTo({
      center: centro,
      zoom: feat.properties.tipo === "colonia" ? MAPA_CONFIG.zoomColonia : 10.6,
      duration: 850,
    });
    setZonaSeleccionada({ props: feat.properties, centro });
    setBusqueda("");
    setBusquedaAbierta(false);
  };

  // Botón Mi ubicación
  const manejarMiUbicacion = () => {
    if (!navigator.geolocation) {
      setMiUbicacionMsg({ texto: t("mapa.miUbicacionError") });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (mapRef.current) {
          if (userMarkerRef.current) {
            userMarkerRef.current.setLngLat([longitude, latitude]);
          } else {
            userMarkerRef.current = new maplibregl.Marker({ color: "#0E5A6B" })
              .setLngLat([longitude, latitude])
              .addTo(mapRef.current);
          }
          mapRef.current.flyTo({ center: [longitude, latitude], zoom: 13.2, duration: 900 });
        }

        const enColonia = colonias
          ? encontrarZonaPorCoordenada(latitude, longitude, colonias)
          : null;
        const enMunicipio = municipios
          ? encontrarZonaPorCoordenada(latitude, longitude, municipios)
          : null;
        // Si las colonias de ese municipio aún no están cargadas, se cargan y se selecciona después
        if (!enColonia && enMunicipio) {
          asegurarColoniasDe(enMunicipio.properties.id);
          setPuntoPendiente({ lat: latitude, lng: longitude });
        }
        const encontrada = enColonia ?? enMunicipio;

        if (encontrada) {
          const centro = getCentroidePoligono(encontrada.geometry.coordinates);
          setZonaSeleccionada({ props: encontrada.properties, centro });
          setMiUbicacionMsg({
            texto: `${encontrada.properties.nombre}`,
            nivel: encontrada.properties.nivel,
            irv: encontrada.properties.irv,
          });
        } else {
          setMiUbicacionMsg({ texto: t("mapa.miUbicacionFuera") });
        }
      },
      () => {
        setMiUbicacionMsg({ texto: t("mapa.miUbicacionError") });
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const toggleCapa = (id: CapaId) => {
    setCapasActivas((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="relative flex-1 w-full h-full min-h-[420px] overflow-hidden bg-slate-100">
      {/* Contenedor MapLibre */}
      <div ref={mapContainerRef} className="vigi-mapa absolute inset-0 w-full h-full" />

      {/* Controles flotantes superiores */}
      <div className="absolute top-2.5 left-2.5 right-2.5 sm:top-3 sm:left-3 sm:right-3 z-20 flex flex-col gap-2 pointer-events-none">
        <AvisoMapa />
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-2">
          {/* Buscador */}
          <div ref={searchBoxRef} className="relative pointer-events-auto flex-1 min-w-[160px] sm:flex-none sm:w-72">
            <div className="flex items-center bg-white rounded-xl border border-slate-300 shadow-md px-3 min-h-[44px]">
              <Search className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
              <input
                type="text"
                value={busqueda}
                aria-label={t("mapa.buscarPlaceholder")}
                onFocus={() => setBusquedaAbierta(true)}
                onChange={(e) => {
                  setBusqueda(e.target.value);
                  setBusquedaAbierta(true);
                }}
                placeholder={t("mapa.buscarPlaceholder")}
                className="w-full px-2.5 py-2 text-sm bg-transparent text-slate-900 placeholder:text-slate-500 focus:outline-none"
              />
              {busqueda && (
                <button data-ayuda={ay("mapa.borrarBusqueda")}
                  type="button"
                  onClick={() => {
                    setBusqueda("");
                    setBusquedaAbierta(false);
                  }}
                  className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-xl"
                  aria-label={t("app.cerrar")}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {busquedaAbierta && busqueda.trim().length > 0 && (
              <div className="mt-1.5 bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden max-h-64 overflow-y-auto">
                {resultadosBusqueda.length === 0 && resultadosIndice.length === 0 ? (
                  <div className="px-4 py-3 text-xs font-medium text-slate-600">
                    {t("mapa.sinResultados")}
                  </div>
                ) : (
                  resultadosBusqueda.map((feat) => (
                    <button data-ayuda={ay("mapa.resultado")}
                      key={feat.properties.id}
                      type="button"
                      onClick={() => seleccionarResultado(feat)}
                      className="w-full min-h-[48px] px-3.5 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-50 border-b border-slate-100 last:border-0"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {feat.properties.nombre}
                        </div>
                        <div className="text-xs text-slate-600">
                          {feat.properties.tipo === "colonia"
                            ? t("mapa.subtipoColonia")
                            : t("mapa.subtipoMunicipio")}
                        </div>
                      </div>
                      <NivelBadge
                        nivel={feat.properties.nivel}
                        size="sm"
                        short
                        irv={feat.properties.irv}
                      />
                    </button>
                  ))
                )}
                {resultadosIndice.map((z) => (
                  <button data-ayuda={ay("mapa.resultado")}
                    key={z.id}
                    type="button"
                    onClick={() => seleccionarDelIndice(z)}
                    className="w-full min-h-[48px] px-3.5 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-50 border-b border-slate-100 last:border-0"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">{z.nombre}</div>
                      <div className="text-xs text-slate-600">
                        {t("mapa.subtipoColonia")}
                        {z.municipioNombre ? ` · ${z.municipioNombre}` : ""}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Botón Mi ubicación */}
            <button data-ayuda={ay("mapa.miUbicacion")}
              type="button"
              onClick={manejarMiUbicacion}
              aria-label={t("mapa.miUbicacion")}
              className="pointer-events-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl bg-white border border-slate-300 shadow-md text-xs font-bold text-[#0E5A6B] hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Crosshair className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t("mapa.miUbicacion")}</span>
            </button>

            {/* Selector de capas */}
            <div ref={layersBoxRef} className="relative pointer-events-auto">
              <button data-ayuda={ay("mapa.capas")}
                type="button"
                onClick={() => setCapasAbiertas((v) => !v)}
                aria-label={t("mapa.capas")}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl bg-white border border-slate-300 shadow-md text-xs font-bold text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap"
                aria-expanded={capasAbiertas}
              >
                <Layers className="w-4 h-4 text-[#0E5A6B] shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">{t("mapa.capas")}</span>
              </button>

              {capasAbiertas && (
                <div className="absolute right-0 top-12 w-72 max-w-[calc(100vw-1.5rem)] bg-white rounded-2xl border border-slate-200 shadow-xl p-3.5 z-30 space-y-1.5">
                  {CAPAS_CONFIG.map((capa) => (
                    <label
                      key={capa.id}
                      className="flex items-center gap-3 min-h-[44px] p-2 rounded-xl hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={capasActivas[capa.id]}
                        onChange={() => toggleCapa(capa.id)}
                        className="h-5 w-5 accent-[#0E5A6B] rounded shrink-0"
                      />
                      <div className="text-xs">
                        <div className="font-semibold text-slate-900">{t(capa.labelKey)}</div>
                        <div className="text-slate-600 leading-snug">{t(capa.descKey)}</div>
                        {capa.id === "lluvia" && capasActivas.lluvia && (
                          <div className="text-[11px] font-semibold text-[#0E5A6B] mt-0.5">
                            {fechaLluvia === undefined
                              ? t("capas.lluviaBuscando")
                              : fechaLluvia === null
                                ? t("capas.lluviaNoDisponible")
                                : t("capas.lluviaFecha", { fecha: fechaLluvia })}
                          </div>
                        )}
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Chips interactivos de resumen de alerta / precaución / vigilancia + conmutador de escala */}
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 pointer-events-auto">
          {cargandoDatos && !coleccionActiva ? (
            <>
              <div className="h-[44px] sm:h-[38px] w-40 rounded-xl bg-white/90 border border-slate-200 animate-pulse shrink-0" />
              <div className="h-[44px] sm:h-[38px] w-32 rounded-xl bg-white/90 border border-slate-200 animate-pulse shrink-0" />
              <div className="h-[44px] sm:h-[38px] w-32 rounded-xl bg-white/90 border border-slate-200 animate-pulse shrink-0" />
            </>
          ) : (
            <>
              <button data-ayuda={ay("mapa.nivelRojo")}
                type="button"
                onClick={() => enfocarNivel("rojo")}
                className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl backdrop-blur-xs border shadow-md text-xs font-extrabold transition-all whitespace-nowrap shrink-0 ${
                  resumen.rojo > 0
                    ? "bg-[#FDECEF] text-[#7A0D1C] border-[#D7263D] vigi-pulse-red hover:bg-[#fbd7de]"
                    : "bg-white/95 text-[#8E1222] border-[#D7263D]/40 hover:bg-[#FDECEF]"
                } ${nivelFoco === "rojo" ? "ring-2 ring-[#D7263D]/45" : ""}`}
              >
                <NivelIcon nivel="rojo" className="w-4 h-4 text-[#D7263D] shrink-0" />
                <span className="tabular-nums">
                  {t("mapa.resumenAlerta", {
                    count: resumen.rojo,
                    tipo: resumen.tipoLabel,
                  })}
                </span>
              </button>

              <button data-ayuda={ay("mapa.nivelNaranja")}
                type="button"
                onClick={() => enfocarNivel("naranja")}
                className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl bg-white/95 backdrop-blur-xs border shadow-sm text-xs font-bold text-[#7C3503] hover:bg-[#FFF1E6] transition-all whitespace-nowrap shrink-0 ${
                  nivelFoco === "naranja"
                    ? "border-[#F07C1E] ring-2 ring-[#F07C1E]/35"
                    : "border-[#F07C1E]/50"
                }`}
              >
                <NivelIcon nivel="naranja" className="w-3.5 h-3.5 text-[#D9640A] shrink-0" />
                <span className="tabular-nums">
                  {t("mapa.resumenPrecaucion", { count: resumen.naranja })}
                </span>
              </button>

              <button data-ayuda={ay("mapa.nivelAmarillo")}
                type="button"
                onClick={() => enfocarNivel("amarillo")}
                className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl bg-white/95 backdrop-blur-xs border shadow-sm text-xs font-bold text-[#664B02] hover:bg-[#FEF9E3] transition-all whitespace-nowrap shrink-0 ${
                  nivelFoco === "amarillo"
                    ? "border-[#D9A711] ring-2 ring-[#F2C230]/40"
                    : "border-[#D9A711]/55"
                }`}
              >
                <NivelIcon nivel="amarillo" className="w-3.5 h-3.5 text-[#8F6C05] shrink-0" />
                <span className="tabular-nums">
                  {t("mapa.resumenVigilancia", { count: resumen.amarillo })}
                </span>
              </button>
            </>
          )}

          <button data-ayuda={ay(mostrandoColonias ? "mapa.escalaMunicipios" : "mapa.escalaColonias")}
            type="button"
            onClick={alternarEscala}
            className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] text-xs font-semibold text-[#0E5A6B] bg-white/95 hover:bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-300 shadow-2xs transition-colors whitespace-nowrap shrink-0"
            aria-label={mostrandoColonias ? t("mapa.cambiarAMunicipios") : t("mapa.cambiarAColonias")}
          >
            {mostrandoColonias ? (
              <ZoomOut className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ZoomIn className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {mostrandoColonias ? t("mapa.vistaColonias") : t("mapa.vistaMunicipios")}
            </span>
            <span className="sm:hidden">
              {mostrandoColonias ? t("mapa.cambiarAMunicipios") : t("mapa.cambiarAColonias")}
            </span>
          </button>
        </div>

        {/* Aviso si no hay zonas en el nivel clicado */}
        {avisoNivel && (
          <div
            role="status"
            className="pointer-events-auto self-start bg-white rounded-xl border border-slate-300 shadow-md px-3.5 py-2 text-xs font-semibold text-slate-800"
          >
            {avisoNivel}
          </div>
        )}

        {/* Banner de resultado Mi ubicación */}
        {miUbicacionMsg && (
          <div className="pointer-events-auto self-start bg-white rounded-xl border border-slate-300 shadow-lg px-3.5 py-2.5 flex items-center gap-3 max-w-sm">
            <MapPin className="w-4 h-4 text-[#0E5A6B] shrink-0" aria-hidden="true" />
            <div className="text-xs min-w-0">
              <div className="font-semibold text-slate-900">{t("mapa.miUbicacionTitulo")}</div>
              <div className="text-slate-700 mt-0.5">{miUbicacionMsg.texto}</div>
              {miUbicacionMsg.nivel && (
                <div className="mt-1">
                  <NivelBadge nivel={miUbicacionMsg.nivel} size="sm" irv={miUbicacionMsg.irv} />
                </div>
              )}
            </div>
            <button data-ayuda={ay("general.cerrarMensaje")}
              type="button"
              onClick={() => setMiUbicacionMsg(null)}
              className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl"
              aria-label={t("app.cerrar")}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Toast breve al recibir reporte ciudadano en tiempo real */}
        {nuevoReporteToast && (
          <div
            role="status"
            className="pointer-events-auto self-start bg-[#0E5A6B] text-white rounded-xl shadow-lg px-3.5 py-2 flex items-center gap-2 text-xs font-semibold"
          >
            <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t("mapa.reporteNuevo")}</span>
          </div>
        )}

        {/* Estado de carga o error de red con botón reintentar */}
        {cargandoDatos && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto self-start bg-white/95 backdrop-blur-xs rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-md inline-flex items-center gap-2"
          >
            <span className="w-3.5 h-3.5 rounded-full border-2 border-[#0E5A6B] border-t-transparent animate-spin shrink-0" />
            <span>{t("mapa.cargandoMapa")}</span>
          </div>
        )}

        {errorDatos && (
          <div
            role="alert"
            className="pointer-events-auto self-start bg-rose-50 border border-rose-300 text-rose-900 rounded-xl px-3.5 py-2 text-xs font-semibold shadow-md flex items-center gap-3"
          >
            <span>{errorDatos}</span>
            <button data-ayuda={ay("barra.reintentarDatos")}
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="min-h-[36px] px-3 py-1 rounded-lg bg-[#D7263D] text-white text-xs font-bold hover:bg-[#b51d31] shrink-0"
            >
              {t("app.reintentar")}
            </button>
          </div>
        )}
      </div>

      {/* Leyenda fija y compacta (escritorio siempre expandida; móvil compacta con expansión opcional) */}
      <div className="hidden sm:block absolute left-3 bottom-32 z-20 bg-white/95 backdrop-blur-xs rounded-xl border border-slate-300 shadow-md p-2.5">
        <div className="text-[11px] font-bold text-slate-800">
          {t("semaforo.leyendaTitulo")}
        </div>
        <div className="text-[10px] text-slate-600 mb-1.5">
          {pasoActual.esPronostico ? t("semaforo.significadoHorizonte") : t("semaforo.significadoMes")}
        </div>
        <div className="space-y-1">
          {NIVELES_LEYENDA.map((nivel) => {
            const cfg = SEMAFORO[nivel];
            return (
              <div key={nivel} className="flex items-center gap-2 text-[11px] text-slate-800">
                <span
                  className="w-3.5 h-3.5 rounded-sm border shrink-0"
                  style={{
                    backgroundColor: `${cfg.color}8C`,
                    borderColor: cfg.borderColor,
                  }}
                />
                <NivelIcon nivel={nivel} className="w-3 h-3 shrink-0" />
                <span className="font-medium whitespace-nowrap">{t(cfg.shortLabelKey)}</span>
                <span className="font-mono text-[10px] text-slate-600 ml-auto pl-2 tabular-nums">
                  {cfg.min}–{cfg.max}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Leyenda compacta fija en móvil */}
      <div className="sm:hidden absolute left-2.5 bottom-[108px] z-20">
        {leyendaMovilAbierta ? (
          <div className="bg-white/95 backdrop-blur-xs rounded-xl border border-slate-300 shadow-md p-3 w-56">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold text-slate-800">
                {t("semaforo.leyendaTitulo")}
                <span className="block text-[10px] font-normal text-slate-600">
                  {pasoActual.esPronostico ? t("semaforo.significadoHorizonte") : t("semaforo.significadoMes")}
                </span>
              </span>
              <button data-ayuda={ay("general.cerrar")}
                type="button"
                onClick={() => setLeyendaMovilAbierta(false)}
                className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-xl"
                aria-label={t("app.cerrar")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              {NIVELES_LEYENDA.map((nivel) => {
                const cfg = SEMAFORO[nivel];
                return (
                  <div key={nivel} className="flex items-center gap-1.5 text-xs text-slate-800">
                    <span
                      className="w-3 h-3 rounded-sm border shrink-0"
                      style={{
                        backgroundColor: `${cfg.color}8C`,
                        borderColor: cfg.borderColor,
                      }}
                    />
                    <NivelIcon nivel={nivel} className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-medium truncate">{t(cfg.shortLabelKey)}</span>
                    <span className="font-mono text-[11px] text-slate-600 ml-auto tabular-nums">
                      {cfg.min}–{cfg.max}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <button data-ayuda={ay("mapa.leyenda")}
            type="button"
            onClick={() => setLeyendaMovilAbierta(true)}
            className="min-h-[44px] bg-white/95 backdrop-blur-xs rounded-xl border border-slate-300 shadow-md px-3 py-2 flex items-center gap-1.5 text-xs font-bold text-slate-800"
            aria-label={t("semaforo.leyendaTitulo")}
          >
            {NIVELES_LEYENDA.map((nivel) => (
              <span
                key={nivel}
                className="w-2.5 h-2.5 rounded-xs border shrink-0"
                style={{
                  backgroundColor: `${SEMAFORO[nivel].color}B3`,
                  borderColor: SEMAFORO[nivel].borderColor,
                }}
              />
            ))}
            <span>{t("semaforo.leyendaTitulo")}</span>
          </button>
        )}
      </div>

      {/* Línea de tiempo inferior: 8 semanas pasadas, Hoy, +7, +14, +21 días */}
      <div
        className={`absolute bottom-2 left-2 right-2 sm:left-3 sm:right-3 ${
          zonaSeleccionada ? "lg:right-[424px]" : ""
        } z-20 pointer-events-none flex flex-col gap-1.5`}
      >
        <div className="pointer-events-auto bg-white/95 backdrop-blur-md rounded-2xl border border-slate-300 shadow-lg p-2 flex flex-col gap-1.5">
          {/* Barra superior de estado del corte temporal */}
          <div className="flex items-center justify-between gap-2 px-1 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-slate-900 truncate">
                {pasoActual.etiquetaCompleta}
              </span>
              {pasoActual.esPronostico ? (
                <span className="px-2 py-0.5 rounded-md border border-dashed border-amber-500 bg-amber-50 text-[11px] font-bold text-amber-950 shrink-0">
                  {t("mapa.pronostico")}
                </span>
              ) : pasoActual.esHoy ? (
                <span className="px-2 py-0.5 rounded-md bg-[#0E5A6B]/10 text-[11px] font-bold text-[#0E5A6B] shrink-0">
                  {t("mapa.hoy")}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-semibold text-slate-700 shrink-0">
                  {t("mapa.historico")}
                </span>
              )}
            </div>
            <span className="hidden sm:inline text-[11px] font-mono text-slate-600 shrink-0 tabular-nums">
              {pasoActual.fechaIso}
            </span>
          </div>

          {/* Controles de reproducción + pasos históricos y bloque tramado de pronóstico */}
          <div className="flex items-center gap-2">
            <button data-ayuda={ay(reproduciendo ? "mapa.pausar" : "mapa.reproducir")}
              type="button"
              onClick={() => setReproduciendo((v) => !v)}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-[#0E5A6B] text-white flex items-center justify-center hover:bg-[#0b4856] transition-colors shrink-0"
              aria-label={reproduciendo ? t("mapa.pausar") : t("mapa.reproducir")}
            >
              {reproduciendo ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>

            <div ref={timelineScrollRef} className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 flex-1">
              {pasosHistoricos.map((paso) => {
                const activo = paso.indice === pasoIdx;
                return (
                  <button data-ayuda={ay("mapa.semana")}
                    key={paso.fechaIso}
                    ref={(el) => {
                      timelineBtnRefs.current[paso.indice] = el;
                    }}
                    type="button"
                    onClick={() => {
                      setReproduciendo(false);
                      setPasoIdx(paso.indice);
                    }}
                    className={`min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border ${
                      activo
                        ? "bg-[#0E5A6B] text-white border-[#0E5A6B] shadow-xs"
                        : paso.esHoy
                          ? "bg-[#0E5A6B]/10 text-[#0E5A6B] border-[#0E5A6B]/40 hover:bg-[#0E5A6B]/15"
                          : "bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    {paso.etiquetaCorta}
                  </button>
                );
              })}

              {/* Bloque visualmente distinguido para el pronóstico (+7, +14, +21 días) */}
              <div
                className="flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-xl border border-dashed border-amber-500 shrink-0"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(-45deg, rgba(242, 194, 48, 0.16), rgba(242, 194, 48, 0.16) 6px, rgba(255, 255, 255, 0.8) 6px, rgba(255, 255, 255, 0.8) 12px)",
                }}
                aria-label={t("mapa.pronostico")}
              >
                <span className="hidden sm:inline text-[11px] font-bold uppercase tracking-wide text-amber-950 px-1 select-none">
                  {t("mapa.pronostico")}
                </span>
                {pasosPronostico.map((paso) => {
                  const activo = paso.indice === pasoIdx;
                  return (
                    <button data-ayuda={ay("mapa.semana")}
                      key={paso.fechaIso}
                      ref={(el) => {
                        timelineBtnRefs.current[paso.indice] = el;
                      }}
                      type="button"
                      onClick={() => {
                        setReproduciendo(false);
                        setPasoIdx(paso.indice);
                      }}
                      className={`min-h-[44px] sm:min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors border ${
                        activo
                          ? "bg-[#D9640A] text-white border-[#8C3F04] shadow-xs"
                          : "bg-white/95 text-amber-950 border-dashed border-amber-500 hover:bg-amber-50"
                      }`}
                    >
                      {paso.etiquetaCorta}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* El aviso legal y la versión en celular están en el panel "Fuentes de datos" y en Conóceme */}
      </div>

      {/* Ficha de zona */}
      {zonaSeleccionada && (
        <FichaZona
          zona={zonaSeleccionada.props}
          centroZona={zonaSeleccionada.centro}
          fechaActivaLabel={pasoActual.etiquetaCompleta}
          esPronosticoActivo={pasoActual.esPronostico}
          onClose={() => setZonaSeleccionada(null)}
          onReportarAqui={onReportarEnZona}
        />
      )}
    </div>
  );
};
