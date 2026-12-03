import { GoogleGenAI, Type } from "@google/genai";
import crypto from "crypto";
import dotenv from "dotenv";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { registrarCuentas } from "./server_cuentas.ts";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const UPLOADS_DIR = path.resolve(__dirname, "uploads", "reportes");

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_MIMES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY no está configurada en el entorno del servidor.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

/**
 * Límite de solicitudes en memoria (ventana deslizante por IP). Protege el análisis con Gemini y la
 * subida de fotos contra abuso. Los límites se pueden ajustar con variables de entorno.
 */
function limitador(nombre: string, maximo: number, ventanaMs: number, maximoGlobalDia: number) {
  const porIp = new Map<string, number[]>();
  let diaGlobal = { dia: "", n: 0 };
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ahora = Date.now();
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0].trim();
    const lista = (porIp.get(ip) ?? []).filter((t) => ahora - t < ventanaMs);
    const hoy = new Date(ahora).toISOString().slice(0, 10);
    if (diaGlobal.dia !== hoy) diaGlobal = { dia: hoy, n: 0 };
    if (lista.length >= maximo || diaGlobal.n >= maximoGlobalDia) {
      res.setHeader("Retry-After", String(Math.ceil(ventanaMs / 1000)));
      res.status(429).json({ error: "Demasiadas solicitudes. Intente de nuevo en unos minutos." });
      console.warn(`[limite] ${nombre}: bloqueada ${ip} (${lista.length} en ventana, ${diaGlobal.n} hoy)`);
      return;
    }
    lista.push(ahora);
    porIp.set(ip, lista);
    diaGlobal.n++;
    if (porIp.size > 5000) {
      for (const [k, v] of porIp) if (!v.some((t) => ahora - t < ventanaMs)) porIp.delete(k);
    }
    next();
  };
}

/**
 * App Check: si llega el token (cabecera X-Firebase-AppCheck) se verifica con las llaves públicas de
 * Firebase. Con APP_CHECK_REQUERIDO=1 se rechazan las solicitudes sin token válido.
 */
const appConfig = JSON.parse(fs.readFileSync(path.resolve(__dirname, "firebase-applet-config.json"), "utf8")) as {
  messagingSenderId?: string;
};
const JWKS = createRemoteJWKSet(new URL("https://firebaseappcheck.googleapis.com/v1/jwks"));
async function verificarAppCheck(req: express.Request, res: express.Response, next: express.NextFunction) {
  const requerido = process.env.APP_CHECK_REQUERIDO === "1";
  const token = req.header("X-Firebase-AppCheck");
  if (!token) {
    if (requerido) {
      res.status(401).json({ error: "Solicitud no verificada." });
      return;
    }
    next();
    return;
  }
  try {
    const numero = appConfig.messagingSenderId ?? "";
    await jwtVerify(token, JWKS, {
      issuer: `https://firebaseappcheck.googleapis.com/${numero}`,
      audience: `projects/${numero}`,
    });
    next();
  } catch {
    if (requerido) {
      res.status(401).json({ error: "Solicitud no verificada." });
      return;
    }
    console.warn("[app-check] token inválido (no se exige todavía)");
    next();
  }
}

const n = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

async function startServer() {
  const app = express();
  app.set("trust proxy", true);
  app.use(express.json({ limit: "6mb" }));
  const limiteGemini = limitador("gemini", n(process.env.LIMITE_GEMINI_IP, 12), 10 * 60 * 1000,
    n(process.env.LIMITE_GEMINI_DIA, 1500));
  const limiteFotos = limitador("fotos", n(process.env.LIMITE_FOTOS_IP, 20), 10 * 60 * 1000,
    n(process.env.LIMITE_FOTOS_DIA, 3000));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "vigivector-web" });
  });

  // Cuentas (solicitudes, decisiones) y administración (integraciones, corridas de GitHub)
  registrarCuentas(
    app,
    limitador("cuentas", n(process.env.LIMITE_CUENTAS_IP, 30), 10 * 60 * 1000, 2000),
    // El seguimiento de corridas se consulta cada pocos segundos (el servidor guarda en caché la respuesta de GitHub)
    limitador("corridas", n(process.env.LIMITE_CORRIDAS_IP, 400), 10 * 60 * 1000, 200000),
  );

  /** Respaldo de almacenamiento seguro cuando Firebase Storage no esté activo en el proyecto. */
  app.post("/api/uploads/reporte-foto", limiteFotos, verificarAppCheck, async (req, res) => {
    try {
      const body = req.body as {
        imageBase64?: unknown;
        mimeType?: unknown;
        reporteId?: unknown;
      };
      if (
        typeof body.imageBase64 !== "string" ||
        typeof body.mimeType !== "string" ||
        !(body.mimeType in ALLOWED_MIMES)
      ) {
        res.status(400).json({ error: "Formato de imagen no válido." });
        return;
      }

      const rawBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
      const buffer = Buffer.from(rawBase64, "base64");
      if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
        res.status(400).json({ error: "La imagen excede el límite permitido de 4 MB." });
        return;
      }

      const ext = ALLOWED_MIMES[body.mimeType];
      const safeId =
        typeof body.reporteId === "string" && /^[a-zA-Z0-9_-]{4,64}$/.test(body.reporteId)
          ? body.reporteId
          : crypto.randomUUID();
      const fileName = `${safeId}-${Date.now()}.${ext}`;
      const resolvedPath = path.resolve(UPLOADS_DIR, fileName);

      if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: "Ruta de archivo inválida." });
        return;
      }

      await fs.promises.writeFile(resolvedPath, buffer);
      res.status(201).json({ url: `/uploads/reportes/${fileName}` });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Error al guardar la fotografía.";
      res.status(500).json({ error: msg });
    }
  });

  app.get("/uploads/reportes/:filename", (req, res) => {
    const filename = req.params.filename;
    if (!/^[a-zA-Z0-9_.-]+\.(jpg|png|webp)$/.test(filename)) {
      res.status(400).json({ error: "Nombre de archivo inválido." });
      return;
    }
    const resolvedPath = path.resolve(UPLOADS_DIR, filename);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: "Fotografía no encontrada." });
      return;
    }
    res.sendFile(resolvedPath);
  });

  /** Revisión de foto de criadero con Gemini (respuesta JSON estructurada). */
  app.post("/api/gemini/analizar-criadero", limiteGemini, verificarAppCheck, async (req, res) => {
    try {
      const body = req.body as {
        imageBase64?: unknown;
        mimeType?: unknown;
        tipoSugerido?: unknown;
        language?: unknown;
      };

      if (
        typeof body.imageBase64 !== "string" ||
        typeof body.mimeType !== "string" ||
        !(body.mimeType in ALLOWED_MIMES)
      ) {
        res.status(400).json({ error: "Se requiere una imagen válida (JPEG, PNG o WebP)." });
        return;
      }

      const rawBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
      if (rawBase64.length === 0 || rawBase64.length > 6_000_000) {
        res.status(400).json({ error: "La imagen excede el tamaño máximo permitido." });
        return;
      }

      const lang = body.language === "en" ? "English" : "Spanish";
      const tipoHint = typeof body.tipoSugerido === "string" ? body.tipoSugerido.slice(0, 60) : "otro";
      const ai = getGeminiClient();

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: body.mimeType,
                data: rawBase64,
              },
            },
            {
              text:
                `Analiza esta fotografía enviada en un reporte ciudadano de vigilancia epidemiológica de dengue, zika y chikungunya en Mérida, Yucatán. ` +
                `La persona indicó la categoría "${tipoHint}". ` +
                `Determina si la imagen muestra un posible criadero de mosquitos Aedes aegypti (agua estancada, llanta, cubeta, tambo, lote baldío con recipientes, alcantarilla tapada, florero o basura capaz de acumular agua). ` +
                `Responde estrictamente en JSON. El campo tipo_detectado y explicacion (máximo 220 caracteres) deben estar en ${lang}.`,
            },
          ],
        },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              es_criadero: {
                type: Type.BOOLEAN,
                description: "Verdadero si se aprecia un recipiente, agua estancada o posible criadero de mosquitos.",
              },
              confianza: {
                type: Type.NUMBER,
                description: "Nivel de confianza entre 0 y 1.",
              },
              tipo_detectado: {
                type: Type.STRING,
                description: "Descripción corta del objeto o condición observada.",
              },
              explicacion: {
                type: Type.STRING,
                description: "Explicación breve y clara para el personal de salud y ciudadano.",
              },
            },
            required: ["es_criadero", "confianza", "tipo_detectado", "explicacion"],
          },
        },
      });

      const rawText = (response.text ?? "").trim();
      if (!rawText) {
        res.status(502).json({ error: "Gemini no devolvió contenido analizable." });
        return;
      }

      const jsonLimpio = rawText
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();

      const parsed = JSON.parse(jsonLimpio) as {
        es_criadero?: unknown;
        confianza?: unknown;
        tipo_detectado?: unknown;
        explicacion?: unknown;
      };

      if (typeof parsed.es_criadero !== "boolean") {
        res.status(502).json({ error: "Respuesta JSON de Gemini incompleta (es_criadero)." });
        return;
      }

      const confianza =
        typeof parsed.confianza === "number" && Number.isFinite(parsed.confianza)
          ? Math.max(0, Math.min(1, Number(parsed.confianza.toFixed(2))))
          : 0.5;

      const tipoDetectado =
        typeof parsed.tipo_detectado === "string" && parsed.tipo_detectado.trim()
          ? parsed.tipo_detectado.trim().slice(0, 115)
          : "Por revisar";

      const explicacion =
        typeof parsed.explicacion === "string" && parsed.explicacion.trim()
          ? parsed.explicacion.trim().slice(0, 480)
          : "Análisis completado.";

      res.json({
        es_criadero: parsed.es_criadero,
        confianza,
        tipo_detectado: tipoDetectado,
        explicacion,
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "No se pudo analizar la imagen con Gemini.";
      console.error("Error en /api/gemini/analizar-criadero:", msg);
      res.status(500).json({ error: msg });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    // Rutas de la app (/conoceme, /tablero, /administracion…): siempre index.html. Funciona con
    // Express 4 y 5 (el patrón "/{*path}" solo existe en Express 5 y en 4 devolvía 404 al recargar).
    app.use((req, res, next) => {
      if ((req.method !== "GET" && req.method !== "HEAD") || req.path.startsWith("/api/") || /\.[a-z0-9]+$/i.test(req.path)) return next();
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`VigiVector server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
