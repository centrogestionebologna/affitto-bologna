/* Service worker per le notifiche push di Affitto Bologna.
   Mostra la notifica ricevuta e apre la pagina giusta al click. */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data;

  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }

  const title = data.title || "Affitto Bologna";
  const options = {
    body: data.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: data.tag || undefined,
    data: { url: data.url || "/" },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const url = event.notification.data?.url || "/";
  const target = new URL(url, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of windows) {
        if (client.url === target) return client.focus();
      }

      const aperta = windows.find(
        (client) => new URL(client.url).origin === self.location.origin
      );

      if (aperta && "navigate" in aperta) {
        try {
          await aperta.navigate(target);
          return aperta.focus();
        } catch {
          // se la navigazione non è possibile, apre una nuova finestra
        }
      }

      return self.clients.openWindow(target);
    })()
  );
});
