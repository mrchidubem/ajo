import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const api = env.VITE_API_URL ?? "";
  const demoOnly = env.VITE_DEMO_ONLY === "1";
  // the folder this build writes to (`--outDir` changes it). Writing to a fixed "dist" instead
  // rewrote the folder the local Worker serves, which restarted it in the middle of the browser tests.
  let out = "dist";
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        // a link preview needs a full address for its picture, and scripts can't help: crawlers don't run them
        name: "site-address",
        transformIndexHtml: (html) =>
          html.replace(/__SITE_URL__/g, env.VITE_SITE_URL ?? "https://ajo.josephokafor.workers.dev"),
      },
      {
        // the page may only talk to its own API: the address is known at build time
        name: "csp-api-address",
        apply: "build",
        configResolved(config) {
          out = config.build.outDir;
        },
        closeBundle() {
          const file = join(process.cwd(), out, "_headers");
          let headers = readFileSync(file, "utf8").replace("%API_URL%", api);
          if (demoOnly)
            headers = headers
              .replace("/*\n", "/*\n  X-Robots-Tag: noindex\n")
              .replace("/*\r\n", "/*\r\n  X-Robots-Tag: noindex\r\n");
          writeFileSync(file, headers);
          // fetched alongside the page, so the headline doesn't jump and the website's own screen isn't a second trip
          const assets = readdirSync(join(process.cwd(), out, "assets"));
          const font = assets.find((f) => /^archivo-latin-wdth-normal-.*\.woff2$/.test(f));
          const naira = assets.find((f) => /^archivo-naira-.*\.woff2$/.test(f));
          const landing = assets.find((f) => /^landing-.*\.js$/.test(f));
          const html = join(process.cwd(), out, "index.html");
          const tags = [font, naira]
            .filter(Boolean)
            .map((f) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/${f}" />`)
            .join("\n    ");
          // public/theme.js reads this: the website's own code and picture are fetched ahead only on the website
          const app = assets
            .filter((f) => /^(home|shell)-.*\.js$/.test(f))
            .map((f) => `/assets/${f}`)
            .join(",");
          const ahead = [
            landing && `<meta name="ajo-landing" content="/assets/${landing}" />`,
            app && `<meta name="ajo-app" content="${app}" />`,
          ]
            .filter(Boolean)
            .join("\n    ");
          writeFileSync(
            html,
            readFileSync(html, "utf8")
              .replace("<head>", `<head>\n    ${ahead}`)
              .replace("</head>", `  ${tags}\n  </head>`),
          );
        },
      },
    ],
    server: { port: 5173, strictPort: true, proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } } },
    preview: { port: 5173, strictPort: true, proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } } },
    build: {
      sourcemap: !demoOnly,
      // the site's security rules allow fonts from our own address only, so a font is never packed into the CSS
      assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
    },
  };
});
