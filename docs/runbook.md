# Runbook

## Is it working?

`/status` is public. `GET /metrics` with `Authorization: Bearer $METRICS_TOKEN` gives the numbers below. Without the token it is a 404.

Every 5 minutes the worker checks the first five rows below, and emails `ADMIN_EMAILS` and reports to Sentry, at most once an hour per alert. If the worker itself is down nothing fires, so point an outside uptime check at `/health/ready` too.

| Alert when | Metric | Means | First move |
|---|---|---|---|
| Above 0 for 15 minutes | `ajo_payouts_stuck` | A pot is in `paying` with no answer | The sweep asks Paystack before retrying. Check the provider's status |
| Above 300 seconds | `ajo_outbox_oldest_seconds` | Emails and texts aren't leaving | Is the worker running? Is Redis up? |
| Above 50 for 15 minutes | `ajo_webhooks_waiting` | Payments aren't being confirmed | The worker, then Paystack's verify |
| Above 90,000 seconds | `ajo_books_checked_seconds_ago` | The nightly check didn't run | The worker's schedule |
| Above 0 | `ajo_disputes_overdue` | A member was promised an answer and hasn't had one | Admin console |
| Any `book_seal_broken` in the console | | Someone changed the book. Treat as an incident | Stop writes, keep the database as it is, compare with a backup |

## Symptoms

| Symptom | Check | Fix |
|---|---|---|
| A paid member still shows Due | `select * from webhook_events where processed_at is null;` | Retried every 5 minutes. Then look at the worker's logs and at Paystack |
| A member says they paid and it's missing | Admin console, "Paid, but it doesn't show" | "Found" only works if Paystack confirms. While it's open they can't be marked missed, for 48 hours |
| No webhook rows at all | Paystack dashboard, webhook delivery log | Check the URL and that the key matches. A 401 is a signature mismatch |
| A pot is stuck in `paying` | `select id, claimed_at from cycles where status='paying';` | The sweep asks the provider after 10 minutes, and only sends again if it has never heard of the reference |
| A pot is held | Review list: `payout.held_no_account`, `payout.held_no_identity` | The member was emailed. It goes at the next sweep after they fix it |
| Held-back money didn't arrive | `select * from money_out where status<>'sent';` | Retried hourly, 5 tries, then `money_out.stopped_retrying` on the review list |
| A member was charged twice | Review list: `payment.duplicate_refund_due` | Press Refund. It was never counted in the ledger |
| Wrong amount | Review list: `payment.mismatch` | The contribution stays failed. Investigate before anyone retries |
| The books show a problem | `select problems from reconcile_runs order by id desc limit 1;` | Never edit the ledger. Post a correcting transaction with its own reference |
| A feature is misbehaving | Set `FEATURES_OFF=swaps,cash` and restart | Choices: `swaps`, `votes`, `disputes`, `cash`, `messages`, `goals`, `records`, `texts`, `photos`. Money already moving keeps moving |

## Deploying

Order: migrations, then the API, then the workers. The old code keeps running while a migration lands, so migrations from 010 on must be backward compatible. `npm run check:migrations` refuses drops, renames, type changes, required columns with no default, and indexes without `CONCURRENTLY`. To remove something: stop using it in one release, drop it in a later one.

Roll back by redeploying the previous image. Never roll back a migration that money rows depend on.

The live site is the worker `ajo` on the personal Cloudflare account, and `apps/api/wrangler.jsonc` names that account, so a deploy under any other login is refused. From `apps/api`, with that login:

```
npm run build -w @ajo/shared && npm run build -w @ajo/web
XDG_CONFIG_HOME="$HOME/.cf-personal" npx wrangler deploy
```

The old address is a separate worker on the work account, `deploy/old-address`. It forwards and does nothing else: the database, the queue and the scheduled jobs run only on the live site, so nothing runs twice.

## Backups

Keep point-in-time recovery on. At least monthly, restore to a new database and run the same checks as `scripts/restore-drill.ts`: row and money totals match, `reconcile` finds nothing, and every seal chain is whole. An untested backup doesn't count.

## Data requests (NDPA)

A member can download everything from Settings, and delete their account once their circles are finished and nothing is owed. Deleting removes who they were and keeps the anonymous money record, because it is also other people's money. If someone writes in instead, use the same two actions on their behalf.
