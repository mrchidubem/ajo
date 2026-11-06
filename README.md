# Ajo

Ajo, without the wahala. Group savings you can check.

Every member pays the same amount each cycle, and one member receives the pot. Ajo adds what a notebook can't: money that is held back so nobody can collect and run, a book each member's own phone can verify, receipts anyone can scan, and turn changes that only happen by agreement and on the record.

**Ajo runs in Paystack test mode and never holds anyone's money.** It refuses to start with a live key. A live launch needs a licensed payments partner and a lawyer: see [docs/launch.md](docs/launch.md).

## What happens when someone stops paying

| Step | What Ajo does |
|---|---|
| Before | Reminders 3 days and 1 day before, by email, and by SMS or WhatsApp once connected |
| Grace | A fixed number of days after the due date, 3 by default, set before the circle starts |
| Held back | 20% of an early pot by default waits behind, never more than that person still owes. It comes home as they finish paying |
| They stop | Held money covers them first. Anything more is a debt to the person who was short |
| The pot | Goes out with what is really there, so nobody waits for ever |
| Afterwards | Someone who hasn't collected moves to the back, and the debt comes out of their pot first. A debtor can't join or start another circle until it's paid |

Decision and limits: [docs/adr-002-when-someone-stops-paying.md](docs/adr-002-when-someone-stops-paying.md).

## Layout

| Path | What it is |
|---|---|
| `apps/api` | Hono API and BullMQ workers. Every module is `routes.ts` → `service.ts` → `repository.ts` |
| `apps/web` | React app, the approved passbook design, and a no-account demo at `/demo` |
| `packages/shared` | Zod schemas, DTOs and the money rules both sides use |
| `design/` | The approved design source |
| `server/`, `web/` | The first version, kept until the owner decides to remove it. Nothing uses them |

`docs/standard.md` is the standard this is built to. `npm run audit` fails the build if a module breaks the boundaries.

## Run it locally

Needs Node 22. PostgreSQL comes from npm. Paystack is replaced by a local checkout and the queue runs in-process, so no accounts are needed.

```bash
npm install
npm run dev:api     # API on :8787, test checkout on :8788, Postgres on :54329
npm run dev:web     # the app on http://localhost:5173
```

Codes and emails print in the API terminal. `/demo` works with no account at all.

## Checks

```bash
npm run lint        # Biome, module boundaries, migration safety, every string has Pidgin
npm run typecheck
npm test            # API, money and failure tests, on a real PostgreSQL
npm run e2e         # the whole product in a real browser, with accessibility and offline checks

cd apps/api
node scripts/prove-tests-bite.mjs        # breaks each protection on purpose, and expects the tests to fail
npx tsx scripts/load.ts 100 10 50        # 100 circles of 10, 50 at a time, then checks every kobo
npx tsx scripts/restore-drill.ts         # restores a copy, and proves the money and the seals survived
REDIS_URL=... npx tsx scripts/redis-proof.ts   # real Redis and BullMQ

cd apps/web && npm run build && node scripts/check-size.mjs   # size budget for cheap phones
node scripts/check-lighthouse.mjs                              # speed and accessibility floors, as a phone on a slow network
```

## Deploying

| Part | Where | Notes |
|---|---|---|
| Web | Cloudflare Workers static assets (`apps/web/wrangler.jsonc`) | `npm run build`, then `wrangler deploy`. Set `VITE_API_URL`, which fills `%API_URL%` in the CSP |
| API and workers | Any Node host, from the `Dockerfile` | Two processes from one image: `node apps/api/dist/server.js` and `node apps/api/dist/jobs.js` |
| Database | PostgreSQL, such as Neon | Run `npm run migrate -w @ajo/api` first |
| Queue and codes | Redis 6.2 or newer | |

**The public demo** is the same site with no API behind it: `npm run build:demo -w @ajo/web`, then `wrangler deploy` from `apps/web`. Everything outside `/demo` says real accounts aren't open yet, and search engines are told to stay away. Its worker is `ajo-demo`, so it can never replace the real site.

**The live site** is the whole app on one Cloudflare Worker, `apps/api/wrangler.jsonc`, at https://ajo.josephokafor.workers.dev. The old address, ajo.kyrier.workers.dev, only forwards there: see `deploy/old-address`.

On a Node host, the API and workers hold open connections to Postgres and Redis, with Cloudflare in front as CDN and WAF. The variables are in `apps/api/.env.example`. Steps and alerts are in [docs/runbook.md](docs/runbook.md).
