import { rmSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const RUN = Date.now().toString(36);
process.env.E2E_ADMIN ??= `admin-${RUN}@ajo.test`;
// every run starts from an empty database, so one run can never pass or fail because of another
if (!process.env.TEST_WORKER_INDEX) rmSync("apps/api/.pgdata-e2e", { recursive: true, force: true });

// The real web app against the real API on a real PostgreSQL.
// Only Redis, Paystack and email are stand-ins: see apps/api/scripts/dev.ts.
// E2E_RUNTIME=workers runs the same tests against the real Worker instead of the Node server
const WORKERS = process.env.E2E_RUNTIME === "workers";

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5173",
    channel: "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: WORKERS ? "npm run dev:standins -w @ajo/api" : "npm run dev:demo -w @ajo/api",
      url: WORKERS ? "http://localhost:8788/dev/emails" : "http://localhost:8787/health/live",
      reuseExistingServer: false,
      timeout: 300_000,
      env: { ADMIN_EMAILS: process.env.E2E_ADMIN!, PG_DATA: "../.pgdata-e2e" },
    },
    ...(WORKERS
      ? [
          {
            command: "npm run dev:workers -w @ajo/api",
            stdout: "pipe" as const,
            url: "http://localhost:8787/health/live",
            reuseExistingServer: false,
            timeout: 300_000,
            env: { ADMIN_EMAILS: process.env.E2E_ADMIN! },
          },
        ]
      : []),
    { command: "npm run dev -w @ajo/web", url: "http://localhost:5173", reuseExistingServer: false, timeout: 300_000 },
    // the real built site, for the one thing a dev server can't do: work offline
    // its own folder: the Worker watches dist, and rewriting it there restarts the Worker mid-request
    {
      command:
        "npm run build -w @ajo/web -- --outDir dist-e2e && npm run preview -w @ajo/web -- --outDir dist-e2e --port 5174 --strictPort",
      url: "http://localhost:5174",
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
