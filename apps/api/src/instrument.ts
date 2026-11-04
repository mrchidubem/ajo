import * as Sentry from "@sentry/node";

// Imported first by server.ts and jobs.ts, so errors during boot are caught too. No DSN, no reporting.
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV ?? "development",
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
  });
}
