// Runs before the first paint, so nobody who chose dark sees a flash of white,
// and a visitor to the website sees its top at once, even on a slow phone, before any of the app's code has arrived.
(() => {
  let saved = (_key) => null;
  try {
    localStorage.getItem("ajo-theme");
    saved = (key) => localStorage.getItem(key);
  } catch (_) {
    // no storage: everything falls back to the plain choices
  }

  const framed = window.self !== window.top;
  const chosen = saved("ajo-theme");
  const dark =
    !framed && (chosen === "dark" || (chosen === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");

  const fetchAhead = (href) => {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = href;
    document.head.appendChild(link);
  };
  const ahead = (name) => document.querySelector(`meta[name="${name}"]`)?.content;
  const path = window.location.pathname;
  const signedIn = saved("ajo-signed-in") === "1";

  if (path !== "/" || signedIn) {
    // someone going into the app: its first screens, and none of the website
    const app = (ahead("ajo-app") ?? "").split(",").filter(Boolean);
    const inApp = signedIn || path === "/demo" || path.startsWith("/demo/") || path.startsWith("/circles");
    if (inApp) app.forEach(fetchAhead);
    return;
  }

  const code = ahead("ajo-landing");
  if (code) fetchAhead(code);
  const language = saved("ajo-lang");
  const lowData = saved("ajo-low-data") === "1" || navigator.connection?.saveData === true;
  const hero = document.getElementById("first-hero");
  const root = document.getElementById("root");
  // it is written in English, and it has the big picture
  if (hero && root && !lowData && (!language || language === "en")) {
    root.replaceChildren(hero.content.cloneNode(true));
    window.__firstHero = performance.now();
  }
})();
