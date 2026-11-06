// Runs the real Worker on this laptop, against the stand-ins from dev.ts. TEST TOOL ONLY.
// Waits for the local Postgres first, because the Worker can't talk to a database that isn't there yet.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import net from "node:net";

const up = () =>
  new Promise((done) => {
    const s = net.connect(54329, "localhost", () => {
      s.end();
      done(true);
    });
    s.on("error", () => done(false));
  });
while (!(await up())) await new Promise((r) => setTimeout(r, 500));

const vars = {
  NODE_ENV: "development",
  APP_URL: "http://localhost:5173",
  CSRF_SECRET: "local-only-csrf-secret-local-only-csrf",
  DATA_KEY: "local-only-data-key-local-only-data-key",
  PAYSTACK_SECRET_KEY: "sk_test_local_stand_in",
  PAYSTACK_BASE_URL: "http://localhost:8788",
  RESEND_API_KEY: "local",
  RESEND_BASE_URL: "http://localhost:8788",
  EMAIL_FROM: "Ajo <no-reply@ajo.test>",
  ADMIN_EMAILS: process.env.ADMIN_EMAILS ?? "admin@ajo.test",
  BREACH_CHECK: "off",
  IDENTITY_REQUIRED: "off",
  GOOGLE_CLIENT_ID: "local",
  GOOGLE_CLIENT_SECRET: "local",
  GOOGLE_AUTH_URL: "http://localhost:8788/google/auth",
  GOOGLE_TOKEN_URL: "http://localhost:8788/google/token",
  LOG_LEVEL: process.env.LOG_LEVEL ?? "warn",
};
// wrangler reads this for local runs only, and it is git-ignored
writeFileSync(
  ".dev.vars",
  `${Object.entries(vars)
    .map(([k, v]) => `${k}="${v}"`)
    .join("\n")}\n`,
);
mkdirSync("../web/dist", { recursive: true }); // wrangler checks the folder exists; the tests use Vite's copy

const child = spawn("npx", ["wrangler", "dev", "--port", "8787"], { stdio: "inherit", shell: true });
child.on("exit", (code) => process.exit(code ?? 0));
