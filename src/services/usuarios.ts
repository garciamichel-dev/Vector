/**
 * Gestión de usuarios y accesos.
 *
 * Flujo: la persona se registra (correo o Google) → verifica su correo → llena la solicitud (rol,
 * municipios, institución, cargo, teléfono) → queda "pendiente" → un administrador la aprueba (puede
 * cambiar el rol y los municipios), la rechaza, o más adelante la suspende, edita o desactiva.
 * Los administradores también pueden dar de alta a una persona directamente: se crea su cuenta y le
 * llega un correo para elegir su contraseña.
 */
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import type { EstadoUsuario, RolUsuario, UsuarioPerfil } from "../data/types";
import { cabeceraAppCheck } from "./appcheck";
import { ADMINS_PROTEGIDOS, aPerfil, auth, db, handleFirestoreError, OperationType } from "./firebase";

export const esProtegido = (email?: string) => !!email && ADMINS_PROTEGIDOS.includes(email.toLowerCase());

async function llamarServidor(ruta: string, cuerpo: Record<string, unknown>): Promise<void> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return;
  try {
    await fetch(ruta, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await cabeceraAppCheck()) },
      body: JSON.stringify(cuerpo),
    });
  } catch {
    /* el aviso por correo es complementario: si falla, la solicitud ya quedó guardada */
  }
}

// ---------------------------------------------------------------- Solicitante

export interface DatosSolicitud {
  nombre: string;
  institucion: string;
  cargo: string;
  telefono: string;
  rol: Exclude<RolUsuario, "ciudadano">;
  municipios: string[];
}

export async function enviarSolicitudAcceso(uid: string, d: DatosSolicitud): Promise<void> {
  try {
    await updateDoc(doc(db, "usuarios", uid), {
      nombre: d.nombre.trim().slice(0, 120),
      institucion: d.institucion.trim().slice(0, 200),
      cargo: d.cargo.trim().slice(0, 120),
      telefono: d.telefono.trim().slice(0, 20),
      solicitud: { rol: d.rol, municipios: d.municipios.slice(0, 130) },
      solicitado_en: serverTimestamp(),
      estado: "pendiente",
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `usuarios/${uid}`);
  }
  await llamarServidor("/api/cuentas/solicitud", {});
}

// ---------------------------------------------------------------- Administración

export async function listarTodosLosUsuarios(): Promise<UsuarioPerfil[]> {
  try {
    const snap = await getDocs(collection(db, "usuarios"));
    return snap.docs.map((d) => aPerfil(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "usuarios");
  }
}

export async function registrarAuditoria(accion: string, objetivo: string, detalle: unknown = ""): Promise<void> {
  const u = auth.currentUser;
  if (!u) return;
  try {
    const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await setDoc(doc(db, "auditoria", id), {
      creado_en: serverTimestamp(),
      admin_uid: u.uid,
      admin_email: u.email ?? "",
      accion: accion.slice(0, 60),
      objetivo: objetivo.slice(0, 200),
      detalle: (typeof detalle === "string" ? detalle : JSON.stringify(detalle)).slice(0, 2000),
    });
  } catch (err) {
    console.warn("No se pudo registrar en la bitácora:", err);
  }
}

export interface EntradaAuditoria {
  id: string;
  creado_en: string;
  admin_email: string;
  accion: string;
  objetivo: string;
  detalle: string;
}

export async function listarAuditoria(maximo = 500): Promise<EntradaAuditoria[]> {
  try {
    const snap = await getDocs(query(collection(db, "auditoria"), orderBy("creado_en", "desc"), limit(maximo)));
    return snap.docs.map((d) => {
      const x = d.data() as Record<string, unknown>;
      const f = x.creado_en as { toDate?: () => Date } | undefined;
      return {
        id: d.id,
        creado_en: f?.toDate ? f.toDate().toISOString() : "",
        admin_email: String(x.admin_email ?? ""),
        accion: String(x.accion ?? ""),
        objetivo: String(x.objetivo ?? ""),
        detalle: String(x.detalle ?? ""),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, "auditoria");
  }
}

export interface CambiosUsuario {
  rol?: RolUsuario;
  estado?: EstadoUsuario;
  municipios?: string[];
  nombre?: string;
  institucion?: string;
  cargo?: string;
  telefono?: string;
  notas_admin?: string;
}

/** Aplica cambios de administrador a un usuario, los registra en la bitácora y, si es una decisión, avisa por correo. */
export async function actualizarUsuario(u: UsuarioPerfil, cambios: CambiosUsuario, accion: string): Promise<void> {
  if (esProtegido(u.email) && (cambios.rol !== undefined || cambios.estado !== undefined)) {
    throw new Error("Los administradores principales están protegidos: su rol y estado no se pueden cambiar desde la app.");
  }
  const datos: Record<string, unknown> = { ...cambios };
  if (cambios.estado !== undefined || cambios.rol !== undefined) {
    datos.decidido_por = (auth.currentUser?.email ?? "").slice(0, 200);
    datos.decidido_en = serverTimestamp();
  }
  for (const k of Object.keys(datos)) if (datos[k] === undefined) delete datos[k];
  try {
    await updateDoc(doc(db, "usuarios", u.uid), datos);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `usuarios/${u.uid}`);
  }
  await registrarAuditoria(accion, u.email, cambios);
  if (cambios.estado === "aprobado" || cambios.estado === "rechazado") {
    await llamarServidor("/api/cuentas/decision", { uid: u.uid });
  }
}

/**
 * Alta directa por un administrador: crea la cuenta (sin cerrar la sesión del administrador), su
 * perfil aprobado y envía a la persona un correo para elegir su contraseña.
 */
export async function crearUsuarioDirecto(d: {
  email: string;
  nombre: string;
  rol: Exclude<RolUsuario, "ciudadano">;
  municipios: string[];
  institucion: string;
  cargo: string;
  telefono: string;
}): Promise<string> {
  const email = d.email.trim().toLowerCase();
  const clave = (firebaseConfig as { apiKey: string }).apiKey;
  const base = "https://identitytoolkit.googleapis.com/v1/accounts";
  const temporal = `${crypto.randomUUID()}Aa1!`;
  const r = await fetch(`${base}:signUp?key=${clave}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: temporal, returnSecureToken: true }),
  });
  const res = (await r.json()) as { localId?: string; idToken?: string; error?: { message?: string } };
  if (!r.ok || !res.localId) {
    if (res.error?.message === "EMAIL_EXISTS") {
      throw new Error("Ese correo ya tiene cuenta. Búsquelo en la lista y edítelo o apruébelo desde ahí.");
    }
    throw new Error(`No se pudo crear la cuenta (${res.error?.message ?? r.status}).`);
  }
  // Correo de verificación (con la sesión temporal de la cuenta nueva) y de elección de contraseña
  if (res.idToken) {
    await fetch(`${base}:sendOobCode?key=${clave}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestType: "VERIFY_EMAIL", idToken: res.idToken }),
    }).catch(() => {});
  }
  await fetch(`${base}:sendOobCode?key=${clave}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestType: "PASSWORD_RESET", email }),
  }).catch(() => {});
  try {
    await setDoc(doc(db, "usuarios", res.localId), {
      uid: res.localId,
      email,
      nombre: d.nombre.trim().slice(0, 120),
      rol: d.rol,
      estado: "aprobado",
      municipios: d.municipios.slice(0, 130),
      institucion: d.institucion.trim().slice(0, 200),
      cargo: d.cargo.trim().slice(0, 120),
      telefono: d.telefono.trim().slice(0, 20),
      creado_en: serverTimestamp(),
      decidido_por: (auth.currentUser?.email ?? "").slice(0, 200),
      decidido_en: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `usuarios/${res.localId}`);
  }
  await registrarAuditoria("alta_directa", email, { rol: d.rol, municipios: d.municipios });
  await llamarServidor("/api/cuentas/decision", { uid: res.localId, alta: true });
  return res.localId;
}

/** CSV con todos los usuarios (para respaldo o informes). */
export function usuariosACsv(lista: UsuarioPerfil[], nombres: Map<string, string>): string {
  const enc = ["uid", "nombre", "correo", "rol", "estado", "municipios", "institucion", "cargo", "telefono",
    "solicitud_rol", "solicitado_en", "decidido_por", "decidido_en", "creado_en"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const filas = lista.map((u) => [u.uid, u.nombre, u.email, u.rol, u.estado, (u.municipios ?? []).map((m) => nombres.get(m) ?? m).join("; "),
    u.institucion, u.cargo, u.telefono, u.solicitud?.rol ?? "", u.solicitado_en ?? "", u.decidido_por ?? "", u.decidido_en ?? "", u.creado_en]);
  return [enc, ...filas].map((f) => f.map(esc).join(",")).join("\n");
}

