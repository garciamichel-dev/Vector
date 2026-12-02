/* Notificaciones push de VigiVector (Firebase Cloud Messaging) dentro del service worker de la app.
   Se carga con importScripts desde el service worker generado por Workbox (vite.config.ts). */
self.addEventListener("push", (event) => {
  let datos = {};
  try {
    datos = event.data ? event.data.json() : {};
  } catch (e) {
    datos = { notification: { title: "VigiVector", body: event.data ? event.data.text() : "" } };
  }
  const n = datos.notification || {};
  const extra = datos.data || {};
  const enlace = (datos.fcmOptions && datos.fcmOptions.link) || extra.link || "/tablero";
  event.waitUntil(
    self.registration.showNotification(n.title || extra.title || "VigiVector", {
      body: n.body || extra.body || "",
      icon: "/pwa-192x192.png",
      badge: "/pwa-192x192.png",
      data: { link: enlace },
      tag: extra.tag || undefined,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const destino = (event.notification.data && event.notification.data.link) || "/tablero";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ventanas) => {
      for (const v of ventanas) {
        if ("focus" in v) {
          v.navigate(destino);
          return v.focus();
        }
      }
      return self.clients.openWindow(destino);
    })
  );
});
