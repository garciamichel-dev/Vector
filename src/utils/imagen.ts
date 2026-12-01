export interface ImagenProcesada {
  blob: Blob;
  base64SinPrefijo: string;
  dataUrl: string;
  mimeType: "image/jpeg";
  width: number;
  height: number;
}

/**
 * Comprime la fotografía a un máximo de 1280 px por lado y la re-codifica
 * mediante Canvas en JPEG para eliminar por completo los metadatos EXIF.
 */
export async function comprimirYLimpiarExif(file: File): Promise<ImagenProcesada> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("No se pudo leer la imagen seleccionada."));
      el.src = objectUrl;
    });

    const maxLado = 1280;
    const escala = Math.min(1, maxLado / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * escala));
    const height = Math.max(1, Math.round(img.height * escala));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("No se pudo inicializar el procesador gráfico del navegador.");
    }
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    const base64SinPrefijo = dataUrl.split(",")[1] ?? "";

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Error al comprimir la imagen."))),
        "image/jpeg",
        0.82
      );
    });

    return {
      blob,
      base64SinPrefijo,
      dataUrl,
      mimeType: "image/jpeg",
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
