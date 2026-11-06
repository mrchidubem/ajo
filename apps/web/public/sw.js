// Ajo's offline copy. It lets you read your last saved page with no network, and nothing else.
// Money can't move offline: anything that isn't a plain read goes to the network, or fails.
const VERSION = "ajo-v2";
const SHELL = `${VERSION}-shell`;
const DATA = "ajo-data";

/** What a member needs to read offline. Never a photo, a dispute picture or a receipt link. */
const READABLE = [
  /\/api\/v1\/users\/me$/,
  /\/api\/v1\/me\/(home|upcoming|payments|activity|goals|record)$/,
  /\/api\/v1\/circles$/,
  /\/api\/v1\/circles\/[^/]+(\/(statement|book|turns))?$/,
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(["/", "/manifest.webmanifest"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Signing out wipes the copy, so the next person on a shared phone sees nothing. */
self.addEventListener("message", (event) => {
  if (event.data === "clear-data") event.waitUntil(caches.delete(DATA));
});

/** Something happened: the phone shows it, even with Ajo closed. */
self.addEventListener("push", (event) => {
  let news = {};
  try {
    news = event.data ? event.data.json() : {};
  } catch {
    // an unreadable message still says something happened
  }
  event.waitUntil(
    self.registration.showNotification(news.title || "Ajo", {
      body: news.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { url: news.url || "/" },
    }),
  );
});

/** A tap goes to the right place: in Ajo, if it's open, and never off the site. */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let target = new URL(self.location.origin);
  try {
    const asked = new URL(event.notification.data?.url || "/", self.location.origin);
    if (asked.origin === self.location.origin) target = asked;
  } catch {
    // home, then
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const here = open.find((c) => new URL(c.url).origin === self.location.origin);
      if (!here) return self.clients.openWindow(target.href);
      return here.focus().then((c) => c.navigate(target.href));
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (READABLE.some((r) => r.test(url.pathname))) {
    event.respondWith(
      fetch(request)
        .then(async (res) => {
          if (res.ok) (await caches.open(DATA)).put(request, res.clone());
          // the session has ended: nothing saved may outlive it
          if (res.status === 401) await caches.delete(DATA);
          return res;
        })
        .catch(async () => (await caches.match(request)) ?? Response.error()),
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await caches.match("/")) ?? Response.error()));
    return;
  }
  // named by their contents, so a saved copy can never be out of date
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then(async (res) => {
            if (res.ok) (await caches.open(SHELL)).put(request, res.clone());
            return res;
          }),
      ),
    );
  }
});
