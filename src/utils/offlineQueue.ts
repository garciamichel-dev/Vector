import type { TipoCriadero } from "../data/types";
import { enviarReporteCiudadano, generarIdReporte } from "../services/reportes";

export interface ReporteOfflineItem {
  id: string;
  creadoOfflineEn: string;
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

const DB_NAME = "vigivector-offline-db";
const DB_VERSION = 1;
const STORE_NAME = "cola_reportes";

let syncEnCurso: Promise<{ enviados: number; restantes: number }> | null = null;

function base64ABlob(base64SinPrefijo: string, mimeType: string): Blob {
  const byteChars = atob(base64SinPrefijo);
  const byteArrays = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) {
    byteArrays[i] = byteChars.charCodeAt(i);
  }
  return new Blob([byteArrays], { type: mimeType });
}

function abrirDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("No se pudo abrir IndexedDB."));
  });
}

export async function encolarReporteOffline(
  item: Omit<ReporteOfflineItem, "id" | "creadoOfflineEn"> & { blob?: Blob }
): Promise<ReporteOfflineItem> {
  const db = await abrirDB();
  // Guardamos solo tipos primitivos/serializables en IndexedDB para compatibilidad total (incl. Safari iOS)
  const registro: ReporteOfflineItem = {
    id: generarIdReporte(),
    creadoOfflineEn: new Date().toISOString(),
    base64SinPrefijo: item.base64SinPrefijo,
    mimeType: item.mimeType,
    lat: item.lat,
    lng: item.lng,
    tipo: item.tipo,
    comentario: item.comentario,
    municipio_id: item.municipio_id,
    colonia_id: item.colonia_id,
    ...(item.colonia_nombre ? { colonia_nombre: item.colonia_nombre } : {}),
    language: item.language,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(registro);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Error al guardar reporte offline."));
  });
  db.close();
  return registro;
}

export async function listarColaOffline(): Promise<ReporteOfflineItem[]> {
  if (typeof indexedDB === "undefined") return [];
  const db = await abrirDB();
  const items = await new Promise<ReporteOfflineItem[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as ReporteOfflineItem[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error("Error al leer cola offline."));
  });
  db.close();
  return items;
}

export async function contarColaOffline(): Promise<number> {
  const lista = await listarColaOffline();
  return lista.length;
}

export async function eliminarDeColaOffline(id: string): Promise<void> {
  const db = await abrirDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Error al limpiar cola offline."));
  });
  db.close();
}

/** Envía todos los reportes encolados en IndexedDB cuando hay conexión disponible (con bloqueo anti-duplicado). */
export async function sincronizarColaOffline(): Promise<{ enviados: number; restantes: number }> {
  if (syncEnCurso) return syncEnCurso;

  syncEnCurso = (async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const restantes = await contarColaOffline();
      return { enviados: 0, restantes };
    }
    const pendientes = await listarColaOffline();
    let enviados = 0;
    for (const item of pendientes) {
      try {
        const legacyBlob = (item as ReporteOfflineItem & { blob?: Blob }).blob;
        const blob =
          legacyBlob instanceof Blob
            ? legacyBlob
            : base64ABlob(item.base64SinPrefijo, item.mimeType || "image/jpeg");

        await enviarReporteCiudadano({
          id: item.id,
          blob,
          base64SinPrefijo: item.base64SinPrefijo,
          mimeType: item.mimeType || "image/jpeg",
          lat: item.lat,
          lng: item.lng,
          tipo: item.tipo,
          comentario: item.comentario,
          municipio_id: item.municipio_id,
          colonia_id: item.colonia_id,
          colonia_nombre: item.colonia_nombre,
          language: item.language,
        });
        await eliminarDeColaOffline(item.id);
        enviados++;
      } catch {
        // Si falla un envío (ej. señal inestable), conservamos el registro para el próximo intento.
      }
    }
    const restantes = await contarColaOffline();
    return { enviados, restantes };
  })();

  try {
    return await syncEnCurso;
  } finally {
    syncEnCurso = null;
  }
}
