import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Layout, type VistaActiva } from "./components/Layout";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { AyudaFlotante } from "./components/AyudaFlotante";
import { AvisoTerminoCorrida } from "./components/corridas/IndicadorCorrida";
import { CorridasProvider } from "./hooks/useCorridas";
import { dataProvider } from "./data/DataProvider";
import type { Meta, ReportePublico, RiskProps } from "./data/types";
import { useAuth } from "./hooks/useAuth";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import { I18nProvider, useI18n } from "./i18n";
import { MapaPublicoPage } from "./pages/MapaPublicoPage";

// Las demás vistas se cargan al abrirlas (la app inicial descarga menos)
const ReportarPage = lazy(() => import("./pages/ReportarPage").then((m) => ({ default: m.ReportarPage })));
const TableroPage = lazy(() => import("./pages/TableroPage").then((m) => ({ default: m.TableroPage })));
const SimuladorPage = lazy(() => import("./pages/SimuladorPage").then((m) => ({ default: m.SimuladorPage })));
const ConocemePage = lazy(() => import("./pages/ConocemePage").then((m) => ({ default: m.ConocemePage })));
const AdministracionPage = lazy(() => import("./pages/AdministracionPage").then((m) => ({ default: m.AdministracionPage })));

const CargandoVista: React.FC = () => (
  <div className="flex items-center justify-center py-24" role="status" aria-live="polite">
    <div className="w-8 h-8 rounded-full border-4 border-slate-200 border-t-[#0E5A6B] animate-spin" />
  </div>
);
import { suscribirReportesPublicos } from "./services/reportes";
import { contarColaOffline, sincronizarColaOffline } from "./utils/offlineQueue";

/** Cada vista tiene su dirección: /, /reportar, /tablero, /simulador, /conoceme y /administracion. */
const RUTAS: Record<VistaActiva, string> = {
  mapa: "/",
  reportar: "/reportar",
  tablero: "/tablero",
  simulador: "/simulador",
  conoceme: "/conoceme",
  administracion: "/administracion",
};

function vistaDesdeRuta(pathname: string): VistaActiva {
  const limpia = pathname.replace(/\/+$/, "").toLowerCase() || "/";
  const encontrada = (Object.entries(RUTAS) as [VistaActiva, string][]).find(([, ruta]) => ruta === limpia);
  return encontrada ? encontrada[0] : "mapa";
}

const AppContent: React.FC = () => {
  const { t } = useI18n();
  const authState = useAuth();
  const isOnline = useOnlineStatus();

  const [vista, setVistaEstado] = useState<VistaActiva>(() => vistaDesdeRuta(window.location.pathname));

  // Cambiar de vista actualiza la dirección del navegador (y el botón Atrás regresa a la anterior)
  const setVista = useCallback((v: VistaActiva) => {
    setVistaEstado(v);
    if (window.location.pathname !== RUTAS[v]) {
      window.history.pushState({ vista: v }, "", RUTAS[v] + window.location.hash.replace(/^#.*/, ""));
    }
  }, []);

  useEffect(() => {
    const alVolver = () => setVistaEstado(vistaDesdeRuta(window.location.pathname));
    window.addEventListener("popstate", alVolver);
    return () => window.removeEventListener("popstate", alVolver);
  }, []);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [metaError, setMetaError] = useState(false);
  const [reportesPublicos, setReportesPublicos] = useState<ReportePublico[]>([]);
  const [nuevoReporteToast, setNuevoReporteToast] = useState<ReportePublico | null>(null);
  const idsConocidosRef = useRef<Set<string> | null>(null);

  const [pendientesOffline, setPendientesOffline] = useState(0);
  const [sincronizandoOffline, setSincronizandoOffline] = useState(false);
  const [mensajeSync, setMensajeSync] = useState<string | null>(null);

  const [zonaParaReportar, setZonaParaReportar] = useState<{
    zona: RiskProps;
    centro: [number, number];
  } | null>(null);

  // Enlace compartido: /?zona=31050 (municipio) o /?zona=<AGEB> abre el mapa enfocado en esa zona
  const [focusZonaMapa, setFocusZonaMapa] = useState<{
    id: string;
    tipo: "municipio" | "colonia";
  } | null>(() => {
    const z = new URLSearchParams(window.location.search).get("zona");
    if (!z || !/^[0-9A-Z]{5,13}$/i.test(z)) return null;
    return { id: z.toUpperCase(), tipo: z.length === 5 ? "municipio" : "colonia" };
  });

  const cargarMeta = useCallback(() => {
    setMetaError(false);
    dataProvider
      .getMeta()
      .then((res) => {
        setMeta(res);
        setMetaError(false);
      })
      .catch((err) => {
        console.error("No se pudieron cargar los metadatos:", err);
        setMetaError(true);
      });
  }, []);

  // Cargar metadatos de actualización de fuentes
  useEffect(() => {
    cargarMeta();
  }, [cargarMeta]);

  // Listener en tiempo real de reportes ciudadanos públicos (Firestore)
  useEffect(() => {
    const unsub = suscribirReportesPublicos((lista) => {
      if (idsConocidosRef.current === null) {
        idsConocidosRef.current = new Set(lista.map((r) => r.id));
        setReportesPublicos(lista);
        return;
      }

      const nuevosIds = new Set<string>();
      let ultimoNuevo: ReportePublico | null = null;
      for (const rep of lista) {
        if (!idsConocidosRef.current.has(rep.id)) {
          nuevosIds.add(rep.id);
          idsConocidosRef.current.add(rep.id);
          ultimoNuevo = rep;
        }
      }

      setReportesPublicos(
        lista.map((r) => (nuevosIds.has(r.id) ? { ...r, es_nuevo: true } : r))
      );

      if (ultimoNuevo) {
        setNuevoReporteToast(ultimoNuevo);
        window.setTimeout(() => {
          setNuevoReporteToast(null);
          setReportesPublicos((prev) => prev.map((r) => ({ ...r, es_nuevo: false })));
        }, 4500);
      }
    });

    return () => unsub();
  }, []);

  const actualizarConteoOffline = useCallback(() => {
    contarColaOffline()
      .then(setPendientesOffline)
      .catch(() => {});
  }, []);

  const ejecutarSincronizacionOffline = useCallback(() => {
    if (!navigator.onLine) return;
    setSincronizandoOffline(true);
    sincronizarColaOffline()
      .then(({ enviados, restantes }) => {
        setPendientesOffline(restantes);
        if (enviados > 0) {
          setMensajeSync(t("pwa.colaSincronizada", { count: enviados }));
          dataProvider.getMeta().then(setMeta).catch(() => {});
          window.setTimeout(() => setMensajeSync(null), 5000);
        }
      })
      .catch(() => {})
      .finally(() => setSincronizandoOffline(false));
  }, [t]);

  // Sincronizar reportes encolados en IndexedDB al recuperar señal o volver a la app
  useEffect(() => {
    actualizarConteoOffline();
    if (isOnline) {
      ejecutarSincronizacionOffline();
    }
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        ejecutarSincronizacionOffline();
      }
    };
    window.addEventListener("focus", ejecutarSincronizacionOffline);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", ejecutarSincronizacionOffline);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [isOnline, actualizarConteoOffline, ejecutarSincronizacionOffline]);

  const handleReportarEnZona = (zona: RiskProps, centro: [number, number]) => {
    setZonaParaReportar({ zona, centro });
    setVista("reportar");
  };

  const handleVerEnMapa = (id: string, tipo: "municipio" | "colonia") => {
    setFocusZonaMapa({ id, tipo });
    setVista("mapa");
  };

  return (
    <CorridasProvider esAdmin={authState.esAdmin}>
      <Layout
        vista={vista}
        onChangeVista={(v) => {
          if (v !== "reportar") setZonaParaReportar(null);
          setVista(v);
        }}
        meta={meta}
        metaError={metaError}
        onRetryMeta={cargarMeta}
        authState={authState}
      >
        {vista === "mapa" && (
          <MapaPublicoPage
            reportesPublicos={reportesPublicos}
            nuevoReporteToast={nuevoReporteToast}
            focusZona={focusZonaMapa}
            onClearFocus={() => setFocusZonaMapa(null)}
            onReportarEnZona={handleReportarEnZona}
          />
        )}

        <Suspense fallback={<CargandoVista />}>
        {vista === "reportar" && (
          <ReportarPage
            isOnline={isOnline}
            zonaInicial={zonaParaReportar}
            onReporteEnviado={() => {
              dataProvider.getMeta().then(setMeta).catch(() => {});
            }}
            onColaActualizada={actualizarConteoOffline}
            onVolverMapa={() => setVista("mapa")}
          />
        )}

        {vista === "tablero" && (
          <TableroPage
            authState={authState}
            meta={meta}
            onVerEnMapa={handleVerEnMapa}
          />
        )}

        {vista === "simulador" && (
          <SimuladorPage authState={authState} meta={meta} />
        )}

        {vista === "conoceme" && <ConocemePage meta={meta} />}

        {vista === "administracion" && <AdministracionPage authState={authState} />}
        </Suspense>
      </Layout>

      <OfflineIndicator
        isOnline={isOnline}
        pendientesCount={pendientesOffline}
        mensajeSync={mensajeSync}
        sincronizando={sincronizandoOffline}
        onSincronizar={ejecutarSincronizacionOffline}
      />

      {/* Aviso al terminar una corrida del proceso de datos */}
      <AvisoTerminoCorrida esAdmin={authState.esAdmin} onIrAdmin={() => setVista("administracion")} />
    </CorridasProvider>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <I18nProvider>
        <AppContent />
        <AyudaFlotante />
      </I18nProvider>
    </ErrorBoundary>
  );
}
