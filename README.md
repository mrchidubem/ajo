# Ajo

**Group savings people can trust.** Every member pays the same amount each cycle and one member receives the pot. Ajo adds what a notebook can't: payments that are checked with Paystack before they count, a ledger every member can verify, live chat for the circle, and rules that stop anyone collecting early and running.

**[Open Ajo](https://ajo.josephokafor.workers.dev)** · **[Try the demo, no account](https://ajo.josephokafor.workers.dev/demo)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screens/ajo-home-dark.webp">
  <img alt="Ajo's home screen: what you have paid this year, your next pot and what's coming up" src="docs/screens/ajo-home-light.webp" width="100%">
</picture>

## What it does

- **Pay without leaving the app.** Paystack's checkout opens over Ajo; when it says done, the server asks Paystack directly, so only Paystack's answer counts.
- **A record every member can check.** A double-entry ledger: every movement is two entries that must balance, to the kobo.
- **Live circle chat.** Everyone, or privately with anyone in the circle, with photos, PDFs, voice notes, typing and read receipts.
- **Turns are earned by trust.** Someone new starts at the back, and an owner can require a verified identity and autopay before anyone takes an early turn.
- **Five languages:** English, Nigerian Pidgin, Yoruba, Igbo and Hausa, checked on every build.

<p>
  <img alt="Paying in Ajo" src="docs/screens/ajo-pay-light.webp" width="66%">
  <img alt="The circle's chat on a phone" src="docs/screens/ajo-chat-light-phone.webp" width="22%">
</p>

## Engineering

| | |
|:--|:--|
| **The amount is never trusted** | The server decides what each member owes; the browser only says who is paying. |
| **The payout runs exactly once** | A queued job claims the cycle under a lock, so a retry or a second copy of the job can never pay twice. |
| **Tests that bite** | 356 server tests on a real PostgreSQL. A script breaks each of 41 protections on purpose and expects a test to fail for every one. |
| **One codebase, two runtimes** | The same app runs on Cloudflare Workers (Hyperdrive, Queues, Durable Objects) and on Node (Redis, BullMQ, WebSockets). The live site runs on Workers. |
| **Private stays private** | A circle's live room only carries a message to the people allowed to see it. |

```mermaid
flowchart LR
  P[Phone] -->|HTTPS| W[Ajo Worker: Hono API + web app]
  P <-->|WebSocket| R[Circle room: Durable Object]
  W --> H[(PostgreSQL via Hyperdrive)]
  W --> Q[[Queue: payouts, reminders]]
  Q --> W
  W -->|verify payment| S[Paystack]
  S -->|signed webhook| W
```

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
