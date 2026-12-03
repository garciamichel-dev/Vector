import { cabeceraAppCheck } from "./appcheck";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { storage } from "./firebase";

/**
 * Sube la fotografía del reporte a Firebase Storage.
 * Si el bucket de Storage aún no está activado en el proyecto o falla por red/permisos,
 * utiliza automáticamente el respaldo seguro del servidor (`/api/uploads/reporte-foto`).
 */
export async function subirFotoReporte(
  blob: Blob,
  mimeType: string,
  reporteId: string,
  base64SinPrefijo: string
): Promise<string> {
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  const storagePath = `reportes/${reporteId}/foto.${ext}`;

  try {
    const storageRef = ref(storage, storagePath);
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("storage-timeout")), 7000)
    );
    await Promise.race([
      uploadBytes(storageRef, blob, { contentType: mimeType }),
      timeoutPromise,
    ]);
    return await getDownloadURL(storageRef);
  } catch {
    // Respaldo automático al servidor local cuando Storage no está activado aún
    const response = await fetch("/api/uploads/reporte-foto", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await cabeceraAppCheck()) },
      body: JSON.stringify({
        imageBase64: base64SinPrefijo,
        mimeType,
        reporteId,
      }),
    });
    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error ?? "No se pudo almacenar la fotografía del reporte.");
    }
    const data = (await response.json()) as { url: string };
    return data.url;
  }
}
