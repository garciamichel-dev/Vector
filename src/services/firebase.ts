import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from "firebase/firestore";
import { initializeAppCheck, ReCaptchaV3Provider, getToken as getTokenAppCheck, type AppCheck } from "firebase/app-check";
import { getStorage } from "firebase/storage";
import firebaseConfig from "../../firebase-applet-config.json";
import type { RolUsuario, UsuarioPerfil } from "../data/types";

/** Administradores principales: siempre administradores, protegidos contra cambios desde la app. */
export const ADMINS_PROTEGIDOS = ["garcia.michel@gmail.com", "gsegura.uady@gmail.com"];
const esProtegido = (u: User) => !!u.email && ADMINS_PROTEGIDOS.includes(u.email.toLowerCase()) && u.emailVerified;

export const app = initializeApp(firebaseConfig);

// App Check (reCAPTCHA v3): solo si hay clave del sitio en firebase-applet-config.json o VITE_RECAPTCHA_SITE_KEY.
// Mientras no se active "Aplicar" en la consola de Firebase, la app funciona igual con o sin clave.
const claveRecaptcha = ((import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined) ||
  (firebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey || "").trim();
export const appCheck: AppCheck | null = (() => {
  if (!claveRecaptcha || typeof window === "undefined") return null;
  try {
    return initializeAppCheck(app, { provider: new ReCaptchaV3Provider(claveRecaptcha), isTokenAutoRefreshEnabled: true });
  } catch (err) {
    console.warn("App Check no disponible:", err);
    return null;
  }
})();

/** Token de App Check para enviarlo al servidor propio (cabecera X-Firebase-AppCheck). */
export async function tokenAppCheck(): Promise<string | null> {
  if (!appCheck) return null;
  try {
    return (await getTokenAppCheck(appCheck, false)).token;
  } catch {
    return null;
  }
}

// Caché local persistente: la app funciona sin conexión y las escrituras se envían al reconectar
function crearDb(): Firestore {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    }, firebaseConfig.firestoreDatabaseId);
  } catch (err) {
    console.warn("Caché sin conexión de Firestore no disponible:", err);
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}
export const db = crearDb();
export const auth = getAuth(app);
export const storage = getStorage(app);

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

/** Envuelve errores de Firestore con contexto completo de operación y usuario. */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/** Validación inicial obligatoria de conectividad con Firestore. */
export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

void testConnection();

/** Convierte un documento de Firestore en perfil (los perfiles anteriores sin "estado" se interpretan). */
export function aPerfil(uid: string, data: Record<string, unknown>, respaldo?: User): UsuarioPerfil {
  const fecha = (v: unknown) =>
    typeof (v as { toDate?: () => Date })?.toDate === "function"
      ? (v as { toDate: () => Date }).toDate().toISOString()
      : v
        ? String(v)
        : undefined;
  const rol = ((data.rol as RolUsuario) ?? "ciudadano") as RolUsuario;
  const estado = (data.estado as UsuarioPerfil["estado"]) ?? (rol === "ciudadano" ? "sin_solicitud" : "aprobado");
  return {
    uid,
    email: String(data.email ?? respaldo?.email ?? ""),
    nombre: String(data.nombre ?? respaldo?.displayName ?? "Usuario"),
    rol,
    estado,
    creado_en: fecha(data.creado_en) ?? new Date().toISOString(),
    municipios: Array.isArray(data.municipios) ? (data.municipios as string[]) : [],
    avisos: (data.avisos as UsuarioPerfil["avisos"]) ?? undefined,
    tokens_push: Array.isArray(data.tokens_push) ? (data.tokens_push as string[]) : [],
    telefono: typeof data.telefono === "string" ? data.telefono : "",
    institucion: typeof data.institucion === "string" ? data.institucion : "",
    cargo: typeof data.cargo === "string" ? data.cargo : "",
    solicitud: (data.solicitud as UsuarioPerfil["solicitud"]) ?? undefined,
    solicitado_en: fecha(data.solicitado_en),
    decidido_por: typeof data.decidido_por === "string" ? data.decidido_por : undefined,
    decidido_en: fecha(data.decidido_en),
    notas_admin: typeof data.notas_admin === "string" ? data.notas_admin : undefined,
  };
}

/** Garantiza que el usuario autenticado tenga documento de perfil en `usuarios/{uid}`. */
export async function ensureUsuarioPerfil(user: User): Promise<UsuarioPerfil> {
  const path = `usuarios/${user.uid}`;
  try {
    const ref = doc(db, "usuarios", user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const p = aPerfil(user.uid, snap.data() as Record<string, unknown>, user);
      // Los administradores principales siempre tienen acceso de administrador (y su perfil lo refleja)
      if (esProtegido(user) && (p.rol !== "admin" || p.estado !== "aprobado") && user.emailVerified) {
        await updateDoc(ref, { rol: "admin", estado: "aprobado" }).catch(() => {});
      }
      return esProtegido(user) ? { ...p, rol: "admin", estado: "aprobado" } : p;
    }
    // Sin correo verificado no se puede crear el perfil (reglas): se pide verificar primero
    if (!user.emailVerified) {
      return {
        uid: user.uid, email: user.email ?? "", nombre: user.displayName ?? "Usuario",
        rol: "ciudadano", estado: "sin_solicitud", creado_en: new Date().toISOString(),
      };
    }
    const protegido = esProtegido(user);
    const base = {
      uid: user.uid,
      email: (user.email ?? "").slice(0, 200),
      nombre: (user.displayName ?? user.email?.split("@")[0] ?? "Usuario").slice(0, 120),
      rol: (protegido ? "admin" : "ciudadano") as RolUsuario,
      estado: (protegido ? "aprobado" : "sin_solicitud") as UsuarioPerfil["estado"],
    };
    await setDoc(ref, { ...base, creado_en: serverTimestamp() });
    return { ...base, creado_en: new Date().toISOString() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loginConGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const cred = await signInWithPopup(auth, provider);
  await ensureUsuarioPerfil(cred.user);
  return cred.user;
}

export async function loginConCorreo(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  await ensureUsuarioPerfil(cred.user);
  return cred.user;
}

export async function registrarConCorreo(
  email: string,
  password: string,
  nombre: string
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (nombre.trim()) {
    await updateProfile(cred.user, { displayName: nombre.trim().slice(0, 120) });
  }
  // El perfil se crea cuando el correo esté verificado (requisito de las reglas de seguridad)
  await sendEmailVerification(cred.user).catch(() => {});
  await ensureUsuarioPerfil(cred.user);
  return cred.user;
}

export async function cerrarSesion(): Promise<void> {
  await signOut(auth);
}

/** Reenvía el correo de verificación y recarga el estado del usuario actual. */
export async function reenviarVerificacion(): Promise<void> {
  if (auth.currentUser) await sendEmailVerification(auth.currentUser);
}

export async function recargarUsuario(): Promise<boolean> {
  if (!auth.currentUser) return false;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser.emailVerified;
}
