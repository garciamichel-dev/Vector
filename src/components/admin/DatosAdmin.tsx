/** Moderación de reportes, bitácora de auditoría, traducción maya y exportaciones CSV. */
import { Check, Download, EyeOff, FileUp, Search, X } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import type { EstadoReporte, ReporteCiudadano, ReportePublico } from "../../data/types";
import { useI18n } from "../../i18n";
import es from "../../i18n/es.json";
import { leerCsv } from "../../utils/csv";
import { guardarTraduccion, leerTraduccion } from "../../services/configuracion";
import { db } from "../../services/firebase";
import {
  moderarEstadoReporte, ocultarReporteDelMapa, suscribirReportesCompletos, suscribirReportesPublicos,
} from "../../services/reportes";
import { listarAuditoria, listarTodosLosUsuarios, registrarAuditoria, usuariosACsv, type EntradaAuditoria } from "../../services/usuarios";
import {
  aCsv, Cargando, descargarArchivo, estiloCampo, formatoFecha, intentar, Mensaje, nombreMunicipio, Tarjeta, useMunicipios, useTx, type Aviso,
} from "./ui";

// ---------------------------------------------------------------- Moderación

const COLOR_ESTADO: Record<EstadoReporte, string> = {
  pendiente: "bg-slate-100 text-slate-800 border-slate-300",
  validado_ia: "bg-emerald-100 text-emerald-900 border-emerald-300",
  dudoso: "bg-amber-100 text-amber-900 border-amber-300",
  rechazado_ia: "bg-rose-100 text-rose-900 border-rose-300",
  atendido: "bg-sky-100 text-sky-900 border-sky-300",
};

export const ModeracionAdmin: React.FC = () => {
  const tx = useTx();
  const { t } = useI18n();
  const municipios = useMunicipios();
  const nombres = useMemo(() => new Map(municipios.map((m) => [m.id, nombreMunicipio(m)])), [municipios]);
  const [reportes, setReportes] = useState<ReporteCiudadano[] | null>(null);
  const [publicos, setPublicos] = useState<Set<string>>(new Set());
  const [filtro, setFiltro] = useState<EstadoReporte | "revisar" | "todos">("revisar");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [foto, setFoto] = useState<string | null>(null);

  useEffect(() => {
    const a = suscribirReportesCompletos(setReportes);
    const b = suscribirReportesPublicos((l: ReportePublico[]) => setPublicos(new Set(l.map((r) => r.id))));
    return () => {
      a();
      b();
    };
  }, []);

  const visibles = useMemo(() => (reportes ?? []).filter((r) =>
    filtro === "todos" ? true : filtro === "revisar" ? (r.estado === "dudoso" || r.estado === "pendiente") : r.estado === filtro
  ), [reportes, filtro]);

  if (!reportes) return <Cargando />;

  const accion = async (r: ReporteCiudadano, tipo: "confirmar" | "descartar" | "ocultar") => {
    if (tipo === "ocultar" && !window.confirm(tx("¿Quitar este reporte del mapa público? El reporte y su foto se conservan para el Tablero.", "Remove this report from the public map? The report and its photo are kept for the Dashboard."))) return;
    setOcupado(r.id);
    const enMapa = publicos.has(r.id);
    setAviso(await intentar(async () => {
      if (tipo === "ocultar") await ocultarReporteDelMapa(r.id);
      else await moderarEstadoReporte(r.id, tipo === "confirmar" ? "validado_ia" : "rechazado_ia", enMapa);
      await registrarAuditoria(`reporte_${tipo}`, r.id, { estado_previo: r.estado, municipio: r.municipio_id });
    }, tipo === "ocultar" ? tx("Reporte quitado del mapa.", "Report removed from the map.") : tx("Estado actualizado.", "Status updated.")));
    setOcupado(null);
  };

  return (
    <Tarjeta titulo={tx("Moderación de reportes ciudadanos", "Citizen report moderation")}
      descripcion={tx(
        "La IA hace una primera evaluación de cada foto. Aquí se confirman o descartan los dudosos y se quitan del mapa público los reportes inapropiados (fotos de personas, datos personales, contenido falso). Los reportes descartados no cuentan en la señal de campo.",
        "AI makes a first assessment of each photo. Here you confirm or discard doubtful ones and remove inappropriate reports from the public map (photos of people, personal data, fake content). Discarded reports do not count in the field signal."
      )}>
      <div className="flex flex-wrap gap-2">
        {(["revisar", "todos", "pendiente", "dudoso", "validado_ia", "rechazado_ia", "atendido"] as const).map((e) => (
          <button key={e} type="button" onClick={() => setFiltro(e)} data-ayuda={e === "revisar" ? tx("Reportes pendientes o que la IA marcó como dudosos: los que conviene revisar.", "Pending reports or ones AI marked as doubtful: the ones worth reviewing.") : tx("Muestra solo los reportes en este estado.", "Shows only reports in this status.")}
            className={`min-h-[36px] px-3 rounded-full border text-xs font-bold ${filtro === e ? "bg-[#0E5A6B] text-white border-[#0E5A6B]" : "bg-white text-slate-700 border-slate-300"}`}>
            {e === "revisar" ? tx("Por revisar", "To review") : e === "todos" ? tx("Todos", "All") : t(`tablero.estados.${e}`)}
            {" "}({e === "todos" ? reportes.length : e === "revisar" ? reportes.filter((r) => r.estado === "dudoso" || r.estado === "pendiente").length : reportes.filter((r) => r.estado === e).length})
          </button>
        ))}
      </div>
      <Mensaje aviso={aviso} />
      {visibles.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-600">{tx("Nada por revisar.", "Nothing to review.")}</p>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibles.slice(0, 200).map((r) => (
            <li key={r.id} className="rounded-xl border border-slate-200 overflow-hidden flex">
              {r.foto_url ? (
                <button type="button" onClick={() => setFoto(r.foto_url)} data-ayuda={tx("Ve la foto en grande.", "Shows the photo full size.")} className="w-28 shrink-0 bg-slate-100" aria-label={tx("Ampliar foto", "Enlarge photo")}>
                  <img src={r.foto_url} alt="" referrerPolicy="no-referrer" loading="lazy" className="w-28 h-full object-cover" />
                </button>
              ) : <div className="w-28 shrink-0 bg-slate-100" />}
              <div className="p-3 flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${COLOR_ESTADO[r.estado]}`}>{t(`tablero.estados.${r.estado}`)}</span>
                  {!publicos.has(r.id) && <span className="px-2 py-0.5 rounded-full border border-slate-300 bg-slate-100 text-[10px] font-bold text-slate-700">{tx("Fuera del mapa", "Not on map")}</span>}
                </div>
                <div className="text-xs font-semibold text-slate-900">{t(`reportar.tipos.${r.tipo}`)} · {nombres.get(r.municipio_id) ?? r.municipio_id}</div>
                <div className="text-[11px] text-slate-600">{formatoFecha(r.creado_en)}{r.colonia_nombre ? ` · ${r.colonia_nombre}` : ""}</div>
                {r.ia.explicacion && <div className="text-[11px] text-slate-600 line-clamp-2">IA ({Math.round(r.ia.confianza * 100)}%): {r.ia.explicacion}</div>}
                {r.comentario && <div className="text-[11px] text-slate-800 line-clamp-2">“{r.comentario}”</div>}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button type="button" disabled={ocupado === r.id || r.estado === "validado_ia"} onClick={() => void accion(r, "confirmar")} data-ayuda={tx("Confirma que es un criadero real: cuenta en la señal de campo del municipio.", "Confirms it is a real breeding site: counts in the municipality's field signal.")}
                    className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold disabled:opacity-40"><Check className="w-3.5 h-3.5" />{tx("Confirmar", "Confirm")}</button>
                  <button type="button" disabled={ocupado === r.id || r.estado === "rechazado_ia"} onClick={() => void accion(r, "descartar")} data-ayuda={tx("Descarta el reporte: deja de contar en la señal de campo (sigue visible en el mapa salvo que lo quites).", "Discards the report: it stops counting in the field signal (still on the map unless removed).")}
                    className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-rose-300 text-rose-800 text-[11px] font-semibold disabled:opacity-40"><X className="w-3.5 h-3.5" />{tx("Descartar", "Discard")}</button>
                  {publicos.has(r.id) && (
                    <button type="button" disabled={ocupado === r.id} onClick={() => void accion(r, "ocultar")} data-ayuda={tx("Quita el reporte del mapa público (fotos de personas, datos personales o contenido falso). El reporte completo se conserva.", "Removes the report from the public map (photos of people, personal data or fake content). The full report is kept.")}
                      className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-slate-700 text-[11px] font-semibold"><EyeOff className="w-3.5 h-3.5" />{tx("Quitar del mapa", "Remove from map")}</button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {foto && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4" onClick={() => setFoto(null)}>
          <img src={foto} alt="" referrerPolicy="no-referrer" className="max-h-[85vh] max-w-full rounded-xl" />
        </div>
      )}
    </Tarjeta>
  );
};

// ---------------------------------------------------------------- Bitácora

const ACCIONES: Record<string, [string, string]> = {
  aprobar: ["Aprobó acceso", "Approved access"], rechazar: ["Rechazó solicitud", "Rejected request"],
  suspender: ["Suspendió", "Suspended"], reactivar: ["Reactivó", "Reactivated"], desactivar: ["Desactivó", "Deactivated"],
  editar: ["Editó usuario", "Edited user"], alta_directa: ["Dio de alta", "Created user"],
  reporte_confirmar: ["Confirmó reporte", "Confirmed report"], reporte_descartar: ["Descartó reporte", "Discarded report"],
  reporte_ocultar: ["Quitó reporte del mapa", "Removed report from map"], corrida: ["Lanzó corrida", "Started run"],
  exportar: ["Exportó datos", "Exported data"],
};

export const AuditoriaAdmin: React.FC = () => {
  const tx = useTx();
  const [lista, setLista] = useState<EntradaAuditoria[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    listarAuditoria(1000).then(setLista).catch(() => setLista([]));
  }, []);
  const visibles = useMemo(() => {
    const b = q.trim().toLowerCase();
    return (lista ?? []).filter((e) => !b || [e.admin_email, e.accion, e.objetivo, e.detalle].some((x) => x.toLowerCase().includes(b)));
  }, [lista, q]);
  if (!lista) return <Cargando />;
  const nombre = (a: string) => (ACCIONES[a] ? tx(...ACCIONES[a]) : a.startsWith("config_") ? tx("Cambió configuración", "Changed settings") + ` (${a.slice(7)})` : a);
  return (
    <Tarjeta titulo={tx("Bitácora de auditoría", "Audit log")}
      descripcion={tx("Registro de cada acción de los administradores (quién, cuándo y qué). Nadie puede editarla ni borrarla.", "Record of every administrator action (who, when, what). Nobody can edit or delete it.")}
      acciones={
        <button type="button" data-ayuda={tx("Descarga en CSV las entradas visibles de la bitácora.", "Downloads the visible audit entries as CSV.")} onClick={() => descargarArchivo("bitacora.csv", aCsv(["fecha", "administrador", "accion", "objetivo", "detalle"],
          visibles.map((e) => [e.creado_en, e.admin_email, e.accion, e.objetivo, e.detalle])))}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800"><Download className="w-4 h-4" /> CSV</button>
      }>
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input className={`${estiloCampo} pl-9`} placeholder={tx("Buscar…", "Search…")} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {visibles.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-600">{tx("Sin registros todavía.", "No entries yet.")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-slate-600 border-b border-slate-200">
              <th className="py-2 pr-3">{tx("Fecha", "Date")}</th><th className="py-2 pr-3">{tx("Administrador", "Administrator")}</th>
              <th className="py-2 pr-3">{tx("Acción", "Action")}</th><th className="py-2 pr-3">{tx("Sobre", "Target")}</th><th className="py-2">{tx("Detalle", "Detail")}</th>
            </tr></thead>
            <tbody>
              {visibles.map((e) => (
                <tr key={e.id} className="border-b border-slate-100 align-top">
                  <td className="py-2 pr-3 whitespace-nowrap">{formatoFecha(e.creado_en)}</td>
                  <td className="py-2 pr-3 font-mono break-all">{e.admin_email}</td>
                  <td className="py-2 pr-3 font-semibold">{nombre(e.accion)}</td>
                  <td className="py-2 pr-3 font-mono break-all">{e.objetivo}</td>
                  <td className="py-2 text-slate-600 break-all max-w-[360px]">{e.detalle.slice(0, 300)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
};

// ---------------------------------------------------------------- Traducción maya

function clavesValidas(obj: Record<string, unknown>, prefijo = ""): Set<string> {
  const s = new Set<string>();
  for (const [k, v] of Object.entries(obj)) {
    const c = prefijo ? `${prefijo}.${k}` : k;
    if (typeof v === "string") s.add(c);
    else if (v && typeof v === "object") clavesValidas(v as Record<string, unknown>, c).forEach((x) => s.add(x));
  }
  return s;
}

export const TraduccionAdmin: React.FC = () => {
  const tx = useTx();
  const [actuales, setActuales] = useState<Record<string, string> | null>(null);
  const [propuesta, setPropuesta] = useState<{ archivo: string; textos: Record<string, string>; omitidas: number } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  useEffect(() => {
    leerTraduccion().then(setActuales).catch(() => setActuales({}));
  }, []);
  if (!actuales) return <Cargando />;

  const leerArchivo = async (f: File) => {
    setAviso(null);
    const filas = leerCsv((await f.text()).replace(/^\uFEFF/, ""));
    const enc = (filas[0] ?? []).map((x) => x.trim().toLowerCase());
    const iClave = enc.indexOf("clave");
    const iRev = enc.indexOf("maya_revisado");
    if (iClave < 0 || iRev < 0) {
      setAviso({ ok: false, texto: tx("El archivo debe tener las columnas «clave» y «maya_revisado» (use la plantilla docs/traduccion_maya.csv).", "The file needs the «clave» and «maya_revisado» columns (use the docs/traduccion_maya.csv template).") });
      return;
    }
    const validas = clavesValidas(es as Record<string, unknown>);
    const textos: Record<string, string> = {};
    let omitidas = 0;
    for (const fila of filas.slice(1)) {
      const clave = (fila[iClave] ?? "").trim();
      const texto = (fila[iRev] ?? "").trim();
      if (!clave || !texto) continue;
      if (!validas.has(clave) || texto.length > 2000) { omitidas++; continue; }
      textos[clave] = texto;
    }
    setPropuesta({ archivo: f.name, textos, omitidas });
  };

  return (
    <Tarjeta titulo={tx("Traducción al maya yucateco", "Yucatec Maya translation")}
      descripcion={tx(
        "Suba el CSV revisado por hablantes nativos (plantilla en docs/traduccion_maya.csv; se llena la columna «maya_revisado»). Los textos revisados se aplican al instante en la app, sin publicar una versión nueva. Lo que no tenga revisión sigue con la traducción actual.",
        "Upload the CSV reviewed by native speakers (template at docs/traduccion_maya.csv; fill the «maya_revisado» column). Reviewed texts apply instantly in the app without publishing a new version. Anything without a review keeps the current translation."
      )}>
      <p className="text-sm text-slate-700">{tx("Textos revisados en uso", "Reviewed texts in use")}: <b>{Object.keys(actuales).length}</b></p>
      <label data-ayuda={tx("Elige el CSV con la columna «maya_revisado» llena. Antes de aplicarlo verás un resumen.", "Pick the CSV with the «maya_revisado» column filled in. You will see a summary before applying it.")} className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800 cursor-pointer w-fit">
        <FileUp className="w-4 h-4" /> {tx("Elegir CSV revisado", "Choose reviewed CSV")}
        <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0] && void leerArchivo(e.target.files[0])} />
      </label>
      {propuesta && (
        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
          <p className="text-sm text-slate-800">
            <b>{propuesta.archivo}</b>: {Object.keys(propuesta.textos).length} {tx("textos revisados", "reviewed texts")}
            {propuesta.omitidas > 0 && <> · {propuesta.omitidas} {tx("filas omitidas (clave inexistente)", "rows skipped (unknown key)")}</>}
          </p>
          <ul className="max-h-48 overflow-y-auto text-xs space-y-1">
            {Object.entries(propuesta.textos).slice(0, 50).map(([k, v]) => (
              <li key={k}><span className="font-mono text-slate-500">{k}</span> → {v}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" data-ayuda={tx("Aplica estos textos en maya en toda la app de inmediato. Reemplaza la revisión cargada antes.", "Applies these Maya texts across the app right away. Replaces the previously loaded review.")} disabled={guardando || !Object.keys(propuesta.textos).length} onClick={async () => {
              setGuardando(true);
              const r = await intentar(() => guardarTraduccion(propuesta.textos, propuesta.archivo), tx("Traducción aplicada.", "Translation applied."));
              if (r?.ok) { setActuales(propuesta.textos); setPropuesta(null); }
              setAviso(r);
              setGuardando(false);
            }} className="min-h-[44px] px-4 rounded-xl bg-[#0E5A6B] text-white text-sm font-semibold disabled:opacity-60">
              {tx("Aplicar (reemplaza la revisión anterior)", "Apply (replaces previous review)")}
            </button>
            <button type="button" data-ayuda={tx("Descarta el archivo elegido sin aplicar nada.", "Discards the chosen file without applying anything.")} onClick={() => setPropuesta(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold">{tx("Cancelar", "Cancel")}</button>
          </div>
        </div>
      )}
      {Object.keys(actuales).length > 0 && !propuesta && (
        <button type="button" data-ayuda={tx("Descarga en CSV los textos en maya que están en uso.", "Downloads the Maya texts in use as CSV.")} onClick={() => descargarArchivo("traduccion_maya_revisada.csv",
          aCsv(["clave", "maya_revisado"], Object.entries(actuales).sort().map(([k, v]) => [k, v])))}
          className="inline-flex items-center gap-2 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 w-fit">
          <Download className="w-4 h-4" /> {tx("Descargar la revisión en uso", "Download the review in use")}
        </button>
      )}
      <Mensaje aviso={aviso} />
    </Tarjeta>
  );
};

// ---------------------------------------------------------------- Exportaciones

async function coleccion(nombre: string): Promise<Record<string, unknown>[]> {
  const snap = await getDocs(collection(db, nombre));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

const plano = (v: unknown): string => {
  if (v && typeof v === "object" && "toDate" in (v as object)) return (v as { toDate: () => Date }).toDate().toISOString();
  if (Array.isArray(v) || (v && typeof v === "object")) return JSON.stringify(v);
  return String(v ?? "");
};

function aCsvGenerico(docs: Record<string, unknown>[], excluir: string[] = []): string {
  const cols = [...new Set(docs.flatMap((d) => Object.keys(d)))].filter((c) => !excluir.includes(c)).sort((a, b) => (a === "id" ? -1 : b === "id" ? 1 : a.localeCompare(b)));
  return aCsv(cols, docs.map((d) => cols.map((c) => plano(d[c]))));
}

export const ExportacionesAdmin: React.FC = () => {
  const tx = useTx();
  const municipios = useMunicipios();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const hoy = new Date().toISOString().slice(0, 10);

  const exportar = async (id: string, fn: () => Promise<string>) => {
    setOcupado(id);
    setAviso(await intentar(async () => {
      descargarArchivo(`vigivector_${id}_${hoy}.csv`, await fn());
      await registrarAuditoria("exportar", id);
    }, tx("Archivo descargado.", "File downloaded.")));
    setOcupado(null);
  };

  const opciones: { id: string; es: string; en: string; desc: [string, string]; fn: () => Promise<string> }[] = [
    { id: "reportes", es: "Reportes ciudadanos (completos)", en: "Citizen reports (full)", desc: ["Incluye ubicación exacta, comentario y enlace a la foto. Contiene datos sensibles: no los comparta.", "Includes exact location, comment and photo link. Sensitive data: do not share."],
      fn: async () => aCsvGenerico(await coleccion("reportes")) },
    { id: "brigadas_acciones", es: "Acciones de brigada", en: "Brigade actions", desc: ["Descacharrización, nebulización, control larvario… por colonia.", "Clean-ups, fogging, larval control… by neighbourhood."],
      fn: async () => aCsvGenerico(await coleccion("brigadas_acciones")) },
    { id: "brigadas_cargas", es: "Cargas entomológicas", en: "Entomological uploads", desc: ["Ovitrampas y encuestas larvarias cargadas desde el Tablero.", "Ovitraps and larval surveys uploaded from the Dashboard."],
      fn: async () => aCsvGenerico(await coleccion("brigadas_cargas")) },
    { id: "usuarios", es: "Usuarios", en: "Users", desc: ["Nombre, correo, rol, estado, municipios e institución (sin tokens de dispositivos).", "Name, email, role, status, municipalities and institution (no device tokens)."],
      fn: async () => usuariosACsv(await listarTodosLosUsuarios(), new Map(municipios.map((m) => [m.id, nombreMunicipio(m)]))) },
    { id: "auditoria", es: "Bitácora de auditoría", en: "Audit log", desc: ["Todas las acciones de administración.", "Every administration action."],
      fn: async () => aCsv(["fecha", "administrador", "accion", "objetivo", "detalle"], (await listarAuditoria(5000)).map((e) => [e.creado_en, e.admin_email, e.accion, e.objetivo, e.detalle])) },
  ];

  return (
    <Tarjeta titulo={tx("Exportaciones", "Exports")}
      descripcion={tx(
        "Descargas en CSV (UTF-8, se abren en Excel) de lo que se guarda en la plataforma. Los datos del modelo (pronósticos, histórico, métricas) son públicos y están en Conóceme → Descargas.",
        "CSV downloads (UTF-8, open in Excel) of what is stored in the platform. Model data (forecasts, history, metrics) are public in About → Downloads."
      )}>
      <ul className="divide-y divide-slate-100">
        {opciones.map((o) => (
          <li key={o.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-slate-900">{tx(o.es, o.en)}</div>
              <div className="text-xs text-slate-600">{tx(...o.desc)}</div>
            </div>
            <button type="button" disabled={ocupado !== null} onClick={() => void exportar(o.id, o.fn)} data-ayuda={tx(`Descarga «${o.es}» en CSV. Queda registrado en la bitácora.`, `Downloads «${o.en}» as CSV. Recorded in the audit log.`)}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800 disabled:opacity-60">
              <Download className="w-4 h-4" /> {ocupado === o.id ? tx("Preparando…", "Preparing…") : "CSV"}
            </button>
          </li>
        ))}
      </ul>
      <Mensaje aviso={aviso} />
    </Tarjeta>
  );
};
