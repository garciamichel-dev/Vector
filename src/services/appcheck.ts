import { tokenAppCheck } from "./firebase";

/** Cabecera con el token de App Check para el servidor propio (vacía si App Check no está configurado). */
export async function cabeceraAppCheck(): Promise<Record<string, string>> {
  const t = await tokenAppCheck();
  return t ? { "X-Firebase-AppCheck": t } : {};
}
