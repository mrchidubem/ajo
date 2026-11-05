import * as Sentry from "@sentry/node";

// Imported first by server.ts and jobs.ts, so errors during boot are caught too. No DSN, no reporting.
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV ?? "development",
    // Nothing about people leaves for Sentry: no user fields, cookies (the session), headers, query strings,
    // or bodies (passwords, codes, bank numbers). Sentry 11 collects all of these unless told not to.
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, urlQueryParams: false, httpBodies: [] },
    tracesSampleRate: 0.1,
  });
}
