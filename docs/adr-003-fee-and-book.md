# ADR-003: the fee, the sealed book, and one deviation

## The fee

**Decision.** A member pays their contribution plus a fee, shown to the kobo before they pay. The whole contribution reaches the circle.

| Part | Rule |
|---|---|
| Paystack | 1.5% + ₦100, with the ₦100 waived under ₦2,500 and a ₦2,000 cap. Checked November 2026 from Paystack's support pages, because its pricing page blocks automated reading. **Confirm before launch** |
| Ajo | 0.5%, never more than ₦500 |
| Example | ₦10,000 contribution: fee ₦304.57, the member pays ₦10,304.57 |

Both are in `packages/shared/src/rules.ts`, so the screen and the charge can't disagree. In test mode Ajo earns nothing.

**Worth reviewing.** About 3% on a ₦10,000 contribution is mostly Paystack, and it adds up over a year. Direct debit or bank transfer may cost less: if the partner's rates allow, the fee should differ by method.

## The sealed book

**Decision.** Each line of a circle's book is hashed together with the hash before it (SHA-256), and the member's browser redoes the sums itself. No blockchain.

| Attack | What catches it |
|---|---|
| A line is edited in the database | A trigger refuses it. Past that, the nightly check and every member's browser see the chain break |
| Someone rebuilds the whole chain after editing | Every member is emailed the seal when a cycle closes, and that copy is out of Ajo's reach. A phone also remembers the last seal it saw, and receipts carry their line and hash |
| The server lies about the check | The check runs in the browser, from the raw lines |

**What it doesn't prove.** It proves the book wasn't changed after writing. It can't prove a line was true when written. And the emailed seal only helps if a member compares it: Ajo doesn't yet compare it for them.

## Deviation from the standard

`docs/standard.md` allows a controller layer. Here the route table holds the HTTP work directly, because a separate controller would only pass arguments along. The boundary audit still forbids SQL in routes and HTTP in services.
