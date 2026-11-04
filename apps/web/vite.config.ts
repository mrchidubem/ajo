import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const api = loadEnv(mode, process.cwd(), "VITE_").VITE_API_URL ?? "";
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
          writeFileSync(file, readFileSync(file, "utf8").replace("%API_URL%", api));
        },
      },
    ],
    server: { port: 5173, strictPort: true, proxy: { "/api": "http://localhost:8787" } },
    preview: { port: 5173, strictPort: true, proxy: { "/api": "http://localhost:8787" } },
    build: { sourcemap: true },
  };
});
