import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const api = env.VITE_API_URL ?? "";
  const demoOnly = env.VITE_DEMO_ONLY === "1";
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        // the page may only talk to its own API: the address is known at build time
        name: "csp-api-address",
        apply: "build",
        closeBundle() {
          const file = join(process.cwd(), "dist/_headers");
          let headers = readFileSync(file, "utf8").replace("%API_URL%", api);
          if (demoOnly)
            headers = headers
              .replace("/*\n", "/*\n  X-Robots-Tag: noindex\n")
              .replace("/*\r\n", "/*\r\n  X-Robots-Tag: noindex\r\n");
          writeFileSync(file, headers);
          // fetched alongside the page, so the headline doesn't jump and the website's own screen isn't a second trip
          const assets = readdirSync(join(process.cwd(), "dist/assets"));
          const font = assets.find((f) => /^archivo-latin-wdth-normal-.*\.woff2$/.test(f));
          const landing = assets.find((f) => /^landing-.*\.js$/.test(f));
          const html = join(process.cwd(), "dist/index.html");
          const tags = [
            font && `<link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/${font}" />`,
            landing && `<link rel="modulepreload" href="/assets/${landing}" />`,
            `<link rel="preload" as="image" fetchpriority="high" imagesrcset="/img/market-hero-640.webp 640w, /img/market-hero-860.webp 860w, /img/market-hero.webp 1400w" imagesizes="(max-width: 640px) 460px, 100vw" />`,
          ]
            .filter(Boolean)
            .join("\n    ");
          writeFileSync(html, readFileSync(html, "utf8").replace("</head>", `  ${tags}\n  </head>`));
        },
      },
    ],
    server: { port: 5173, strictPort: true, proxy: { "/api": "http://localhost:8787" } },
    preview: { port: 5173, strictPort: true, proxy: { "/api": "http://localhost:8787" } },
    build: { sourcemap: !demoOnly },
  };
});
