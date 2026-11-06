// Before the first paint, so nobody who chose dark ever sees a flash of white.
(() => {
  try {
    const chosen = localStorage.getItem("ajo-theme");
    const framed = window.self !== window.top;
    const dark =
      !framed && (chosen === "dark" || (chosen === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  } catch (_) {
    document.documentElement.setAttribute("data-theme", "light");
  }
})();
