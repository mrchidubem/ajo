# The standard Ajo is built to

Sources: The Lead Map (Section 3), the AJO rows of The Master Lane, and how Kyrier is structured.
The approved design in `design/` is the visual target. If this file and the code disagree, the code is wrong.

## Structure

- `apps/api`, `apps/web`, `packages/shared` (npm workspaces). Zod schemas both sides use live in `@ajo/shared`.
- One composition root, `container.ts`. `new` for a service appears nowhere else.
- `server.ts` reads like a short list: config, container, app, listen. `jobs.ts` is the only home of BullMQ workers.
- Every module: `routes.ts` (HTTP only) → `service.ts` (rules and transactions) → `repository.ts` (SQL only).
- `npm run audit` fails the build if a module breaks these boundaries.

## Rules that must hold

| Area | Rule |
|---|---|
| Config | Validated once, frozen, boot refuses with the variable's name. A key not starting `sk_test_` refuses to boot |
| Passwords | Argon2id (19456, 2, 1). At least 15 characters, 64+ allowed, breached passwords refused |
| Sessions | `__Host-session`, 32 random bytes, only the SHA-256 stored. 12 hours absolute, 15 minutes idle. New token at every sign-in |
| Sign-up and sign-in | One door: a code, as an HMAC in Redis, 10 minutes, 5 tries. The same answer and the same email for a registered address. A password is optional, added in Settings |
| CSRF | HMAC of the session token in `X-CSRF-Token`, constant-time compare, Origin check, SameSite=Lax |
| Middleware order | request id, logger, secure headers, CORS, body limit (64 KB), rate limit, guards, routes |
| Errors | One `problem+json` shape from one table: `{ type, title, status, detail, code, requestId, errors }`. No stack in a body |
| Validation | 422 with field errors, on every route |
| Authorisation | Membership inside the query. No row means 404, never confirming a circle exists |
| Rate limits | Per IP and per email. 429 with `Retry-After`. Auth routes fail closed if Redis is down |
| Money | Integer kobo. Amount read from the circle, never the client. Pending row committed before Paystack is called |
| Idempotency | Same key, same answer. Same key on another cycle, 422. One paid row per member per cycle, by the database |
| Webhooks | HMAC-SHA512 of the raw body. Event id `event:data.id`, unique. Queue, answer 200 at once |
| Settling | Verify with Paystack first. Lock the row. Ledger, status, outbox and audit in one transaction |
| Ledger | Database refuses an unbalanced transaction at commit. Append-only. Reference unique |
| Payouts | One conditional claim, cycle id as the transfer reference. No lock held while calling the provider. Ask the provider before any retry |
| State moves | `UPDATE … WHERE status = <expected>`, so a late event can never move a row backwards |
| Email | Sign-up code sent directly. Everything else through the outbox, relay with `FOR UPDATE SKIP LOCKED`, one `email_deliveries` row per message |
| Jobs | Named queues, Zod payload with a version, retries with backoff, failures kept visible, schedulers in `Africa/Lagos` |
| Reconciliation | Nightly: unbalanced transactions, paid without a ledger line, a ledger line without a payment, and Paystack's list against ours |
| Observability | pino JSON with redaction, request id everywhere including jobs, Sentry, `/health/live` and `/health/ready` |
| Shutdown | SIGTERM: stop taking work, drain, close pool and Redis, flush Sentry, exit 0 |
| Docs | OpenAPI generated from the Zod schemas, listing each route's errors. README, ADRs, runbook, security checklist |

## Tests

- Against a real PostgreSQL, app called in-process with `app.request()`. Fakes only at the network edge.
- Folders follow Kyrier: `test/api`, `test/security`, `test/failure`, `test/unit`, `test/harness`.
- `test/failure` is a catalogue: each way money can go wrong has one numbered test.
- The browser test drives the real web app against the real API.

## Beyond the Lead Map's scope, added because the approved design shows them

Forgot password, two-step sign-in, member records, autopay, refunds, Pidgin. The Lead Map marks several of these as
"after launch". They are built after the Must scope is proven, and each is labelled in the code's tests.
