# Runbook

| Symptom | Check | Fix |
|---|---|---|
| A paid member still shows Due | `select * from webhook_events where processed_at is null;` | The sweep retries every minute. If `received_at` is old, look at the worker's logs and at Paystack's status. |
| No webhook rows at all | Paystack dashboard, Webhooks, delivery log | Check the URL and that `PAYSTACK_SECRET_KEY` matches the dashboard. 401 means a signature mismatch. |
| A cycle is stuck in `paying` | `select id, claimed_at from cycles where status='paying';` | The daily sweep resumes it after 15 minutes with the same reference. It is safe to run again. |
| A payout failed | `select * from audit_log where action='payout.failed' order by at desc;` | The money is back in the pool and the owner was emailed. The next sweep retries. |
| A member was charged twice | `select * from audit_log where action='payment.duplicate_refund_due';` | Refund it in Paystack by the logged reference. It was never counted in the ledger. |
| Wrong amount | `select * from audit_log where action='payment.mismatch';` | The contribution stays failed. Investigate before anyone retries. |
| Reconciliation logged a problem | Run the query in `reconcile()` in `server/src/ledger.ts` | Do not edit the ledger: it is append-only. Post a correcting transaction with its own reference. |
| Emails are not arriving | `select * from outbox where sent_at is null order by created_at;` | Check the provider key. Rows retry; a sent row is never sent again. |

**Deploy order:** run migrations, then deploy the API, then the worker. Migrations must stay backward compatible with the running code.

**Roll back:** redeploy the previous image. Do not roll migrations back while money rows depend on them.
