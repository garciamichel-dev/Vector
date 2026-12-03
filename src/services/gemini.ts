import { cabeceraAppCheck } from "./appcheck";
import type { EvaluacionIA, TipoCriadero } from "../data/types";

/**
 * Solicita al servidor el análisis de la fotografía del criadero mediante Gemini.
 * Nunca se expone ninguna clave de API en el navegador.
 */
export async function analizarFotoCriadero(params: {
  imageBase64: string;
  mimeType: string;
  tipoSugerido: TipoCriadero;
  language: "es" | "en" | "yua";
}): Promise<EvaluacionIA> {
  const response = await fetch("/api/gemini/analizar-criadero", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await cabeceraAppCheck()) },
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error ?? "Error al analizar la fotografía con IA.");
  }

  return (await response.json()) as EvaluacionIA;
}
