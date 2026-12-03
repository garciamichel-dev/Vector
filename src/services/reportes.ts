import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import type {
  BrigadaCarga,
  BrigadaRegistro,
  EstadoReporte,
  EvaluacionIA,
  ReporteCiudadano,
  ReportePublico,
  RolUsuario,
  TipoCriadero,
  UsuarioPerfil,
} from "../data/types";
import { redondearUbicacionPublica } from "../utils/geo";
import { auth, db, handleFirestoreError, OperationType } from "./firebase";
import { analizarFotoCriadero } from "./gemini";
import { subirFotoReporte } from "./storage";

function timestampAFechaIso(val: unknown): string {
  if (val && typeof (val as { toDate?: () => Date }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  return new Date().toISOString();
}

export function generarIdReporte(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `rep_${Date.now()}_${rand}`;
}

export function estadoDesdeEvaluacionIA(ia: EvaluacionIA | null): EstadoReporte {
  if (!ia) return "pendiente";
  if (ia.es_criadero && ia.confianza >= 0.7) return "validado_ia";
  if (!ia.es_criadero && ia.confianza >= 0.7) return "rechazado_ia";
  return "dudoso";
}

export interface EnvioReporteInput {
  id?: string;
  blob: Blob;
  base64SinPrefijo: string;
  mimeType: string;
  lat: number;
  lng: number;
  tipo: TipoCriadero;
  comentario: string;
  municipio_id: string;
  colonia_id: string;
  colonia_nombre?: string;
  language: "es" | "en" | "yua";
}

/** Envía un reporte ciudadano: analiza con Gemini, sube foto y escribe atómicamente en Firestore. */
export async function enviarReporteCiudadano(
  input: EnvioReporteInput
): Promise<ReporteCiudadano> {
  const reporteId = input.id ?? generarIdReporte();
  const { lat_publica, lng_publica } = redondearUbicacionPublica(input.lat, input.lng);

  // 1. Subir fotografía (Storage con respaldo en servidor)
  const foto_url = await subirFotoReporte(
    input.blob,
    input.mimeType,
    reporteId,
    input.base64SinPrefijo
  );

  // 2. Revisar fotografía con Gemini en el servidor
  let ia: EvaluacionIA = {
    es_criadero: true,
    confianza: 0.5,
    tipo_detectado: "Revisión manual pendiente",
    explicacion: "No fue posible completar la evaluación automática en este momento.",
  };
  let estado: EstadoReporte = "pendiente";

  try {
    ia = await analizarFotoCriadero({
      imageBase64: input.base64SinPrefijo,
      mimeType: input.mimeType,
      tipoSugerido: input.tipo,
      language: input.language,
    });
    estado = estadoDesdeEvaluacionIA(ia);
  } catch (err) {
    console.warn("Revisión IA diferida a revisión municipal:", err);
  }

  // 3. Escritura atómica en reportes/{id} y reportes_publicos/{id}
  const batch = writeBatch(db);
  const privadoRef = doc(db, "reportes", reporteId);
  const publicoRef = doc(db, "reportes_publicos", reporteId);

  const comentarioLimpio = input.comentario.trim().slice(0, 500);
  const coloniaNombreLimpio = (input.colonia_nombre ?? "").trim().slice(0, 120);

  batch.set(privadoRef, {
    creado_en: serverTimestamp(),
    lat: Number(input.lat.toFixed(6)),
    lng: Number(input.lng.toFixed(6)),
    lat_publica,
    lng_publica,
    foto_url,
    tipo: input.tipo,
    comentario: comentarioLimpio,
    estado,
    ia: {
      es_criadero: Boolean(ia.es_criadero),
      confianza: Number(ia.confianza.toFixed(2)),
      tipo_detectado: ia.tipo_detectado.slice(0, 120),
      explicacion: ia.explicacion.slice(0, 500),
    },
    municipio_id: input.municipio_id,
    colonia_id: input.colonia_id,
    ...(coloniaNombreLimpio ? { colonia_nombre: coloniaNombreLimpio } : {}),
  });

  batch.set(publicoRef, {
    creado_en: serverTimestamp(),
    lat_publica,
    lng_publica,
    tipo: input.tipo,
    estado,
    municipio_id: input.municipio_id,
    colonia_id: input.colonia_id,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reportes/${reporteId}`);
  }

  return {
    id: reporteId,
    creado_en: new Date().toISOString(),
    lat: input.lat,
    lng: input.lng,
    lat_publica,
    lng_publica,
    foto_url,
    tipo: input.tipo,
    comentario: comentarioLimpio,
    estado,
    ia,
    municipio_id: input.municipio_id,
    colonia_id: input.colonia_id,
    colonia_nombre: coloniaNombreLimpio || undefined,
  };
}

/** Listener en tiempo real para reportes públicos (ubicaciones aproximadas ~100 m). */
export function suscribirReportesPublicos(
  onData: (reportes: ReportePublico[]) => void
): Unsubscribe {
  const path = "reportes_publicos";
  const q = query(collection(db, path), orderBy("creado_en", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      const lista: ReportePublico[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          creado_en: timestampAFechaIso(data.creado_en),
          lat_publica: Number(data.lat_publica ?? 20.9674),
          lng_publica: Number(data.lng_publica ?? -89.5926),
          tipo: (data.tipo as TipoCriadero) ?? "otro",
          estado: (data.estado as EstadoReporte) ?? "pendiente",
          municipio_id: String(data.municipio_id ?? "31050"),
          colonia_id: String(data.colonia_id ?? "31050-000"),
        };
      });
      onData(lista);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

/** Listener en tiempo real para reportes completos (solo municipio/admin). */
export function suscribirReportesCompletos(
  onData: (reportes: ReporteCiudadano[]) => void
): Unsubscribe {
  const path = "reportes";
  const q = query(collection(db, path), orderBy("creado_en", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      const lista: ReporteCiudadano[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const iaRaw = (data.ia ?? {}) as Record<string, unknown>;
        return {
          id: d.id,
          creado_en: timestampAFechaIso(data.creado_en),
          lat: Number(data.lat ?? 20.9674),
          lng: Number(data.lng ?? -89.5926),
          lat_publica: Number(data.lat_publica ?? 20.9674),
          lng_publica: Number(data.lng_publica ?? -89.5926),
          foto_url: String(data.foto_url ?? ""),
          tipo: (data.tipo as TipoCriadero) ?? "otro",
          comentario: String(data.comentario ?? ""),
          estado: (data.estado as EstadoReporte) ?? "pendiente",
          ia: {
            es_criadero: Boolean(iaRaw.es_criadero),
            confianza: Number(iaRaw.confianza ?? 0),
            tipo_detectado: String(iaRaw.tipo_detectado ?? ""),
            explicacion: String(iaRaw.explicacion ?? ""),
          },
          municipio_id: String(data.municipio_id ?? "31050"),
          colonia_id: String(data.colonia_id ?? "31050-000"),
          colonia_nombre: typeof data.colonia_nombre === "string" ? data.colonia_nombre : undefined,
        };
      });
      onData(lista);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

/** Cambia el estado de un reporte (Validar, Rechazar, Atendido) de forma atómica. */
export async function actualizarEstadoReporte(
  reporteId: string,
  nuevoEstado: EstadoReporte
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, "reportes", reporteId), { estado: nuevoEstado });
  batch.update(doc(db, "reportes_publicos", reporteId), { estado: nuevoEstado });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reportes/${reporteId}`);
  }
}

/** Moderación (administradores): cambia el estado aunque el reporte ya no esté en el mapa público. */
export async function moderarEstadoReporte(reporteId: string, nuevoEstado: EstadoReporte, enMapa: boolean): Promise<void> {
  if (enMapa) return actualizarEstadoReporte(reporteId, nuevoEstado);
  try {
    await updateDoc(doc(db, "reportes", reporteId), { estado: nuevoEstado });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reportes/${reporteId}`);
  }
}

/** Quita un reporte del mapa público (el reporte completo, con su foto, se conserva). */
export async function ocultarReporteDelMapa(reporteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "reportes_publicos", reporteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `reportes_publicos/${reporteId}`);
  }
}

/** Guarda una carga validada de brigadas (ovitrampas/encuestas larvarias). */
export async function guardarCargaBrigadas(
  archivoNombre: string,
  registros: BrigadaRegistro[]
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error("Debes iniciar sesión para guardar cargas de brigadas.");
  const cargaId = `brig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const batch = writeBatch(db);
  batch.set(doc(db, "brigadas_cargas", cargaId), {
    creado_en: serverTimestamp(),
    usuario_uid: user.uid,
    usuario_email: user.email ?? "",
    archivo_nombre: archivoNombre.slice(0, 180),
    total_registros: registros.length,
    registros: registros.slice(0, 500),
  });
  try {
    await batch.commit();
    return cargaId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `brigadas_cargas/${cargaId}`);
  }
}

export async function listarCargasBrigadas(): Promise<BrigadaCarga[]> {
  const path = "brigadas_cargas";
  try {
    const q = query(collection(db, path), orderBy("creado_en", "desc"));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        creado_en: timestampAFechaIso(data.creado_en),
        usuario_uid: String(data.usuario_uid ?? ""),
        usuario_email: String(data.usuario_email ?? ""),
        archivo_nombre: String(data.archivo_nombre ?? ""),
        total_registros: Number(data.total_registros ?? 0),
        registros: (Array.isArray(data.registros) ? data.registros : []) as BrigadaRegistro[],
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listarUsuarios(): Promise<UsuarioPerfil[]> {
  const path = "usuarios";
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        uid: d.id,
        email: String(data.email ?? ""),
        nombre: String(data.nombre ?? ""),
        rol: (data.rol as RolUsuario) ?? "ciudadano",
        creado_en: timestampAFechaIso(data.creado_en),
        municipios: Array.isArray(data.municipios) ? (data.municipios as string[]) : [],
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function actualizarRolUsuario(uid: string, rol: RolUsuario): Promise<void> {
  const path = `usuarios/${uid}`;
  try {
    await updateDoc(doc(db, "usuarios", uid), { rol });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
