/**
 * /administracion: panel de administración (solo administradores aprobados).
 * Usuarios y accesos, configuración de la plataforma, moderación, bitácora y operación del pipeline.
 */
import {
  Activity, BellRing, BookOpen, Building2, ClipboardList, Download, FileText, Flag, Gauge, Languages, Megaphone, Plug,
  ShieldCheck, SlidersHorizontal, Users,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { AuthGate } from "../components/AuthGate";
import { AuditoriaAdmin, ExportacionesAdmin, ModeracionAdmin, TraduccionAdmin } from "../components/admin/DatosAdmin";
import { AvisosAdmin, BoletinAdmin, CampoAdmin, MunicipiosAdmin } from "../components/admin/OperacionAdmin";
import { AvisoMapaAdmin, ContenidoAdmin } from "../components/admin/PublicoAdmin";
import { EstadoSistemaAdmin, IntegracionesAdmin, ModeloAdmin } from "../components/admin/SistemaAdmin";
import { UsuariosAdmin } from "../components/admin/UsuariosAdmin";
import { useTx } from "../components/admin/ui";
import { EditorPublicacion } from "../components/tablero/Publicacion";
import type { AuthState } from "../hooks/useAuth";

type Seccion =
  | "usuarios" | "sistema" | "integraciones" | "avisos" | "boletin" | "campo" | "cita" | "moderacion"
  | "auditoria" | "aviso_mapa" | "contenido" | "municipios" | "traduccion" | "exportaciones" | "modelo";

const SECCIONES: { id: Seccion; es: string; en: string; ayuda: [string, string]; icono: React.ReactNode; grupo: 0 | 1 | 2 | 3 }[] = [
  { id: "usuarios", es: "Usuarios y accesos", en: "Users and access", ayuda: ["Aprobar o rechazar solicitudes, dar de alta, editar roles y municipios, suspender o desactivar cuentas.", "Approve or reject requests, add users, edit roles and municipalities, suspend or deactivate accounts."], icono: <Users className="w-4 h-4" />, grupo: 0 },
  { id: "moderacion", es: "Moderación de reportes", en: "Report moderation", ayuda: ["Revisar reportes ciudadanos: confirmar, descartar o quitarlos del mapa público.", "Review citizen reports: confirm, discard or remove them from the public map."], icono: <Flag className="w-4 h-4" />, grupo: 0 },
  { id: "auditoria", es: "Bitácora", en: "Audit log", ayuda: ["Registro de todo lo que hacen los administradores: quién, cuándo y qué.", "Record of every administrator action: who, when and what."], icono: <ClipboardList className="w-4 h-4" />, grupo: 0 },
  { id: "avisos", es: "Avisos automáticos", en: "Automatic alerts", ayuda: ["Cuándo y por qué canales se avisa al subir el riesgo de un municipio.", "When and through which channels alerts go out when a municipality's risk rises."], icono: <BellRing className="w-4 h-4" />, grupo: 1 },
  { id: "boletin", es: "Boletín semanal", en: "Weekly bulletin", ayuda: ["Día, hora, destinatarios y texto del boletín semanal en PDF.", "Day, time, recipients and text of the weekly PDF bulletin."], icono: <FileText className="w-4 h-4" />, grupo: 1 },
  { id: "campo", es: "Señal de campo", en: "Field signal", ayuda: ["Umbrales con que los datos entomológicos y los reportes ajustan el riesgo.", "Thresholds by which entomological data and reports adjust risk."], icono: <SlidersHorizontal className="w-4 h-4" />, grupo: 1 },
  { id: "municipios", es: "Municipios", en: "Municipalities", ayuda: ["Puntos de salida de brigadas y contacto del responsable de cada municipio.", "Brigade departure points and the contact person for each municipality."], icono: <Building2 className="w-4 h-4" />, grupo: 1 },
  { id: "aviso_mapa", es: "Aviso en el mapa", en: "Map banner", ayuda: ["Mensaje temporal que todos ven sobre el mapa público.", "Temporary message everyone sees on the public map."], icono: <Megaphone className="w-4 h-4" />, grupo: 2 },
  { id: "contenido", es: "Contenido institucional", en: "Institutional content", ayuda: ["Aviso legal, contacto e instituciones participantes con su logotipo.", "Legal notice, contact and participating institutions with their logo."], icono: <ShieldCheck className="w-4 h-4" />, grupo: 2 },
  { id: "cita", es: "Cita y autores", en: "Citation and authors", ayuda: ["Autores e instituciones de la cita del proyecto (CITATION.cff y Zenodo).", "Authors and institutions in the project citation (CITATION.cff and Zenodo)."], icono: <BookOpen className="w-4 h-4" />, grupo: 2 },
  { id: "traduccion", es: "Traducción maya", en: "Maya translation", ayuda: ["Subir los textos en maya revisados por hablantes nativos.", "Upload Maya texts reviewed by native speakers."], icono: <Languages className="w-4 h-4" />, grupo: 2 },
  { id: "sistema", es: "Estado del sistema", en: "System status", ayuda: ["Última actualización, estado de cada fuente y de cada etapa del proceso.", "Latest update, status of each source and pipeline stage."], icono: <Activity className="w-4 h-4" />, grupo: 3 },
  { id: "integraciones", es: "Integraciones", en: "Integrations", ayuda: ["Qué servicios y secretos están configurados (sin mostrarlos).", "Which services and secrets are configured (without showing them)."], icono: <Plug className="w-4 h-4" />, grupo: 3 },
  { id: "modelo", es: "Modelo y corridas en vivo", en: "Model and live runs", ayuda: ["Modelo vigente, lanzar corridas y seguirlas en vivo, historial de corridas.", "Current model, start runs and follow them live, run history."], icono: <Gauge className="w-4 h-4" />, grupo: 3 },
  { id: "exportaciones", es: "Exportaciones", en: "Exports", ayuda: ["Descargar en CSV reportes, acciones, cargas, usuarios y bitácora.", "Download reports, actions, uploads, users and audit log as CSV."], icono: <Download className="w-4 h-4" />, grupo: 3 },
];
const GRUPOS: [string, string][] = [["Personas", "People"], ["Operación", "Operations"], ["Contenido", "Content"], ["Sistema", "System"]];

function seccionInicial(): Seccion {
  const s = new URLSearchParams(window.location.search).get("seccion") as Seccion | null;
  return s && SECCIONES.some((x) => x.id === s) ? s : "usuarios";
}

export const AdministracionPage: React.FC<{ authState: AuthState }> = ({ authState }) => {
  const tx = useTx();
  const [seccion, setSeccionEstado] = useState<Seccion>(seccionInicial);
  const [pendientes, setPendientes] = useState<number | null>(null);
  const setSeccion = (s: Seccion) => {
    setSeccionEstado(s);
    const u = new URL(window.location.href);
    u.searchParams.set("seccion", s);
    window.history.replaceState(window.history.state, "", u.toString());
    window.scrollTo({ top: 0 });
  };
  const alPendientes = useCallback((n: number) => setPendientes(n), []);

  // El indicador de corridas de la barra superior puede pedir abrir una sección estando ya aquí
  useEffect(() => {
    const alPedir = (e: Event) => {
      const s = (e as CustomEvent<string>).detail as Seccion;
      if (SECCIONES.some((x) => x.id === s)) setSeccionEstado(s);
    };
    window.addEventListener("vv:seccion-admin", alPedir);
    return () => window.removeEventListener("vv:seccion-admin", alPedir);
  }, []);

  // Conteo de solicitudes pendientes aunque no se abra la sección de usuarios
  useEffect(() => {
    if (!authState.esAdmin || pendientes !== null) return;
    void import("../services/usuarios").then((m) => m.listarTodosLosUsuarios())
      .then((l) => setPendientes(l.filter((u) => u.estado === "pendiente").length))
      .catch(() => {});
  }, [authState.esAdmin, pendientes]);

  const contenido: Record<Seccion, React.ReactNode> = {
    usuarios: <UsuariosAdmin onPendientes={alPendientes} />,
    sistema: <EstadoSistemaAdmin />,
    integraciones: <IntegracionesAdmin />,
    avisos: <AvisosAdmin />,
    boletin: <BoletinAdmin />,
    campo: <CampoAdmin />,
    cita: (
      <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5">
        <EditorPublicacion />
      </section>
    ),
    moderacion: <ModeracionAdmin />,
    auditoria: <AuditoriaAdmin />,
    aviso_mapa: <AvisoMapaAdmin />,
    contenido: <ContenidoAdmin />,
    municipios: <MunicipiosAdmin />,
    traduccion: <TraduccionAdmin />,
    exportaciones: <ExportacionesAdmin />,
    modelo: <ModeloAdmin />,
  };

  return (
    <AuthGate authState={authState} requiere="admin">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10 space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{tx("Administración", "Administration")}</h1>
          <p className="text-sm text-slate-600">{tx("Usuarios, configuración de la plataforma y operación del sistema.", "Users, platform settings and system operation.")}</p>
        </div>

        {/* Celular: menú desplegable */}
        <label className="lg:hidden block">
          <span className="sr-only">{tx("Sección", "Section")}</span>
          <select value={seccion} onChange={(e) => setSeccion(e.target.value as Seccion)}
            className="w-full min-h-[48px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900">
            {GRUPOS.map(([ges, gen], g) => (
              <optgroup key={ges} label={tx(ges, gen)}>
                {SECCIONES.filter((s) => s.grupo === g).map((s) => (
                  <option key={s.id} value={s.id}>{tx(s.es, s.en)}{s.id === "usuarios" && pendientes ? ` (${pendientes})` : ""}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-start">
          <nav aria-label={tx("Secciones de administración", "Administration sections")} className="hidden lg:block bg-white rounded-2xl border border-slate-200 p-2 sticky top-20 space-y-3">
            {GRUPOS.map(([ges, gen], g) => (
              <div key={ges}>
                <div className="px-2.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">{tx(ges, gen)}</div>
                {SECCIONES.filter((s) => s.grupo === g).map((s) => (
                  <button key={s.id} type="button" onClick={() => setSeccion(s.id)} aria-current={seccion === s.id ? "page" : undefined} data-ayuda={tx(...s.ayuda)}
                    className={`w-full min-h-[40px] flex items-center gap-2.5 px-2.5 rounded-lg text-sm font-semibold text-left ${seccion === s.id ? "bg-[#0E5A6B] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
                    {s.icono}
                    <span className="flex-1">{tx(s.es, s.en)}</span>
                    {s.id === "usuarios" && !!pendientes && (
                      <span className={`min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center ${seccion === s.id ? "bg-white text-[#0E5A6B]" : "bg-amber-500 text-white"}`}>{pendientes}</span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="min-w-0">{contenido[seccion]}</div>
        </div>
      </div>
    </AuthGate>
  );
};
