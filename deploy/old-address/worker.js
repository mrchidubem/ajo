// Ajo's old address. Ajo lives at NEW_HOME now, and this only sends people there, keeping the page they asked for.
const NEW_HOME = "https://ajo.josephokafor.workers.dev";

// A phone that opened Ajo here keeps an offline copy, and would go on showing it. A redirect can't replace that copy,
// because browsers refuse a redirect for a service worker, so this one is served as it is. It deletes the copy, then
// moves the open page to the same place at the new address.
const FORGET_THIS_ADDRESS = `
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      for (const key of await caches.keys()) await caches.delete(key);
      await self.registration.unregister();
      for (const page of await self.clients.matchAll({ type: "window" })) {
        const at = new URL(page.url);
        await page.navigate("${NEW_HOME}" + at.pathname + at.search).catch(() => {});
      }
    })(),
  );
});
`;

export default {
  fetch(request) {
    const from = new URL(request.url);
    if (from.pathname === "/sw.js") {
      return new Response(FORGET_THIS_ADDRESS, {
        headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" },
      });
    }
    // 308 keeps a POST a POST, and tells search engines the page has moved for good
    return Response.redirect(`${NEW_HOME}${from.pathname}${from.search}`, 308);
  },
};
