import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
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
  type Firestore,
} from "firebase/firestore";
import { initializeAppCheck, ReCaptchaV3Provider, getToken as getTokenAppCheck, type AppCheck } from "firebase/app-check";
import { getStorage } from "firebase/storage";
import firebaseConfig from "../../firebase-applet-config.json";
import type { RolUsuario, UsuarioPerfil } from "../data/types";

const ADMIN_EMAIL = "garcia.michel@gmail.com";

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

/** Garantiza que el usuario autenticado tenga documento de perfil en `usuarios/{uid}`. */
export async function ensureUsuarioPerfil(user: User): Promise<UsuarioPerfil> {
  const path = `usuarios/${user.uid}`;
  try {
    const ref = doc(db, "usuarios", user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      const rol =
        (data.rol as RolUsuario) ??
        (user.email === ADMIN_EMAIL && user.emailVerified ? "admin" : "ciudadano");
      return {
        uid: user.uid,
        email: String(data.email ?? user.email ?? ""),
        nombre: String(data.nombre ?? user.displayName ?? "Usuario"),
        rol,
        creado_en:
          typeof (data.creado_en as { toDate?: () => Date })?.toDate === "function"
            ? (data.creado_en as { toDate: () => Date }).toDate().toISOString()
            : String(data.creado_en ?? new Date().toISOString()),
        municipios: Array.isArray(data.municipios) ? (data.municipios as string[]) : [],
        avisos: (data.avisos as UsuarioPerfil["avisos"]) ?? undefined,
        tokens_push: Array.isArray(data.tokens_push) ? (data.tokens_push as string[]) : [],
        telefono: typeof data.telefono === "string" ? data.telefono : "",
      };
    }

    const rolInicial: RolUsuario =
      user.email === ADMIN_EMAIL && user.emailVerified ? "admin" : "ciudadano";

    await setDoc(ref, {
      uid: user.uid,
      email: (user.email ?? "").slice(0, 200),
      nombre: (user.displayName ?? user.email?.split("@")[0] ?? "Usuario").slice(0, 120),
      rol: rolInicial,
      creado_en: serverTimestamp(),
    });

    return {
      uid: user.uid,
      email: user.email ?? "",
      nombre: user.displayName ?? user.email?.split("@")[0] ?? "Usuario",
      rol: rolInicial,
      creado_en: new Date().toISOString(),
    };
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
  await ensureUsuarioPerfil(cred.user);
  return cred.user;
}

export async function cerrarSesion(): Promise<void> {
  await signOut(auth);
}
