# ADR-002: when someone stops paying

**Status.** Decided by the owner, 5 November 2026.

**Problem.** The first version let a pot wait until everyone paid. One non-payer froze the circle for ever, and someone who had already collected could simply stop, with nothing to stop them. This is the main reason people fear ajo.

## Decision

Holdback, plus a debt to whoever was short, plus order by payment record, with a grace period fixed before the start.

| Choice | Value | Why |
|---|---|---|
| Grace | 3 days by default, 0 to 14, fixed at the start | Long enough for a late salary, short enough that the receiver isn't left waiting |
| Holdback | 20% by default; 0, 10, 20 or 30, fixed at the start | Enough to cover about two missed cycles in a circle of ten, while the first person still gets most of their pot |
| Holdback cap | Never more than the person still owes | It can only protect. It can't become a hidden charge |
| Release | As soon as it exceeds what they can still miss, and all of it at the end | The money comes home early, not only at the finish |
| Short pot | Pays what is really there | Nobody waits for ever. A debt is recorded, in plain view |
| Debt paid from | Late payment, then the debtor's own pot, then leftover holdback | In that order of what's available; the longest-waiting creditor is paid first |
| Lock-out | A debtor can't join or start another circle | The cost of running is losing the next circle, which is what a member actually values |

## What it does not do

- **It doesn't cover everything.** If the first of ten collects and stops at once, the holdback covers two cycles and the rest is a debt that may never be paid. People later in the order can be left short.
- **No guarantee fund.** Thrifto, Circlys and SunBox advertise guaranteed payouts. That needs capital and probably a licence. Ajo doesn't promise it, and the screens must never imply it.
- **No credit scoring.** Order by record only uses people who agreed, and only the resulting order shows.

## Limits to review before real money

| Question | Who |
|---|---|
| Is holding part of a member's pot deposit-taking? | Lawyer and licensed partner |
| Is "held back" money safe if the partner fails? | Licensed partner |
| Can a debtor be locked out across circles under NDPA? Is it automated decision-making? | Lawyer |

## How it's proven

`apps/api/test/api/protection.test.ts`, `apps/api/test/unit/money-rules.test.ts` (rules checked across thousands of generated amounts) and `apps/api/scripts/prove-tests-bite.mjs`.
