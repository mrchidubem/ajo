# Ajo: the brief

**Point.** A digital ajo: a group saves together, every member pays the same amount each cycle, and one member receives the whole pot each cycle, in an agreed order, with every naira traceable.

**Why.** Rotating savings groups run on trust, chat messages and memory. Missed payments, disputes over who paid and late payouts break them. A ledger, reminders and automatic payouts make the trust checkable.

## Scope

| Must | Should (cut first if late) | Won't (this version) |
|---|---|---|
| Sign-up with an email code, sign-in, sessions | Admin console | Real money |
| Circles, invites, joining, payout order | Overdue flags for the owner | A mobile app |
| Contributions through Paystack test mode with verified webhooks | A second email provider | Chat |
| A double-entry ledger | Statement export as CSV | Other currencies |
| Payouts exactly once | | Identity verification (KYC) |
| Reminders and receipts | | |
| A statement page | | |
| Deployed with CI, tests and monitoring | | |

Built from the Should list: overdue flags and CSV export. Not built: the admin console and a second email provider.
