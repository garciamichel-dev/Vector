/**
 * De dónde lee la app los datos que publica el pipeline (public/data/v1).
 *
 * El pipeline actualiza los datos en GitHub tres veces al día. Para que el sitio los muestre sin
 * tener que sincronizar AI Studio, la app los lee directamente del repositorio público:
 *   1. GitHub Pages (CDN, sin límites prácticos)   — requiere activar Pages en el repositorio
 *   2. raw.githubusercontent.com (siempre disponible para repositorios públicos)
 *   3. La copia local del sitio (/data/v1), como respaldo
 * Se usa la primera que responda. VITE_DATOS_URL fija una ubicación y desactiva la búsqueda.
 */

const REPO = "garciamichel-dev/Vector";
export const CANDIDATAS_DATOS = [
  `https://garciamichel-dev.github.io/Vector/data/v1`,
  `https://raw.githubusercontent.com/${REPO}/main/public/data/v1`,
  "/data/v1",
];

const fija = (import.meta.env.VITE_DATOS_URL ?? "").trim().replace(/\/+$/, "");
let resuelta: Promise<string> | null = null;

async function responde(base: string): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(`${base}/riesgo/index.json?t=${Date.now()}`, { signal: ctrl.signal, cache: "no-store" });
    window.clearTimeout(t);
    if (!r.ok) return false;
    const d = await r.json();
    return typeof d?.vigente === "string";
  } catch {
    return false;
  }
}

/** Ubicación base de los datos (se resuelve una vez por sesión). */
const CLAVE_ULTIMA = "vv_base_datos";

function ultimaUsada(): string | null {
  try {
    const v = localStorage.getItem(CLAVE_ULTIMA);
    return v && CANDIDATAS_DATOS.includes(v) ? v : null;
  } catch {
    return null;
  }
}

export function baseDatos(): Promise<string> {
  if (fija) return Promise.resolve(fija);
  if (!resuelta) {
    resuelta = (async () => {
      // Sin conexión: la misma ubicación de la última vez (sus archivos están en la caché del navegador)
      const previa = ultimaUsada();
      if (typeof navigator !== "undefined" && !navigator.onLine && previa) return previa;
      for (const c of CANDIDATAS_DATOS) {
        if (await responde(c)) {
          try {
            localStorage.setItem(CLAVE_ULTIMA, c);
          } catch {
            /* almacenamiento no disponible */
          }
          return c;
        }
      }
      return previa ?? CANDIDATAS_DATOS[CANDIDATAS_DATOS.length - 1];
    })();
  }
  return resuelta;
}

/** Si la ubicación elegida falla a media sesión (p. ej. límite de solicitudes), se vuelve a buscar. */
export function reiniciarBaseDatos(): void {
  resuelta = null;
}
