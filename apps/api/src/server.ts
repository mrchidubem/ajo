import "./instrument.js";
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { buildContainer } from "./container.js";
import { productionEdges } from "./edges.js";

const cfg = loadConfig();
const { edges, close } = productionEdges(cfg);
const app = createApp(buildContainer(cfg, edges));
const server = serve({ fetch: app.fetch, port: cfg.PORT }, (i) => edges.log.info({ port: i.port }, "api listening"));

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  edges.log.info({ signal }, "shutting down");
  // a stuck connection must not stop the restart: leave after 10 seconds regardless
  setTimeout(() => process.exit(1), 10_000).unref();
  await new Promise((done) => server.close(done));
  await close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
