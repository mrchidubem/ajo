# What real money needs

Ajo refuses to start with a live key, on purpose. This is what has to be true before that changes.

## People

| Who | What for |
|---|---|
| Lawyer (Nigeria, fintech) | CBN licensing; whether holdback is deposit-taking; terms; turn swaps must stay free, because a paid swap could read as interest; whether sharing a payment record or locking out a debtor needs extra consent; NDPA registration |
| Licensed payments partner | Who legally holds the pool and the held-back money |
| Native speakers: Yoruba, Igbo, Hausa, Pidgin | Read each dictionary in `apps/web/src/lib` top to bottom. They are first drafts and the app says so. Remove the `DRAFT` note in `lang.tsx` when done. Emails are English only so far |
| Independent security tester | A penetration test, on a staging copy, before any real money |
| Photographer | Own photos with signed consent. The landing page uses a CC BY market photo (`design/CREDITS.md`) with its credit in the footer. That license covers the photographer, not the people pictured, so **replace it before promoting the site**. Its location is unknown, so it must never be described as Nigeria |

## Accounts

| Account | Variable | What is waiting on it |
|---|---|---|
| Paystack test key | `PAYSTACK_SECRET_KEY` | Bank transfer, USSD, direct debit and identity checks have only run against a stand-in. Direct debit's webhook name is unconfirmed |
| Redis | `REDIS_URL` | `scripts/redis-proof.ts` has never run |
| Neon or other Postgres | `DATABASE_URL` | The restore drill has only run on a local file copy, because the local Postgres ships no `pg_dump` |
| Email (Resend) | `RESEND_API_KEY` | |
| Termii, for SMS and WhatsApp | `TERMII_API_KEY` | Never sent a real text. WhatsApp may also need approved message templates |
| Node host and domain | | Only the demo is deployed, at ajo.josephokafor.workers.dev. The API isn't. The name Ajo and its domain are still to be decided |
| Sentry | `SENTRY_DSN` | |
| Cloudflare Workers paid plan | | The account is on the free plan. One password check costs about a second of CPU, and two in one request were cut off at about 2 seconds, so changing an existing password may fail there. After upgrading, add `"limits": { "cpu_ms": 30000 }` to `apps/api/wrangler.jsonc` |
| Phone alerts | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Hidden until both are set. `npx web-push generate-vapid-keys` makes a pair. Never tested on a real iPhone |
| Google Cloud, for "Continue with Google" | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The button is hidden until both are set. Has only run against a stand-in. Redirect address: `APP_URL/api/v1/auth/google/callback` |
| Google Play | | Nothing is built or submitted. See `docs/play-store/README.md` |

## Before the first real naira

- [ ] Everything above
- [ ] `IDENTITY_REQUIRED=on`, `PAYOUT_PROVIDER=paystack`
- [ ] A live-key config change, reviewed, because today's boot check refuses it
- [ ] Paystack's fees confirmed against `packages/shared/src/rules.ts`
- [ ] A restore drill on the real database, and alerts firing to a real person
- [ ] A small real circle among people who know it's a pilot
