/**
 * Clave pública VAPID para notificaciones push (Firebase → Configuración del proyecto → Cloud
 * Messaging → Certificados push web). Es pública: puede ir en el código. También puede definirse con
 * VITE_FCM_VAPID_KEY. Si está vacía, la opción de notificaciones aparece desactivada.
 */
export const VAPID_KEY: string = ((import.meta.env.VITE_FCM_VAPID_KEY as string | undefined) ?? "").trim() || "";
