const op = (summary: string, security: "session" | "signature" | "none", extra: object = {}) => ({
  summary,
  security: security === "session" ? [{ session: [] }] : [],
  "x-guard": security,
  responses: { default: { description: "JSON, or { error: { code, message, requestId } }" } },
  ...extra,
});

export const openApi = {
  openapi: "3.1.0",
  info: { title: "Ajo API", version: "1.0.0", description: "Group savings you can check. Runs in Paystack test mode. Every write needs the session cookie and the x-csrf-token header, except the webhook, which proves itself with its signature." },
  components: { securitySchemes: { session: { type: "apiKey", in: "cookie", name: "__Host-session" } } },
  paths: {
    "/api/v1/auth/signup": { post: op("Send a code and open a sign-up ticket (rate limited)", "none") },
    "/api/v1/auth/verify": { post: op("Ticket + code: create the user and a session", "none") },
    "/api/v1/auth/signin": { post: op("Set the session cookie (rate limited)", "none") },
    "/api/v1/auth/signout": { post: op("Revoke the session", "session") },
    "/api/v1/users/me": { get: op("The current user and the CSRF token", "session") },
    "/api/v1/users/me/payout-account": { put: op("Save the bank account payouts go to", "session") },
    "/api/v1/circles": { get: op("My circles", "session"), post: op("Create a circle", "session") },
    "/api/v1/circles/{id}": { get: op("One circle (404 for non-members)", "session") },
    "/api/v1/circles/{id}/order": { put: op("Owner: set the payout order before the start", "session") },
    "/api/v1/circles/{id}/start": { post: op("Owner: start the circle; the payout order is now fixed", "session") },
    "/api/v1/circles/{id}/invites": { post: op("Owner: a signed invite link, valid 7 days", "session") },
    "/api/v1/invites/{token}": { get: op("What an invite is for", "session") },
    "/api/v1/invites/{token}/accept": { post: op("Join the circle", "session") },
    "/api/v1/cycles/{id}/contributions": { post: op("Start a payment; needs an Idempotency-Key. The amount comes from the circle, never the client", "session") },
    "/api/v1/webhooks/paystack": { post: op("Records and queues a signed event", "signature") },
    "/api/v1/circles/{id}/statement": { get: op("The ledger lines for this circle", "session") },
    "/api/v1/circles/{id}/statement.csv": { get: op("The same, as CSV", "session") },
    "/health": { get: op("Health check", "none") },
  },
};

export function docsHtml() {
  const esc = (s: string) => s.replace(/[&<>]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[x]!);
  const rows = Object.entries(openApi.paths)
    .flatMap(([path, ops]) => Object.entries(ops).map(([m, o]) => `<tr><td><b>${m.toUpperCase()}</b></td><td><code>${esc(path)}</code></td><td>${(o as { "x-guard": string })["x-guard"]}</td><td>${esc((o as { summary: string }).summary)}</td></tr>`))
    .join("");
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ajo API</title>
<style>body{font:15px/1.5 system-ui;margin:40px auto;max-width:980px;padding:0 20px;color:#111}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #e5e5e5;padding:8px 10px;vertical-align:top}code{font-size:13px}</style>
<h1>${esc(openApi.info.title)}</h1><p>${esc(openApi.info.description)}</p><p>Machine-readable: <code>/openapi.json</code></p><table>${rows}</table>`;
}
