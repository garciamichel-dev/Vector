/**
 * Endpoints de cuentas y administración (servidor de la app).
 *
 *   POST /api/cuentas/solicitud   la persona envió su solicitud → correo a los administradores
 *   POST /api/cuentas/decision    un administrador aprobó, rechazó o dio de alta → correo a la persona
 *   GET  /api/admin/integraciones qué servicios están configurados en el servidor (sin mostrar secretos)
 *   POST /api/admin/workflow      lanza la corrida de GitHub Actions (actualización o experimentos)
 *
 * La identidad se verifica con el token de Firebase (cabecera Authorization: Bearer <idToken>) y el
 * rol se lee de Firestore con ese mismo token, así que las reglas de seguridad siguen aplicando.
 * Los administradores protegidos se leen de firestore.rules (función adminsProtegidos) para que la
 * lista exista en un solo lugar.
 *
 * Variables de entorno (secretos de AI Studio): GMAIL_USER, GMAIL_APP_PASSWORD, GITHUB_TOKEN_WORKFLOW,
 * VV_ADMIN_EMAILS (correos extra que reciben las solicitudes, separados por comas), VV_URL_APP (opcional).
 */
import type express from "express";
import fs from "fs";
import path from "path";
import { createRemoteJWKSet, jwtVerify } from "jose";
import nodemailer from "nodemailer";
import { limpiarCacheCorridas, registrarCorridas } from "./server_corridas.ts";

const REPO = "garciamichel-dev/Vector";
const ETAPAS_PERMITIDAS: Record<string, string> = {
  actualizar: "todo",
  experimentos: "experimentos modelo predecir historico",
  retrospectivo: "retrospectivo historico",
  boletin: "boletin",
};
const NOMBRES_ROL: Record<string, string> = {
  admin: "Administrador", municipio: "Municipal", brigadista: "Brigadista", consulta: "Consulta / investigación",
};

function leerAdminsProtegidos(): string[] {
  try {
    const reglas = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf8");
    const m = reglas.match(/function adminsProtegidos\(\)\s*\{\s*return\s*\[([^\]]*)\]/);
    return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1].toLowerCase()) : [];
  } catch {
    return [];
  }
}
const PROTEGIDOS = leerAdminsProtegidos();

const cfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "firebase-applet-config.json"), "utf8")) as {
  projectId: string;
  firestoreDatabaseId?: string;
};
const JWKS_AUTH = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);

type Valor = { stringValue?: string; booleanValue?: boolean; integerValue?: string; arrayValue?: { values?: Valor[] }; mapValue?: { fields?: Record<string, Valor> } };
function desdeFirestore(v: Valor | undefined): unknown {
  if (!v) return undefined;
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.booleanValue !== undefined) return v.booleanValue;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.arrayValue) return (v.arrayValue.values ?? []).map(desdeFirestore);
  if (v.mapValue) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, desdeFirestore(x)]));
  return undefined;
}

interface Usuario { uid: string; correo: string; token: string }

async function verificar(req: express.Request): Promise<Usuario | null> {
  const token = (req.header("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, JWKS_AUTH, {
      issuer: `https://securetoken.google.com/${cfg.projectId}`,
      audience: cfg.projectId,
    });
    if (!payload.email_verified) return null;
    return { uid: String(payload.sub), correo: String(payload.email ?? "").toLowerCase(), token };
  } catch {
    return null;
  }
}

async function leerPerfil(uid: string, token: string): Promise<Record<string, unknown> | null> {
  const db = cfg.firestoreDatabaseId || "(default)";
  const r = await fetch(
    `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${db}/documents/usuarios/${uid}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!r.ok) return null;
  const d = (await r.json()) as { fields?: Record<string, Valor> };
  return Object.fromEntries(Object.entries(d.fields ?? {}).map(([k, v]) => [k, desdeFirestore(v)]));
}

async function esAdmin(u: Usuario): Promise<boolean> {
  if (PROTEGIDOS.includes(u.correo)) return true;
  const p = await leerPerfil(u.uid, u.token);
  return !!p && p.rol === "admin" && (p.estado === undefined || p.estado === "aprobado");
}

const correoListo = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

async function enviarCorreo(para: string[], asunto: string, html: string): Promise<boolean> {
  const destinos = [...new Set(para.map((x) => x.trim().toLowerCase()).filter((x) => x.includes("@")))];
  if (!destinos.length || !correoListo()) {
    console.warn(`[correo] no enviado (${destinos.length ? "faltan GMAIL_USER/GMAIL_APP_PASSWORD" : "sin destinatarios"}): ${asunto}`);
    return false;
  }
  const t = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: process.env.GMAIL_USER, pass: (process.env.GMAIL_APP_PASSWORD ?? "").replace(/\s/g, "") },
  });
  await t.sendMail({ from: `VigiVector <${process.env.GMAIL_USER}>`, to: process.env.GMAIL_USER, bcc: destinos, subject: asunto, html });
  return true;
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const pie = () => {
  const url = process.env.VV_URL_APP;
  return `<p style="color:#64748b;font-size:12px">VigiVector · ${url ? `<a href="${esc(url)}">${esc(url)}</a>` : "sección Administración de la plataforma"}</p>`;
};

export function registrarCuentas(app: express.Express, limite: express.RequestHandler, limiteCorridas: express.RequestHandler = limite): void {
  const recientes = new Map<string, number>();

  app.post("/api/cuentas/solicitud", limite, async (req, res) => {
    const u = await verificar(req);
    if (!u) return void res.status(401).json({ error: "No autenticado." });
    if (Date.now() - (recientes.get(u.uid) ?? 0) < 10 * 60 * 1000) return void res.json({ ok: true, repetido: true });
    recientes.set(u.uid, Date.now());
    const p = await leerPerfil(u.uid, u.token);
    if (!p || p.estado !== "pendiente") return void res.status(400).json({ error: "No hay solicitud pendiente." });
    const sol = (p.solicitud ?? {}) as { rol?: string; municipios?: string[] };
    const destinos = [...PROTEGIDOS, ...(process.env.VV_ADMIN_EMAILS ?? "").split(",")];
    const ok = await enviarCorreo(destinos, `VigiVector: nueva solicitud de acceso (${esc(p.nombre)})`,
      `<p>Hay una nueva solicitud de acceso pendiente de revisión:</p>
       <ul><li><b>Nombre:</b> ${esc(p.nombre)}</li><li><b>Correo:</b> ${esc(p.email)}</li>
       <li><b>Institución:</b> ${esc(p.institucion)}</li><li><b>Cargo:</b> ${esc(p.cargo)}</li>
       <li><b>Teléfono:</b> ${esc(p.telefono)}</li><li><b>Acceso solicitado:</b> ${esc(NOMBRES_ROL[sol.rol ?? ""] ?? sol.rol)}</li>
       <li><b>Municipios (clave INEGI):</b> ${esc((sol.municipios ?? []).join(", ") || "—")}</li></ul>
       <p>Revísela en <b>Administración → Usuarios</b>.</p>${pie()}`);
    res.json({ ok: true, correo: ok });
  });

  app.post("/api/cuentas/decision", limite, async (req, res) => {
    const u = await verificar(req);
    if (!u || !(await esAdmin(u))) return void res.status(403).json({ error: "Solo administradores." });
    const uid = String((req.body as { uid?: unknown }).uid ?? "");
    const alta = (req.body as { alta?: unknown }).alta === true;
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid)) return void res.status(400).json({ error: "Usuario inválido." });
    const p = await leerPerfil(uid, u.token);
    if (!p) return void res.status(404).json({ error: "Usuario no encontrado." });
    const rol = NOMBRES_ROL[String(p.rol)] ?? String(p.rol);
    let asunto = "";
    let html = "";
    if (alta) {
      asunto = "VigiVector: se creó tu cuenta";
      html = `<p>Hola ${esc(p.nombre)}:</p><p>Un administrador creó tu cuenta en VigiVector con acceso <b>${esc(rol)}</b>.</p>
              <p>Recibirás otro correo para elegir tu contraseña (revisa también la carpeta de spam). También puedes entrar con Google usando este mismo correo.</p>${pie()}`;
    } else if (p.estado === "aprobado") {
      asunto = "VigiVector: tu acceso fue aprobado";
      html = `<p>Hola ${esc(p.nombre)}:</p><p>Tu solicitud fue aprobada. Ya puedes entrar a VigiVector con acceso <b>${esc(rol)}</b>.</p>${pie()}`;
    } else if (p.estado === "rechazado") {
      asunto = "VigiVector: sobre tu solicitud de acceso";
      html = `<p>Hola ${esc(p.nombre)}:</p><p>Tu solicitud de acceso no fue aprobada por ahora. Si necesitas más información, responde a este correo.</p>${pie()}`;
    } else {
      return void res.json({ ok: true, correo: false });
    }
    res.json({ ok: true, correo: await enviarCorreo([String(p.email)], asunto, html) });
  });

  app.get("/api/admin/integraciones", limite, async (req, res) => {
    const u = await verificar(req);
    if (!u || !(await esAdmin(u))) return void res.status(403).json({ error: "Solo administradores." });
    res.json({
      correo_servidor: correoListo(),
      github_workflow: !!process.env.GITHUB_TOKEN_WORKFLOW,
      gemini: !!process.env.GEMINI_API_KEY,
      app_check_requerido: process.env.APP_CHECK_REQUERIDO === "1",
      admins_protegidos: PROTEGIDOS.length,
    });
  });

  app.post("/api/admin/workflow", limite, async (req, res) => {
    const u = await verificar(req);
    if (!u || !(await esAdmin(u))) return void res.status(403).json({ error: "Solo administradores." });
    const tipo = String((req.body as { tipo?: unknown }).tipo ?? "");
    const etapas = ETAPAS_PERMITIDAS[tipo];
    if (!etapas) return void res.status(400).json({ error: "Tipo de corrida no permitido." });
    const token = process.env.GITHUB_TOKEN_WORKFLOW;
    if (!token) return void res.status(503).json({ error: "Falta el secreto GITHUB_TOKEN_WORKFLOW en el servidor." });
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/datos.yml/dispatches`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "vigivector" },
      body: JSON.stringify({ ref: "main", inputs: { etapas } }),
    });
    if (!r.ok) return void res.status(502).json({ error: `GitHub respondió ${r.status}.` });
    console.log(`[admin] ${u.uid} lanzó la corrida "${tipo}" (${etapas})`);
    limpiarCacheCorridas();
    res.json({ ok: true, etapas, lanzada: new Date().toISOString() });
  });

  // Seguimiento en vivo de las corridas (pasos de GitHub, historial, tiempo estimado, cancelar)
  registrarCorridas(app, limiteCorridas, async (req) => {
    const u = await verificar(req);
    return !!u && (await esAdmin(u));
  });
}
