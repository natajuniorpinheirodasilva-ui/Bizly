// Bizly service worker: only shows push notifications (no offline cache, the panel always loads fresh).

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    Promise.all([
      // open panels refresh the bell right away
      self.clients.matchAll({ type: "window" }).then((ws) => ws.forEach((w) => w.postMessage({ type: "bizly-notification" }))),
      self.registration.showNotification(data.title || "Bizly", {
        body: data.body || "",
        icon: "/pwa/icon-192.png",
        badge: "/pwa/badge-96.png",
        data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/dashboard" },
      }),
    ]),
  );
});

// Tapping the notification focuses an open Bizly window (or opens one) on the booking's day.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/dashboard", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        return open.navigate(url);
      }
      return self.clients.openWindow(url);
    })(),
  );
});
