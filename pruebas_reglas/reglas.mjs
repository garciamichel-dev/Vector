/**
 * Pruebas de las reglas de seguridad de Firestore (emulador). Se corren en GitHub Actions:
 *   npx firebase-tools emulators:exec --config pruebas_reglas/firebase.json --only firestore \
 *     --project demo-vigivector "node --test pruebas_reglas/reglas.mjs"
 * Los correos de los administradores principales se leen de firestore.rules (una sola fuente).
 */
import { after, before, beforeEach, describe, test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from "firebase/firestore";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reglas = fs.readFileSync(path.join(raiz, "firestore.rules"), "utf8");
const PROTEGIDOS = [...reglas.match(/function adminsProtegidos\(\)\s*\{\s*return\s*\[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const PRINCIPAL = PROTEGIDOS[0];

let env;
const ctx = (uid, email, verificado = true) =>
  env.authenticatedContext(uid, { email, email_verified: verificado }).firestore();

const perfil = (uid, email, rol, estado, extra = {}) => ({
  uid, email, nombre: uid, rol, creado_en: Timestamp.now(), ...(estado ? { estado } : {}), ...extra,
});

async function sembrar(docs) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (const [ruta, datos] of Object.entries(docs)) await setDoc(doc(db, ruta), datos);
  });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-vigivector",
    firestore: { rules: reglas, host: "127.0.0.1", port: 8080 },
  });
});
after(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await sembrar({
    "usuarios/admin1": perfil("admin1", "admin1@ejemplo.mx", "admin", "aprobado"),
    "usuarios/muni1": perfil("muni1", "muni1@ejemplo.mx", "municipio", "aprobado", { municipios: ["31050"] }),
    "usuarios/legado": perfil("legado", "legado@ejemplo.mx", "municipio", null),
    "usuarios/susp": perfil("susp", "susp@ejemplo.mx", "municipio", "suspendido"),
    "usuarios/brig": perfil("brig", "brig@ejemplo.mx", "brigadista", "aprobado", { municipios: ["31050"] }),
    "usuarios/cons": perfil("cons", "cons@ejemplo.mx", "consulta", "aprobado"),
    "usuarios/pend": perfil("pend", "pend@ejemplo.mx", "ciudadano", "pendiente", { solicitud: { rol: "municipio", municipios: ["31050"] } }),
    "usuarios/prot": perfil("prot", PRINCIPAL, "admin", "aprobado"),
    "reportes/r1": { estado: "pendiente" },
    "brigadas_cargas/c1": { municipio_id: "31050" },
  });
});

describe("registro y solicitud de acceso", () => {
  test("una persona crea su perfil sin acceso", async () => {
    const db = ctx("nuevo", "nuevo@ejemplo.mx");
    await assertSucceeds(setDoc(doc(db, "usuarios/nuevo"), {
      uid: "nuevo", email: "nuevo@ejemplo.mx", nombre: "Nuevo", rol: "ciudadano", estado: "sin_solicitud", creado_en: serverTimestamp(),
    }));
  });
  test("no puede crearse con un rol con acceso, ni con otro correo, ni sin verificar", async () => {
    const base = { uid: "nuevo", email: "nuevo@ejemplo.mx", nombre: "Nuevo", creado_en: serverTimestamp() };
    await assertFails(setDoc(doc(ctx("nuevo", "nuevo@ejemplo.mx"), "usuarios/nuevo"), { ...base, rol: "municipio" }));
    await assertFails(setDoc(doc(ctx("nuevo", "nuevo@ejemplo.mx"), "usuarios/nuevo"), { ...base, rol: "ciudadano", estado: "aprobado" }));
    await assertFails(setDoc(doc(ctx("nuevo", "nuevo@ejemplo.mx"), "usuarios/nuevo"), { ...base, email: PRINCIPAL, rol: "ciudadano" }));
    await assertFails(setDoc(doc(ctx("nuevo", "nuevo@ejemplo.mx", false), "usuarios/nuevo"), { ...base, rol: "ciudadano" }));
  });
  test("un administrador principal crea su propio perfil de administrador", async () => {
    await env.withSecurityRulesDisabled((c) => deleteDoc(doc(c.firestore(), "usuarios/prot")));
    await assertSucceeds(setDoc(doc(ctx("prot", PRINCIPAL), "usuarios/prot"), {
      uid: "prot", email: PRINCIPAL, nombre: "Principal", rol: "admin", estado: "aprobado", creado_en: serverTimestamp(),
    }));
  });
  test("envía su solicitud pero no puede aprobarse a sí misma", async () => {
    await sembrar({ "usuarios/nuevo": perfil("nuevo", "nuevo@ejemplo.mx", "ciudadano", "sin_solicitud") });
    const db = ctx("nuevo", "nuevo@ejemplo.mx");
    await assertSucceeds(updateDoc(doc(db, "usuarios/nuevo"), {
      estado: "pendiente", institucion: "SSY", cargo: "Jefe", telefono: "9990000000",
      solicitud: { rol: "municipio", municipios: ["31050"] }, solicitado_en: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(db, "usuarios/nuevo"), { estado: "aprobado" }));
    await assertFails(updateDoc(doc(db, "usuarios/nuevo"), { rol: "admin" }));
    await assertFails(updateDoc(doc(db, "usuarios/nuevo"), { estado: "pendiente", rol: "municipio" }));
  });
  test("una persona solo lee su propio perfil", async () => {
    await assertSucceeds(getDoc(doc(ctx("pend", "pend@ejemplo.mx"), "usuarios/pend")));
    await assertFails(getDoc(doc(ctx("pend", "pend@ejemplo.mx"), "usuarios/muni1")));
    await assertFails(getDocs(collection(ctx("muni1", "muni1@ejemplo.mx"), "usuarios")));
  });
});

describe("administración de usuarios", () => {
  test("un administrador lista, aprueba, suspende y desactiva", async () => {
    const db = ctx("admin1", "admin1@ejemplo.mx");
    await assertSucceeds(getDocs(collection(db, "usuarios")));
    await assertSucceeds(updateDoc(doc(db, "usuarios/pend"), {
      rol: "municipio", estado: "aprobado", municipios: ["31050"], decidido_por: "admin1@ejemplo.mx", decidido_en: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(doc(db, "usuarios/muni1"), { estado: "suspendido" }));
    await assertSucceeds(updateDoc(doc(db, "usuarios/brig"), { estado: "eliminado" }));
  });
  test("nadie cambia el rol ni el estado de un administrador principal", async () => {
    const db = ctx("admin1", "admin1@ejemplo.mx");
    await assertFails(updateDoc(doc(db, "usuarios/prot"), { rol: "consulta" }));
    await assertFails(updateDoc(doc(db, "usuarios/prot"), { estado: "suspendido" }));
    await assertSucceeds(updateDoc(doc(db, "usuarios/prot"), { institucion: "UADY" }));
  });
  test("el administrador principal tiene acceso aunque su perfil no lo diga", async () => {
    await sembrar({ "usuarios/prot": perfil("prot", PRINCIPAL, "ciudadano", "sin_solicitud") });
    const db = ctx("prot", PRINCIPAL);
    await assertSucceeds(getDocs(collection(db, "usuarios")));
    await assertSucceeds(updateDoc(doc(db, "usuarios/prot"), { rol: "admin", estado: "aprobado" }));
  });
  test("un municipal no puede administrar usuarios", async () => {
    await assertFails(updateDoc(doc(ctx("muni1", "muni1@ejemplo.mx"), "usuarios/pend"), { estado: "aprobado", rol: "municipio" }));
  });
  test("alta directa por un administrador", async () => {
    await assertSucceeds(setDoc(doc(ctx("admin1", "admin1@ejemplo.mx"), "usuarios/alta1"), {
      uid: "alta1", email: "alta1@ejemplo.mx", nombre: "Alta", rol: "brigadista", estado: "aprobado", municipios: ["31050"],
      creado_en: serverTimestamp(), decidido_por: "admin1@ejemplo.mx", decidido_en: serverTimestamp(),
    }));
  });
});

describe("accesos por rol y estado", () => {
  test("reportes completos: solo municipales y administradores aprobados", async () => {
    await assertSucceeds(getDocs(collection(ctx("muni1", "muni1@ejemplo.mx"), "reportes")));
    await assertSucceeds(getDocs(collection(ctx("legado", "legado@ejemplo.mx"), "reportes")));
    await assertFails(getDocs(collection(ctx("susp", "susp@ejemplo.mx"), "reportes")));
    await assertFails(getDocs(collection(ctx("pend", "pend@ejemplo.mx"), "reportes")));
    await assertFails(getDocs(collection(ctx("brig", "brig@ejemplo.mx"), "reportes")));
    await assertFails(getDocs(collection(ctx("cons", "cons@ejemplo.mx"), "reportes")));
  });
  test("cargas de brigadas: lectura para roles aprobados", async () => {
    await assertSucceeds(getDocs(collection(ctx("brig", "brig@ejemplo.mx"), "brigadas_cargas")));
    await assertSucceeds(getDocs(collection(ctx("cons", "cons@ejemplo.mx"), "brigadas_cargas")));
    await assertFails(getDocs(collection(ctx("pend", "pend@ejemplo.mx"), "brigadas_cargas")));
    await assertFails(getDocs(collection(ctx("susp", "susp@ejemplo.mx"), "brigadas_cargas")));
  });
});

describe("progreso de corridas", () => {
  test("solo administradores leen el progreso; nadie lo escribe desde la app", async () => {
    await sembrar({ "corridas/123": { etapa_actual: "dge", mensajes: [] } });
    await assertSucceeds(getDoc(doc(ctx("admin1", "admin1@ejemplo.mx"), "corridas/123")));
    await assertFails(getDoc(doc(ctx("muni1", "muni1@ejemplo.mx"), "corridas/123")));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "corridas/123")));
    await assertFails(setDoc(doc(ctx("admin1", "admin1@ejemplo.mx"), "corridas/124"), { etapa_actual: "x" }));
  });
});

describe("bitácora y configuración", () => {
  const entrada = (uid) => ({ creado_en: serverTimestamp(), admin_uid: uid, admin_email: `${uid}@ejemplo.mx`, accion: "aprobar", objetivo: "x", detalle: "" });
  test("la bitácora solo se agrega (por administradores)", async () => {
    const db = ctx("admin1", "admin1@ejemplo.mx");
    await assertSucceeds(setDoc(doc(db, "auditoria/a1"), entrada("admin1")));
    await assertFails(updateDoc(doc(db, "auditoria/a1"), { detalle: "cambio" }));
    await assertFails(deleteDoc(doc(db, "auditoria/a1")));
    await assertFails(setDoc(doc(db, "auditoria/a2"), entrada("otro")));
    await assertFails(setDoc(doc(ctx("muni1", "muni1@ejemplo.mx"), "auditoria/a3"), entrada("muni1")));
  });
  test("config/operacion solo administradores; municipios para roles aprobados; publico para todos", async () => {
    const admin = ctx("admin1", "admin1@ejemplo.mx");
    await assertSucceeds(setDoc(doc(admin, "config/operacion"), { avisos: { pausados: true }, actualizado_en: serverTimestamp() }));
    await assertFails(setDoc(doc(admin, "config/operacion"), { otra: 1 }));
    await assertFails(getDoc(doc(ctx("cons", "cons@ejemplo.mx"), "config/operacion")));
    await assertFails(setDoc(doc(ctx("muni1", "muni1@ejemplo.mx"), "config/operacion"), { avisos: {} }));
    await assertSucceeds(setDoc(doc(admin, "config/municipios"), { municipios: { "31050": { responsable: "X" } } }));
    await assertSucceeds(getDoc(doc(ctx("cons", "cons@ejemplo.mx"), "config/municipios")));
    await assertFails(getDoc(doc(ctx("pend", "pend@ejemplo.mx"), "config/municipios")));
    await assertSucceeds(setDoc(doc(admin, "config/publico"), { aviso_mapa: { activo: true, texto: "Hola", nivel: "info" } }));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), "config/publico")));
    await assertSucceeds(setDoc(doc(admin, "config/traduccion"), { textos_json: "{}", archivo: "a.csv", total: 0 }));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), "config/traduccion")));
  });
});
