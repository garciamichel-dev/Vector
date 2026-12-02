/**
 * Registro del service worker (PWA) con actualización automática.
 * Antes, el celular podía seguir mostrando una versión vieja guardada en caché aunque el sitio ya
 * tuviera una nueva. Ahora: se busca versión nueva al abrir, al volver a la app y cada 30 minutos,
 * y en cuanto el nuevo service worker toma el control la página se recarga sola.
 */
import { registerSW } from "virtual:pwa-register";

if ("serviceWorker" in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, registro) {
      if (!registro) return;
      const buscar = () => {
        if (navigator.onLine) void registro.update().catch(() => {});
      };
      window.setInterval(buscar, 30 * 60 * 1000);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") buscar();
      });
    },
  });
}
