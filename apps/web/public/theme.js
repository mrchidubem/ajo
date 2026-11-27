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
  const signedIn = saved("ajo-signed-in") === "1" || window.location.search.includes("signed-in");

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
  // it is written in English, and it has the hero's picture
  if (hero && root && !lowData && (!language || language === "en")) {
    // tell the app there's a first paint on its way, so it doesn't draw its own loading screen over it
    window.__firstHeroWanted = true;
    // the website goes straight to its top: no loading mark first
    document.documentElement.classList.add("hero-coming");
    const paint = () => {
      if (window.__appStarted) return;
      root.replaceChildren(hero.content.cloneNode(true));
      window.__firstHero = performance.now();
    };
    // the picture needn't wait for anything
    const picture = document.createElement("link");
    picture.rel = "preload";
    picture.as = "image";
    picture.setAttribute("fetchpriority", "high");
    // the hero's picture: one file, or a set of sizes when it has them
    const img = hero.content.querySelector("img[fetchpriority]") ?? hero.content.querySelector("img");
    if (img.getAttribute("srcset")) {
      picture.setAttribute("imagesrcset", img.getAttribute("srcset"));
      picture.setAttribute("imagesizes", img.getAttribute("sizes") ?? "100vw");
    } else picture.href = img.getAttribute("src");
    document.head.appendChild(picture);
    // drawn in the wrong font, the headline wraps differently and pushes the page about when the right one arrives
    const font = document.fonts?.load('760 48px "Plus Jakarta Sans Variable"', "Ajo") ?? Promise.resolve();
    Promise.race([font, new Promise((done) => setTimeout(done, 1000))]).then(paint, paint);
  }
})();
