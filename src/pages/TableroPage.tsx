import {
  ArrowDownUp,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  MapPin,
  Navigation,
  Route,
  Shield,
  Sparkles,
  Upload,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import * as maplibregl from "maplibre-gl";
import React, { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { AuthGate } from "../components/AuthGate";
import { NivelBadge } from "../components/NivelBadge";
import { MAPA_CONFIG } from "../config/capas";
import { dataProvider } from "../data/DataProvider";
import type {
  BrigadaCarga,
  BrigadaRegistro,
  EstadoReporte,
  GeoFeature,
  Meta,
  ReporteCiudadano,
  RiskProps,
  RolUsuario,
  UsuarioPerfil,
} from "../data/types";
import type { AuthState } from "../hooks/useAuth";
import { useI18n } from "../i18n";
import {
  actualizarEstadoReporte,
  actualizarRolUsuario,
  guardarCargaBrigadas,
  listarCargasBrigadas,
  listarUsuarios,
  suscribirReportesCompletos,
} from "../services/reportes";
import { formatearFechaMerida, getHoyMeridaIso } from "../utils/fechas";
import { getCentroidePoligono } from "../utils/geo";
import { HistoricoPanel } from "../components/HistoricoPanel";
import { AccionesBrigada } from "../components/tablero/AccionesBrigada";
import { CompararMunicipios } from "../components/tablero/CompararMunicipios";
import { ListaBoletines, MisAvisos } from "../components/tablero/MisAvisos";
import { AsignarMunicipios, EditorPublicacion } from "../components/tablero/Publicacion";
import { asignarMunicipios } from "../services/gestion";
import { escucharPushEnPrimerPlano } from "../services/push";
import { exportarRutaBrigadaPdf } from "../utils/pdf";
import {
  optimizarRutaBrigadas,
  PUNTOS_SALIDA_MERIDA,
  type PuntoSalidaBrigada,
} from "../utils/rutas";

const ESTADOS_TABLERO: Record<string, string> = { "04": "Campeche", "23": "Quintana Roo", "31": "Yucatán" };

interface TableroPageProps {
  authState: AuthState;
  meta: Meta | null;
  onVerEnMapa: (id: string, tipo: "municipio" | "colonia") => void;
}

type TabTablero = "rutas" | "bandeja" | "brigadas" | "comparar" | "historico" | "boletines" | "avisos" | "equipo" | "publicacion";
const TABS_VALIDAS: TabTablero[] = ["rutas", "bandeja", "brigadas", "comparar", "historico", "boletines", "avisos", "equipo", "publicacion"];

interface FilaValidada {
  filaNumero: number;
  registro: BrigadaRegistro;
  errores: string[];
}

const COLUMNAS_BRIGADAS = [
  "fecha",
  "municipio_id",
  "colonia",
  "lat",
  "lng",
  "tipo_registro",
  "huevos",
  "indice_casa",
  "indice_breteau",
  "brigada",
] as const;

/** Parsea celdas numéricas sin convertir cadenas vacías en 0. */
function parseNumCell(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : Number.NaN;
  if (typeof val === "string") {
    const trimmed = val.trim().replace(",", ".");
    if (!trimmed) return Number.NaN;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : Number.NaN;
  }
  return Number.NaN;
}

/** Normaliza fecha desde string YYYY-MM-DD, Date o número serial de Excel. */
function normalizarFechaBrigada(val: unknown): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === "number" && Number.isFinite(val) && val > 20000 && val < 90000) {
    // Conversión estándar de serial de fecha de Excel (época 1899-12-30)
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  }
  const s = String(val ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // Aceptar DD/MM/YYYY y normalizar a YYYY-MM-DD
  const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return s;
}

export const TableroPage: React.FC<TableroPageProps> = ({
  authState,
  meta,
  onVerEnMapa,
}) => {
  const { idioma, t } = useI18n();
  // Los avisos por correo enlazan a /tablero?municipio=31050&tab=historico
  const parametros = new URLSearchParams(window.location.search);
  const [tab, setTabEstado] = useState<TabTablero>(() => {
    const t0 = parametros.get("tab") as TabTablero | null;
    return t0 && TABS_VALIDAS.includes(t0) ? t0 : "rutas";
  });
  const setTab = (t1: TabTablero) => {
    setTabEstado(t1);
    const u = new URL(window.location.href);
    u.searchParams.set("tab", t1);
    window.history.replaceState(window.history.state, "", u.toString());
  };
  const [colonias, setColonias] = useState<GeoFeature<RiskProps>[]>([]);
  const [cargandoColonias, setCargandoColonias] = useState(true);
  const [reportes, setReportes] = useState<ReporteCiudadano[]>([]);
  const [cargandoReportes, setCargandoReportes] = useState(true);
  const [filtroEstado, setFiltroEstado] = useState<EstadoReporte | "todos">("todos");
  const [ordenDesc, setOrdenDesc] = useState(true);

  // Bandeja: estados de actualización y modal de foto
  const [actualizandoReporteId, setActualizandoReporteId] = useState<string | null>(null);
  const [errorBandeja, setErrorBandeja] = useState<string | null>(null);
  const [fotoAmpliada, setFotoAmpliada] = useState<{ url: string; titulo: string } | null>(
    null
  );
  const [imagenesRotas, setImagenesRotas] = useState<Record<string, boolean>>({});

  // Optimizador de rutas
  const [salidaId, setSalidaId] = useState(PUNTOS_SALIDA_MERIDA[0].id);

  // Municipio en operación (cualquier municipio de la Península; Mérida por defecto)
  const [municipioSel, setMunicipioSelEstado] = useState<string>(() => {
    const m = parametros.get("municipio");
    return m && /^\d{5}$/.test(m) ? m : MAPA_CONFIG.municipioPilotoId;
  });
  const setMunicipioSel = (m: string) => {
    setMunicipioSelEstado(m);
    const u = new URL(window.location.href);
    u.searchParams.set("municipio", m);
    window.history.replaceState(window.history.state, "", u.toString());
  };

  useEffect(() => {
    void escucharPushEnPrimerPlano().catch(() => {});
  }, []);
  const [listaMunicipios, setListaMunicipios] = useState<GeoFeature<RiskProps>[]>([]);
  const routeMapRef = useRef<HTMLDivElement | null>(null);
  const routeMapInstanceRef = useRef<maplibregl.Map | null>(null);

  // Carga CSV / XLSX
  const [archivoNombre, setArchivoNombre] = useState("");
  const [filasValidadas, setFilasValidadas] = useState<FilaValidada[]>([]);
  const [guardandoBrigadas, setGuardandoBrigadas] = useState(false);
  const [mensajeBrigadas, setMensajeBrigadas] = useState<{
    tipo: "ok" | "error";
    texto: string;
  } | null>(null);
  const [cargasRecientes, setCargasRecientes] = useState<BrigadaCarga[]>([]);

  // Gestión de roles (admin)
  const [usuarios, setUsuarios] = useState<UsuarioPerfil[]>([]);
  const [errorRoles, setErrorRoles] = useState<string | null>(null);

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
        if (activo) setColonias(col.features);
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

  /** Puntos de salida: bases de Mérida o, en otros municipios, el centro de su cabecera. */
  const puntosSalida = useMemo<PuntoSalidaBrigada[]>(() => {
    if (municipioSel === "31050") return PUNTOS_SALIDA_MERIDA;
    const urbanas = colonias.filter((c) => c.properties.id.length > 9);
    const base = [...(urbanas.length ? urbanas : colonias)].sort(
      (a, b) => (b.properties.poblacion ?? 0) - (a.properties.poblacion ?? 0)
    )[0];
    const muni = listaMunicipios.find((m) => m.properties.id === municipioSel);
    const geom = base?.geometry ?? muni?.geometry;
    if (!geom) return PUNTOS_SALIDA_MERIDA;
    const [lng, lat] = getCentroidePoligono(geom.coordinates);
    return [{ id: "cabecera", nombre: t("tablero.salidaCabecera"), lat, lng }];
  }, [municipioSel, colonias, listaMunicipios, t]);

  useEffect(() => {
    setSalidaId(puntosSalida[0].id);
  }, [puntosSalida]);

  /** Las brigadas recorren zonas urbanas: la ruta usa AGEB urbanas si el municipio las tiene. */
  const coloniasRuta = useMemo(() => {
    const urbanas = colonias.filter((c) => c.properties.id.length > 9);
    return urbanas.length ? urbanas : colonias;
  }, [colonias]);

  const reportesMunicipio = useMemo(
    () => reportes.filter((r) => !r.municipio_id || r.municipio_id === municipioSel),
    [reportes, municipioSel]
  );

  useEffect(() => {
    if (!authState.esMunicipalOAdmin) return;
    setCargandoReportes(true);
    const unsub = suscribirReportesCompletos((lista) => {
      setReportes(lista);
      setCargandoReportes(false);
    });
    void listarCargasBrigadas().then(setCargasRecientes).catch(() => {});
    if (authState.esAdmin) {
      void listarUsuarios().then(setUsuarios).catch(() => {});
    }
    return () => unsub();
  }, [authState.esMunicipalOAdmin, authState.esAdmin]);

  useEffect(() => {
    if (!fotoAmpliada) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFotoAmpliada(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fotoAmpliada]);

  const salidaActual = puntosSalida.find((p) => p.id === salidaId) ?? puntosSalida[0];

  const rutaOptimizada = useMemo(
    () => optimizarRutaBrigadas(coloniasRuta, salidaActual),
    [coloniasRuta, salidaActual]
  );

  // Dibujar ruta optimizada en mapa integrado y ajustar encuadre completo
  useEffect(() => {
    if (tab !== "rutas" || !routeMapRef.current || rutaOptimizada.paradas.length === 0) {
      return;
    }

    const map = new maplibregl.Map({
      container: routeMapRef.current,
      style: MAPA_CONFIG.baseStyleUrl,
      center: [salidaActual.lng, salidaActual.lat],
      zoom: 11.4,
      attributionControl: false,
    });
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: MAPA_CONFIG.atribucion,
      }),
      "bottom-right"
    );

    map.on("load", () => {
      const lineCoords: [number, number][] = [
        [salidaActual.lng, salidaActual.lat],
        ...rutaOptimizada.paradas.map((p) => [p.lng, p.lat] as [number, number]),
      ];

      map.addSource("ruta-line", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: lineCoords },
        },
      });

      map.addLayer({
        id: "ruta-line-layer",
        type: "line",
        source: "ruta-line",
        paint: {
          "line-color": "#0E5A6B",
          "line-width": 3.5,
          "line-dasharray": [2, 1],
        },
      });

      // Marcador de salida
      new maplibregl.Marker({ color: "#0f172a" })
        .setLngLat([salidaActual.lng, salidaActual.lat])
        .setPopup(new maplibregl.Popup().setText(salidaActual.nombre))
        .addTo(map);

      // Marcadores numerados de paradas
      rutaOptimizada.paradas.forEach((p) => {
        const el = document.createElement("div");
        el.className =
          "w-7 h-7 rounded-full bg-[#D7263D] text-white text-xs font-bold flex items-center justify-center border-2 border-white shadow";
        el.textContent = String(p.orden);
        new maplibregl.Marker({ element: el })
          .setLngLat([p.lng, p.lat])
          .setPopup(
            new maplibregl.Popup().setText(`${p.orden}. ${p.zona.nombre} (IRV ${p.zona.irv})`)
          )
          .addTo(map);
      });

      const bounds = new maplibregl.LngLatBounds(
        [salidaActual.lng, salidaActual.lat],
        [salidaActual.lng, salidaActual.lat]
      );
      lineCoords.forEach((coord) => bounds.extend(coord));
      map.fitBounds(bounds, { padding: 48, maxZoom: 13, duration: 500 });
    });

    routeMapInstanceRef.current = map;
    return () => {
      map.remove();
      routeMapInstanceRef.current = null;
    };
  }, [tab, rutaOptimizada, salidaActual]);

  const kpis = useMemo(() => {
    const alerta = colonias.filter((c) => c.properties.nivel === "rojo");
    const precaucion = colonias.filter((c) => c.properties.nivel === "naranja");
    const hace24h = Date.now() - 24 * 60 * 60 * 1000;
    const nuevos24h = reportesMunicipio.filter(
      (r) => new Date(r.creado_en).getTime() >= hace24h
    ).length;
    const atendidos = reportesMunicipio.filter((r) => r.estado === "atendido").length;
    const poblacionRoja = alerta.reduce(
      (acc, c) => acc + (c.properties.poblacion ?? 0),
      0
    );
    return {
      alerta: alerta.length,
      precaucion: precaucion.length,
      nuevos24h,
      atendidos,
      poblacionRoja,
    };
  }, [colonias, reportesMunicipio]);

  const coloniasOrdenadas = useMemo(() => {
    return [...colonias].sort((a, b) =>
      ordenDesc
        ? b.properties.irv - a.properties.irv
        : a.properties.irv - b.properties.irv
    );
  }, [colonias, ordenDesc]);

  const reportesFiltrados = useMemo(() => {
    if (filtroEstado === "todos") return reportesMunicipio;
    return reportesMunicipio.filter((r) => r.estado === filtroEstado);
  }, [reportesMunicipio, filtroEstado]);

  const filasEjemploPlantilla = () => [
    {
      fecha: getHoyMeridaIso(),
      municipio_id: municipioSel,
      colonia: "Emiliano Zapata Sur",
      lat: 20.9225,
      lng: -89.6225,
      tipo_registro: "ovitrampa",
      huevos: 64,
      indice_casa: 12.5,
      indice_breteau: 18.2,
      brigada: "Brigada Sur-01",
    },
    {
      fecha: getHoyMeridaIso(),
      municipio_id: municipioSel,
      colonia: "Pacabtún",
      lat: 20.9712,
      lng: -89.5675,
      tipo_registro: "encuesta_larvaria",
      huevos: 0,
      indice_casa: 15.0,
      indice_breteau: 21.4,
      brigada: "Brigada Oriente-03",
    },
  ];

  // Descargar plantilla XLSX de brigadas
  const descargarPlantilla = () => {
    const ws = XLSX.utils.json_to_sheet(filasEjemploPlantilla());
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Brigadas");
    XLSX.writeFile(wb, "Plantilla_Brigadas_VigiVector.xlsx");
  };

  // Descargar plantilla CSV de brigadas
  const descargarPlantillaCsv = () => {
    const ws = XLSX.utils.json_to_sheet(filasEjemploPlantilla());
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Plantilla_Brigadas_VigiVector.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Validar archivo CSV o XLSX por fila
  const manejarArchivoBrigadas = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setMensajeBrigadas(null);
    setArchivoNombre(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array", cellDates: true });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      if (!firstSheet) {
        setFilasValidadas([]);
        setMensajeBrigadas({ tipo: "error", texto: t("tablero.archivoSinFilas") });
        return;
      }

      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: "",
      });

      if (rawRows.length === 0) {
        setFilasValidadas([]);
        setMensajeBrigadas({ tipo: "error", texto: t("tablero.archivoSinFilas") });
        return;
      }

      // Normalizar nombres de encabezados (espacios / mayúsculas / BOM)
      const normalizedRows = rawRows.map((raw) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(raw)) {
          const cleanKey = k.replace(/^\uFEFF/, "").trim().toLowerCase();
          out[cleanKey] = v;
        }
        return out;
      });

      const presentes = new Set(Object.keys(normalizedRows[0]));
      const faltantes = COLUMNAS_BRIGADAS.filter((col) => !presentes.has(col));
      if (faltantes.length > 0) {
        setFilasValidadas([]);
        setMensajeBrigadas({
          tipo: "error",
          texto: `${t("tablero.archivoSinFilas")} (${faltantes.join(", ")})`,
        });
        return;
      }

      const validadas: FilaValidada[] = normalizedRows.map((row, idx) => {
        const errores: string[] = [];
        const fecha = normalizarFechaBrigada(row.fecha);
        const municipio_id = String(row.municipio_id ?? "").trim();
        const colonia = String(row.colonia ?? "").trim();
        const lat = parseNumCell(row.lat);
        const lng = parseNumCell(row.lng);
        const tipo_registro = String(row.tipo_registro ?? "").trim().toLowerCase();
        const huevos = parseNumCell(row.huevos);
        const indice_casa = parseNumCell(row.indice_casa);
        const indice_breteau = parseNumCell(row.indice_breteau);
        const brigada = String(row.brigada ?? "").trim();

        if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) errores.push(t("tablero.val.fecha"));
        if (!/^\d{5}$/.test(municipio_id)) errores.push(t("tablero.val.municipio"));
        if (!colonia) errores.push(t("tablero.val.colonia"));
        if (!Number.isFinite(lat) || lat < 19 || lat > 22) errores.push(t("tablero.val.lat"));
        if (!Number.isFinite(lng) || lng < -91 || lng > -87) errores.push(t("tablero.val.lng"));
        if (tipo_registro !== "ovitrampa" && tipo_registro !== "encuesta_larvaria") {
          errores.push(t("tablero.val.tipo"));
        }
        if (!Number.isFinite(huevos) || huevos < 0) errores.push(t("tablero.val.huevos"));
        if (!Number.isFinite(indice_casa) || indice_casa < 0 || indice_casa > 100) {
          errores.push(t("tablero.val.ic"));
        }
        if (!Number.isFinite(indice_breteau) || indice_breteau < 0) {
          errores.push(t("tablero.val.ib"));
        }
        if (!brigada) errores.push(t("tablero.val.brigada"));

        return {
          filaNumero: idx + 2,
          registro: {
            fecha,
            municipio_id,
            colonia,
            lat: Number.isFinite(lat) ? lat : 0,
            lng: Number.isFinite(lng) ? lng : 0,
            tipo_registro:
              tipo_registro === "encuesta_larvaria" ? "encuesta_larvaria" : "ovitrampa",
            huevos: Number.isFinite(huevos) ? huevos : 0,
            indice_casa: Number.isFinite(indice_casa) ? indice_casa : 0,
            indice_breteau: Number.isFinite(indice_breteau) ? indice_breteau : 0,
            brigada,
          },
          errores,
        };
      });

      setFilasValidadas(validadas);
    } catch {
      setFilasValidadas([]);
      setMensajeBrigadas({ tipo: "error", texto: t("tablero.archivoSinFilas") });
    }
  };

  const filasValidas = filasValidadas.filter((f) => f.errores.length === 0);
  const filasConError = filasValidadas.filter((f) => f.errores.length > 0);

  const confirmarGuardarBrigadas = async () => {
    if (filasValidas.length === 0) return;
    setGuardandoBrigadas(true);
    setMensajeBrigadas(null);
    try {
      const lote = filasValidas.slice(0, 500).map((f) => f.registro);
      await guardarCargaBrigadas(archivoNombre || "carga_brigadas.xlsx", lote);
      setMensajeBrigadas({
        tipo: "ok",
        texto: t("tablero.cargaExitosa", { count: lote.length }),
      });
      setFilasValidadas([]);
      const cargas = await listarCargasBrigadas();
      setCargasRecientes(cargas);
    } catch (err) {
      setMensajeBrigadas({
        tipo: "error",
        texto: err instanceof Error ? err.message : t("tablero.errorGuardarCarga"),
      });
    } finally {
      setGuardandoBrigadas(false);
    }
  };

  const cambiarEstado = async (reporteId: string, estado: EstadoReporte) => {
    setErrorBandeja(null);
    setActualizandoReporteId(reporteId);
    try {
      await actualizarEstadoReporte(reporteId, estado);
    } catch {
      setErrorBandeja(t("tablero.errorActualizarEstado"));
    } finally {
      setActualizandoReporteId(null);
    }
  };

  const cambiarRol = async (uid: string, rol: RolUsuario) => {
    setErrorRoles(null);
    try {
      await actualizarRolUsuario(uid, rol);
      setUsuarios((prev) => prev.map((u) => (u.uid === uid ? { ...u, rol } : u)));
    } catch {
      setErrorRoles(t("tablero.errorRoles"));
    }
  };

  const labelTendencia = (tendencia: RiskProps["tendencia"]) => {
    if (tendencia === "sube") return t("ficha.tendenciaSube");
    if (tendencia === "baja") return t("ficha.tendenciaBaja");
    return t("ficha.tendenciaEstable");
  };

  return (
    <AuthGate authState={authState}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-24 md:pb-10">
        {/* Encabezado */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{t("tablero.titulo")}</h1>
            <p className="text-sm text-slate-600">{t("tablero.subtitulo")}</p>
            <label htmlFor="tablero-municipio" className="sr-only">
              {t("tablero.municipio")}
            </label>
            <select
              id="tablero-municipio"
              value={municipioSel}
              onChange={(e) => setMunicipioSel(e.target.value)}
              className="mt-2 min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
            >
              {listaMunicipios.length === 0 && <option value={municipioSel}>Mérida (Yucatán)</option>}
              {listaMunicipios.map((m) => (
                <option key={m.properties.id} value={m.properties.id}>
                  {m.properties.nombre} ({ESTADOS_TABLERO[m.properties.id.slice(0, 2)] ?? ""})
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl border border-slate-200 overflow-x-auto max-w-full">
            {(
              [
                { id: "rutas", label: t("tablero.tabs.rutas") },
                { id: "bandeja", label: t("tablero.tabs.bandeja") },
                { id: "brigadas", label: t("tablero.tabs.brigadas") },
                { id: "comparar", label: t("tablero.tabs.comparar") },
                { id: "historico", label: t("tablero.tabs.historico") },
                { id: "boletines", label: t("tablero.tabs.boletines") },
                { id: "avisos", label: t("tablero.tabs.avisos") },
                ...(authState.esAdmin
                  ? [
                      { id: "equipo" as const, label: t("tablero.tabs.equipo") },
                      { id: "publicacion" as const, label: t("tablero.tabs.publicacion") },
                    ]
                  : []),
              ] as { id: TabTablero; label: string }[]
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                  tab === item.id
                    ? "bg-white text-[#0E5A6B] shadow-2xs"
                    : "text-slate-700 hover:text-slate-900"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* 5 KPIs principales */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { label: t("tablero.kpiAlerta"), val: kpis.alerta, color: "text-[#D7263D]" },
            { label: t("tablero.kpiPrecaucion"), val: kpis.precaucion, color: "text-[#C25406]" },
            { label: t("tablero.kpiReportes24h"), val: kpis.nuevos24h, color: "text-[#0E5A6B]" },
            { label: t("tablero.kpiAtendidos"), val: kpis.atendidos, color: "text-[#165730]" },
            {
              label: t("tablero.kpiPoblacionRoja"),
              val: kpis.poblacionRoja.toLocaleString("es-MX"),
              color: "text-slate-900",
            },
          ].map((k) => (
            <div
              key={k.label}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs"
            >
              <div className="text-xs font-semibold text-slate-600">{k.label}</div>
              <div className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${k.color}`}>
                {cargandoColonias ? "…" : k.val}
              </div>
            </div>
          ))}
        </div>

        {/* TAB 1: RANKING DE COLONIAS + OPTIMIZADOR DE RUTAS */}
        {tab === "rutas" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Ranking de colonias */}
            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  {t("tablero.rankingTitulo")}
                </h2>
                <button
                  type="button"
                  onClick={() => setOrdenDesc((v) => !v)}
                  aria-label={t("tablero.ordenarPor")}
                  className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <ArrowDownUp className="w-3.5 h-3.5" />
                  <span>{t("semaforo.irvCorto")} {ordenDesc ? "↓" : "↑"}</span>
                </button>
              </div>

              <div className="overflow-y-auto max-h-[540px] divide-y divide-slate-100">
                {cargandoColonias ? (
                  <div className="p-4 space-y-3" aria-label={t("app.cargando")}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <div key={n} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
                    ))}
                  </div>
                ) : (
                  coloniasOrdenadas.map((feat, idx) => {
                    const p = feat.properties;
                    return (
                      <div
                        key={p.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-6 text-xs font-mono font-semibold text-slate-600 tabular-nums shrink-0">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">
                              {p.nombre}
                            </div>
                            <div className="text-xs text-slate-600">
                              {t("tablero.resumenZona", {
                                escuelas: p.escuelas_cercanas ?? 0,
                                clinicas: p.clinicas_cercanas ?? 0,
                                tendencia: labelTendencia(p.tendencia),
                              })}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <NivelBadge nivel={p.nivel} size="sm" short irv={p.irv} />
                          <button
                            type="button"
                            onClick={() => onVerEnMapa(p.id, "colonia")}
                            className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-[#0E5A6B] hover:bg-[#0E5A6B]/5 whitespace-nowrap"
                          >
                            {t("tablero.verEnMapa")}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Optimizador de rutas */}
            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Route className="w-4 h-4 text-[#0E5A6B]" />
                    {t("tablero.rutasTitulo")}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                    {t("tablero.recorridoTotal", {
                      km: rutaOptimizada.distanciaTotalKm,
                      paradas: rutaOptimizada.paradas.length,
                    })}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={rutaOptimizada.paradas.length === 0}
                  onClick={() =>
                    exportarRutaBrigadaPdf(
                      rutaOptimizada,
                      meta?.generado_en ?? new Date().toISOString()
                    )
                  }
                  className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0E5A6B] text-white text-xs font-bold hover:bg-[#0b4856] disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t("tablero.exportarRutaPdf")}
                </button>
              </div>

              <div>
                <label
                  htmlFor="tablero-salida"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  {t("tablero.puntoSalida")}
                </label>
                <select
                  id="tablero-salida"
                  value={salidaId}
                  onChange={(e) => setSalidaId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]"
                >
                  {puntosSalida.map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div
                ref={routeMapRef}
                className="w-full h-64 rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
              />

              {/* Paradas ordenadas */}
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {rutaOptimizada.paradas.map((parada) => (
                  <div
                    key={parada.zona.id}
                    className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl bg-slate-50 border border-slate-200"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-[#0E5A6B] text-white font-bold flex items-center justify-center shrink-0">
                        {parada.orden}
                      </span>
                      <span className="font-semibold text-slate-900 truncate">
                        {parada.zona.nombre}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-slate-600 shrink-0 tabular-nums">
                      <span>{t("semaforo.irvCorto")} {parada.zona.irv}</span>
                      <span>·</span>
                      <span>+{parada.distanciaDesdeAnteriorKm} km</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Enlaces Google Maps en tramos de hasta 9 paradas */}
              <div className="flex flex-wrap gap-2 pt-1">
                {rutaOptimizada.enlacesGoogleMaps.map((tramo) => {
                  const inicio = (tramo.tramo - 1) * 9 + 1;
                  const fin = inicio + tramo.etiquetas.length - 1;
                  return (
                    <a
                      key={tramo.tramo}
                      href={tramo.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-[#0E5A6B] hover:bg-slate-50"
                      title={tramo.etiquetas.join(" → ")}
                    >
                      <Navigation className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {t("tablero.tramoParadas", {
                          tramo: tramo.tramo,
                          inicio,
                          fin,
                        })}{" "}
                        · {t("tablero.googleMaps")}
                      </span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: BANDEJA DE REPORTES CIUDADANOS */}
        {tab === "bandeja" && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900">
                {t("tablero.bandejaTitulo")}
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    "todos",
                    "pendiente",
                    "validado_ia",
                    "dudoso",
                    "rechazado_ia",
                    "atendido",
                  ] as const
                ).map((est) => (
                  <button
                    key={est}
                    type="button"
                    onClick={() => setFiltroEstado(est)}
                    className={`min-h-[44px] sm:min-h-[36px] px-3 py-1 rounded-xl text-xs font-semibold border transition-colors ${
                      filtroEstado === est
                        ? "bg-[#0E5A6B] text-white border-[#0E5A6B]"
                        : "bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    {est === "todos"
                      ? t("tablero.todosEstados")
                      : t(`tablero.estados.${est}`)}
                  </button>
                ))}
              </div>
            </div>

            {errorBandeja && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-300 text-rose-900 px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2"
              >
                <span>{errorBandeja}</span>
                <button
                  type="button"
                  onClick={() => setErrorBandeja(null)}
                  className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-rose-800 hover:text-rose-950 rounded-xl"
                  aria-label={t("app.cerrar")}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {cargandoReportes ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-label={t("app.cargando")}>
                {[1, 2].map((n) => (
                  <div
                    key={n}
                    className="h-52 rounded-2xl border border-slate-200 bg-slate-100 animate-pulse"
                  />
                ))}
              </div>
            ) : reportesFiltrados.length === 0 ? (
              <div className="py-12 text-center text-sm font-medium text-slate-600">
                {t("tablero.sinReportes")}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {reportesFiltrados.map((rep) => {
                  const guardandoEste = actualizandoReporteId === rep.id;
                  const bloqueadoPorAtendido =
                    rep.estado === "atendido" && !authState.esAdmin;
                  const fotoDisponible = Boolean(rep.foto_url) && !imagenesRotas[rep.id];

                  return (
                    <div
                      key={rep.id}
                      className="rounded-2xl border border-slate-200 p-4 flex flex-col gap-3 bg-slate-50/50"
                    >
                      <div className="flex gap-3">
                        <div className="relative w-24 h-24 rounded-xl overflow-hidden bg-slate-200 shrink-0 flex items-center justify-center group">
                          {fotoDisponible ? (
                            <>
                              <img
                                src={rep.foto_url}
                                alt={`${rep.colonia_nombre ?? rep.colonia_id} · ${t(`reportar.tipos.${rep.tipo}`)}`}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setImagenesRotas((prev) => ({ ...prev, [rep.id]: true }))
                                }
                                className="w-full h-full object-cover"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setFotoAmpliada({
                                    url: rep.foto_url,
                                    titulo: `${rep.colonia_nombre ?? rep.colonia_id} · ${t(
                                      `reportar.tipos.${rep.tipo}`
                                    )}`,
                                  })
                                }
                                className="absolute inset-0 bg-slate-900/0 sm:group-hover:bg-slate-900/35 text-white flex items-end justify-end sm:items-center sm:justify-center p-1.5 transition-colors"
                                aria-label={t("tablero.ampliarFoto")}
                              >
                                <span className="w-7 h-7 rounded-lg bg-slate-900/70 text-white flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                                  <ZoomIn className="w-4 h-4" />
                                </span>
                              </button>
                            </>
                          ) : (
                            <MapPin className="w-6 h-6 text-slate-600" aria-hidden="true" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-slate-900 truncate">
                              {rep.colonia_nombre ?? rep.colonia_id}
                            </span>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border whitespace-nowrap ${
                                rep.estado === "atendido"
                                  ? "bg-[#EAF7EF] border-[#2E9E5B]/40 text-[#165730]"
                                  : rep.estado === "rechazado_ia"
                                    ? "bg-rose-50 border-rose-300 text-rose-900"
                                    : "bg-white border-slate-300 text-slate-800"
                              }`}
                            >
                              {t(`tablero.estados.${rep.estado}`)}
                            </span>
                          </div>

                          <div className="text-xs text-slate-700">
                            {t(`reportar.tipos.${rep.tipo}`)} ·{" "}
                            <span className="font-mono text-[11px] tabular-nums">
                              {rep.lat.toFixed(5)}, {rep.lng.toFixed(5)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 font-mono">
                            {formatearFechaMerida(rep.creado_en, idioma)}
                          </div>
                          {rep.comentario && (
                            <p className="text-xs text-slate-700 line-clamp-2">
                              “{rep.comentario}”
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Resultado de IA */}
                      <div className="rounded-xl bg-white border border-slate-200 p-2.5 text-xs space-y-0.5">
                        <div className="flex items-center justify-between text-[#0E5A6B] font-semibold">
                          <span className="flex items-center gap-1">
                            <Sparkles className="w-3.5 h-3.5" />
                            {rep.ia.tipo_detectado || t("tablero.evaluacionIa")}
                          </span>
                          <span className="font-mono tabular-nums">
                            {Math.round(rep.ia.confianza * 100)}%
                          </span>
                        </div>
                        <p className="text-slate-700">{rep.ia.explicacion}</p>
                      </div>

                      {/* Acciones */}
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          disabled={
                            guardandoEste ||
                            bloqueadoPorAtendido ||
                            rep.estado === "validado_ia"
                          }
                          onClick={() => void cambiarEstado(rep.id, "validado_ia")}
                          className={`min-h-[44px] sm:min-h-[40px] px-2 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-50 ${
                            rep.estado === "validado_ia"
                              ? "border-[#2E9E5B] bg-[#EAF7EF] text-[#165730]"
                              : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#1D6B3C]" />
                          {t("tablero.validar")}
                        </button>
                        <button
                          type="button"
                          disabled={
                            guardandoEste ||
                            bloqueadoPorAtendido ||
                            rep.estado === "rechazado_ia"
                          }
                          onClick={() => void cambiarEstado(rep.id, "rechazado_ia")}
                          className={`min-h-[44px] sm:min-h-[40px] px-2 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-50 ${
                            rep.estado === "rechazado_ia"
                              ? "border-rose-400 bg-rose-50 text-rose-900"
                              : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                          }`}
                        >
                          <XCircle className="w-3.5 h-3.5 text-[#D7263D]" />
                          {t("tablero.rechazar")}
                        </button>
                        <button
                          type="button"
                          disabled={guardandoEste || rep.estado === "atendido"}
                          onClick={() => void cambiarEstado(rep.id, "atendido")}
                          className="min-h-[44px] sm:min-h-[40px] px-2 py-1.5 rounded-xl bg-[#0E5A6B] text-white text-xs font-bold hover:bg-[#0b4856] disabled:opacity-50"
                        >
                          {t("tablero.marcarAtendido")}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: CARGA DE DATOS DE BRIGADAS (CSV / XLSX) */}
        {tab === "brigadas" && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {t("tablero.brigadasTitulo")}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5 font-mono">
                  fecha, municipio_id, colonia, lat, lng, tipo_registro, huevos, indice_casa, indice_breteau, brigada
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={descargarPlantilla}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 hover:bg-slate-50"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#0E5A6B]" />
                  {t("tablero.descargarPlantilla")}
                </button>
                <button
                  type="button"
                  onClick={descargarPlantillaCsv}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 hover:bg-slate-50"
                >
                  <Download className="w-4 h-4 text-[#0E5A6B]" />
                  {t("tablero.descargarPlantillaCsv")}
                </button>
                <label className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#0E5A6B] text-white text-xs font-bold hover:bg-[#0b4856] cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>{t("tablero.subirArchivo")}</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={(e) => void manejarArchivoBrigadas(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {mensajeBrigadas && (
              <div
                role={mensajeBrigadas.tipo === "error" ? "alert" : "status"}
                className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
                  mensajeBrigadas.tipo === "error"
                    ? "bg-rose-50 border-rose-300 text-rose-900"
                    : "bg-[#EAF7EF] border-[#2E9E5B]/45 text-[#165730]"
                }`}
              >
                {mensajeBrigadas.texto}
              </div>
            )}

            {filasValidadas.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    {t("tablero.vistaPrevia", {
                      validas: filasValidas.length,
                      errores: filasConError.length,
                    })}
                  </span>
                  <button
                    type="button"
                    disabled={guardandoBrigadas || filasValidas.length === 0}
                    onClick={() => void confirmarGuardarBrigadas()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1D6B3C] text-white text-xs font-bold hover:bg-[#165730] disabled:opacity-50"
                  >
                    {guardandoBrigadas ? t("tablero.guardando") : t("tablero.confirmarCarga")}
                  </button>
                </div>

                {filasConError.length > 0 && filasValidas.length > 0 && (
                  <p className="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2">
                    {t("tablero.avisoSoloValidas", { validas: filasValidas.length })}
                  </p>
                )}

                <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-80">
                  <table className="min-w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                      <tr>
                        <th className="px-3 py-2 text-left">{t("tablero.tabla.fila")}</th>
                        <th className="px-3 py-2 text-left">{t("tablero.tabla.fecha")}</th>
                        <th className="px-3 py-2 text-left">{t("tablero.tabla.mun")}</th>
                        <th className="px-3 py-2 text-left">{t("tablero.tabla.colonia")}</th>
                        <th className="px-3 py-2 text-left">{t("tablero.tabla.coords")}</th>
                        <th className="px-3 py-2 text-left">{t("tablero.tabla.tipo")}</th>
                        <th className="px-3 py-2 text-right">{t("tablero.tabla.huevos")}</th>
                        <th className="px-3 py-2 text-right">{t("tablero.tabla.ic")}</th>
                        <th className="px-3 py-2 text-right">{t("tablero.tabla.ib")}</th>
                        <th className="px-3 py-2 text-left">{t("tablero.tabla.brigada")}</th>
                        <th className="px-3 py-2 text-left">{t("tablero.tabla.validacion")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filasValidadas.map((f) => {
                        const tieneErr = f.errores.length > 0;
                        return (
                          <tr
                            key={f.filaNumero}
                            className={tieneErr ? "bg-rose-50" : "bg-white"}
                          >
                            <td className="px-3 py-2 font-mono">{f.filaNumero}</td>
                            <td className="px-3 py-2 font-mono whitespace-nowrap">
                              {f.registro.fecha || "—"}
                            </td>
                            <td className="px-3 py-2 font-mono">
                              {f.registro.municipio_id || "—"}
                            </td>
                            <td className="px-3 py-2 font-medium">
                              {f.registro.colonia || "—"}
                            </td>
                            <td className="px-3 py-2 font-mono whitespace-nowrap tabular-nums">
                              {f.registro.lat.toFixed(4)}, {f.registro.lng.toFixed(4)}
                            </td>
                            <td className="px-3 py-2">{f.registro.tipo_registro}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {f.registro.huevos}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {f.registro.indice_casa}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {f.registro.indice_breteau}
                            </td>
                            <td className="px-3 py-2">{f.registro.brigada || "—"}</td>
                            <td className="px-3 py-2">
                              {tieneErr ? (
                                <span className="text-rose-800 font-semibold">
                                  {f.errores.join(", ")}
                                </span>
                              ) : (
                                <span className="text-[#165730] font-semibold">
                                  {t("tablero.tabla.ok")}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {cargasRecientes.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <h3 className="text-xs font-bold text-slate-800">
                  {t("tablero.historialCargas")}
                </h3>
                <div className="space-y-1.5">
                  {cargasRecientes.slice(0, 5).map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <span className="font-semibold text-slate-900 truncate">
                        {c.archivo_nombre}
                      </span>
                      <span className="font-mono text-slate-600 shrink-0 tabular-nums">
                        {t("tablero.registrosCount", { count: c.total_registros })} ·{" "}
                        {formatearFechaMerida(c.creado_en, idioma)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "brigadas" && <AccionesBrigada municipioId={municipioSel} colonias={colonias} />}

        {tab === "comparar" && <CompararMunicipios municipios={listaMunicipios} inicial={municipioSel} />}

        {tab === "historico" && <HistoricoPanel municipioInicial={municipioSel} />}

        {tab === "boletines" && <ListaBoletines />}

        {tab === "avisos" && authState.perfil && (
          <MisAvisos
            perfil={authState.perfil}
            nombresMunicipios={new Map(listaMunicipios.map((m) => [m.properties.id, m.properties.nombre]))}
          />
        )}

        {tab === "publicacion" && authState.esAdmin && <EditorPublicacion />}

        {/* GESTIÓN DE ROLES Y MUNICIPIOS ASIGNADOS (ADMIN) */}

        {tab === "equipo" && authState.esAdmin && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#0E5A6B]" />
              {t("tablero.rolesTitulo")}
            </h2>
            {errorRoles && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-300 text-rose-900 px-3.5 py-2 text-xs font-medium"
              >
                {errorRoles}
              </div>
            )}
            {usuarios.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-600">
                {t("tablero.sinUsuarios")}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {usuarios.map((u) => (
                  <div
                    key={u.uid}
                    className="py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {u.nombre}
                      </div>
                      <div className="text-xs text-slate-600 font-mono">{u.email}</div>
                    </div>
                    {u.rol === "municipio" && (
                      <AsignarMunicipios
                        valor={u.municipios ?? []}
                        opciones={listaMunicipios.map((m) => ({ id: m.properties.id, nombre: m.properties.nombre }))}
                        onGuardar={async (ids) => {
                          await asignarMunicipios(u.uid, ids);
                          setUsuarios((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, municipios: ids } : x)));
                        }}
                      />
                    )}
                    <select
                      aria-label={u.nombre}
                      value={u.rol}
                      onChange={(e) => void cambiarRol(u.uid, e.target.value as RolUsuario)}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 bg-white"
                    >
                      <option value="ciudadano">{t("tablero.roles.ciudadano")}</option>
                      <option value="municipio">{t("tablero.roles.municipio")}</option>
                      <option value="admin">{t("tablero.roles.admin")}</option>
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal de vista previa ampliada de foto ciudadana */}
      {fotoAmpliada && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={fotoAmpliada.titulo}
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setFotoAmpliada(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 truncate">
                {fotoAmpliada.titulo}
              </span>
              <button
                type="button"
                onClick={() => setFotoAmpliada(null)}
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"
                aria-label={t("tablero.cerrarFoto")}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-900 max-h-[75vh] flex items-center justify-center">
              <img
                src={fotoAmpliada.url}
                alt={fotoAmpliada.titulo}
                referrerPolicy="no-referrer"
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </AuthGate>
  );
};
