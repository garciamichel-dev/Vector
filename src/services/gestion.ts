/**
 * Servicios de gestión municipal: acciones de brigada, preferencias de avisos, asignación de
 * municipios a usuarios y metadatos de publicación (autores de la cita).
 */
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import type { AccionBrigada, PreferenciasAvisos, Publicacion, TipoAccionBrigada } from "../data/types";
import { auth, db, handleFirestoreError, OperationType } from "./firebase";

function aIso(val: unknown): string {
  if (val && typeof (val as { toDate?: () => Date }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof val === "string" ? val : new Date().toISOString();
}

export interface NuevaAccion {
  fecha: string;
  municipio_id: string;
  ageb_id?: string;
  ageb_nombre?: string;
  tipo: TipoAccionBrigada;
  viviendas_visitadas?: number;
  criaderos_eliminados?: number;
  notas?: string;
}

/** Registra una acción de campo. Con la persistencia de Firestore, funciona sin conexión y se envía después. */
export async function registrarAccionBrigada(a: NuevaAccion): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error("Debes iniciar sesión para registrar acciones.");
  const id = `acc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const datos: Record<string, unknown> = {
    creado_en: serverTimestamp(),
    usuario_uid: user.uid,
    fecha: a.fecha,
    municipio_id: a.municipio_id,
    tipo: a.tipo,
  };
  if (a.ageb_id) datos.ageb_id = a.ageb_id.slice(0, 20);
  if (a.ageb_nombre) datos.ageb_nombre = a.ageb_nombre.slice(0, 160);
  if (a.viviendas_visitadas !== undefined) datos.viviendas_visitadas = Math.max(0, Math.round(a.viviendas_visitadas));
  if (a.criaderos_eliminados !== undefined) datos.criaderos_eliminados = Math.max(0, Math.round(a.criaderos_eliminados));
  if (a.notas?.trim()) datos.notas = a.notas.trim().slice(0, 500);
  // No se espera la confirmación del servidor: sin conexión, Firestore la guarda y la envía al reconectar
  const escritura = setDoc(doc(db, "brigadas_acciones", id), datos).catch((error) =>
    handleFirestoreError(error, OperationType.CREATE, `brigadas_acciones/${id}`)
  );
  if (navigator.onLine) await escritura;
  return id;
}

export async function listarAccionesBrigada(municipioId: string, maximo = 100): Promise<AccionBrigada[]> {
  const path = "brigadas_acciones";
  try {
    // Solo filtro por municipio (sin índice compuesto); se ordena en el navegador
    const q = query(collection(db, path), where("municipio_id", "==", municipioId), limit(500));
    const snap = await getDocs(q);
    const lista = snap.docs.map((d) => {
      const x = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        creado_en: aIso(x.creado_en),
        usuario_uid: String(x.usuario_uid ?? ""),
        fecha: String(x.fecha ?? ""),
        municipio_id: String(x.municipio_id ?? ""),
        ageb_id: x.ageb_id ? String(x.ageb_id) : undefined,
        ageb_nombre: x.ageb_nombre ? String(x.ageb_nombre) : undefined,
        tipo: x.tipo as TipoAccionBrigada,
        viviendas_visitadas: typeof x.viviendas_visitadas === "number" ? x.viviendas_visitadas : undefined,
        criaderos_eliminados: typeof x.criaderos_eliminados === "number" ? x.criaderos_eliminados : undefined,
        notas: x.notas ? String(x.notas) : undefined,
      };
    });
    return lista.sort((a, b) => (a.fecha < b.fecha ? 1 : -1)).slice(0, maximo);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function guardarPreferenciasAvisos(uid: string, avisos: PreferenciasAvisos, telefono: string): Promise<void> {
  try {
    await updateDoc(doc(db, "usuarios", uid), { avisos, telefono: telefono.trim().slice(0, 20) });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `usuarios/${uid}`);
  }
}

export async function agregarTokenPush(uid: string, token: string): Promise<void> {
  try {
    await updateDoc(doc(db, "usuarios", uid), { tokens_push: arrayUnion(token) });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `usuarios/${uid}`);
  }
}

export async function asignarMunicipios(uid: string, municipios: string[]): Promise<void> {
  try {
    await updateDoc(doc(db, "usuarios", uid), { municipios: [...new Set(municipios)].slice(0, 130) });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `usuarios/${uid}`);
  }
}

export async function leerPublicacion(): Promise<Publicacion | null> {
  try {
    const d = await getDoc(doc(db, "config", "publicacion"));
    return d.exists() ? (d.data() as Publicacion) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, "config/publicacion");
  }
}

export async function guardarPublicacion(p: Publicacion): Promise<void> {
  try {
    await setDoc(doc(db, "config", "publicacion"), {
      ...(p.titulo ? { titulo: p.titulo.slice(0, 300) } : {}),
      ...(p.descripcion ? { descripcion: p.descripcion.slice(0, 3000) } : {}),
      autores: p.autores.slice(0, 40).map((a) => ({
        titulo: (a.titulo ?? "").slice(0, 20),
        nombres: a.nombres.trim().slice(0, 120),
        apellidos: a.apellidos.trim().slice(0, 120),
        institucion: (a.institucion ?? "").trim().slice(0, 200),
        orcid: (a.orcid ?? "").trim().slice(0, 40),
      })),
      ...(p.palabras_clave ? { palabras_clave: p.palabras_clave.slice(0, 20) } : {}),
      doi: (p.doi ?? "").trim().slice(0, 100),
      actualizado_en: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "config/publicacion");
  }
}
