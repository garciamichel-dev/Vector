import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { VAPID_KEY } from "../config/push";
import { agregarTokenPush } from "./gestion";
import { app } from "./firebase";

export type EstadoPush = "no_configurado" | "no_soportado" | "bloqueado" | "activo" | "inactivo";

export async function estadoPush(): Promise<EstadoPush> {
  if (!VAPID_KEY) return "no_configurado";
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !(await isSupported().catch(() => false))) {
    return "no_soportado";
  }
  if (Notification.permission === "denied") return "bloqueado";
  return Notification.permission === "granted" ? "activo" : "inactivo";
}

/** Pide permiso, obtiene el token de este dispositivo y lo guarda en el perfil del usuario. */
export async function activarPush(uid: string): Promise<EstadoPush> {
  const estado = await estadoPush();
  if (estado === "no_configurado" || estado === "no_soportado" || estado === "bloqueado") return estado;
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") return permiso === "denied" ? "bloqueado" : "inactivo";
  const registro = await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: registro });
  if (token) await agregarTokenPush(uid, token);
  return "activo";
}

/** Con la app abierta, FCM no muestra la notificación: se muestra aquí. */
export async function escucharPushEnPrimerPlano(): Promise<void> {
  if ((await estadoPush()) !== "activo") return;
  onMessage(getMessaging(app), (m) => {
    const n = m.notification ?? {};
    if (Notification.permission === "granted") {
      void navigator.serviceWorker.ready.then((r) =>
        r.showNotification(n.title ?? "VigiVector", { body: n.body ?? "", icon: "/pwa-192x192.png",
          data: { link: m.fcmOptions?.link ?? "/tablero" } }));
    }
  });
}
