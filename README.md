# Ajo

Group savings you can check. Every member pays the same amount each cycle, one member receives the whole pot, and a double-entry ledger proves every kobo.

**Ajo runs in Paystack test mode and never holds anyone's money.** It refuses to start with a live key. A live launch would need a licensed payments partner and compliance work.

## The example

Five colleagues each pay ₦10,000 a month. Once all five have paid, that cycle's recipient receives ₦50,000, the next cycle opens, and the statement shows every kobo in and out.

## Hard problems

| Problem | What Ajo does |
|---|---|
| The browser lies about the amount | The server takes it from the circle. The client only says who is paying. |
| Webhooks arrive twice, or are forged | HMAC-SHA512 on the raw body, then the event id is stored under a unique key. The worker confirms with Paystack before believing it. |
| A retry pays twice | One conditional `UPDATE` claims the cycle: one row changed means this worker owns the payout. The transfer reference is the cycle id. |
| A crash mid-payout | A sweep resumes with the same reference. No lock is held while the provider is called. |
| The books drift | The database refuses an unbalanced transaction at commit, the ledger is append-only, and a nightly query looks for anything wrong. |

## Paying a contribution

```
Member      Frontend         API                    Paystack      Worker
  |-- Pay ----->|               |                       |            |
  |             |-- POST + key ->|-- store pending ---->|            |
  |             |<---- URL ------|<-- authorization_url |            |
  |-------- pays on Paystack's page ------------------->|            |
  |             |               |<-- signed webhook ----|            |
  |             |               |-- store event, queue ------------->|
  |             |               |                       |<-- verify -|
  |             |               |    ledger + paid + receipt, in one |
  |             |               |    transaction <-------------------|
```

## Stack

Node 22, TypeScript, Hono, Zod · PostgreSQL · Redis and BullMQ · Paystack (test mode) · React, Vite, Tailwind · Vitest, Playwright · Sentry

## Run it locally

Needs Node 22. PostgreSQL comes from npm and runs inside the project. Paystack is replaced by a local test checkout, and the queue runs in-process, so Redis is not needed for this demo.

```bash
npm install
npm run dev:api     # terminal 1: API on :8787, test checkout on :8788, Postgres on :54329
npm run dev:web     # terminal 2: the app on http://localhost:5173
```

Sign-up codes are printed in the API terminal.

## Tests

```bash
npm test            # API and money tests, against a real PostgreSQL
npm run e2e         # the whole product in a real browser (run the two dev commands first)
```

## Production

`server/src/main.ts` is the API and `server/src/worker.ts` is the worker. Both need the variables in `.env.example`. Run `npm run migrate -w server` on deploy. See [docs/runbook.md](docs/runbook.md), [docs/security.md](docs/security.md) and [docs/adr-001-stack.md](docs/adr-001-stack.md). The API documents itself at `/docs`.
