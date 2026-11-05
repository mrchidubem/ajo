# Security pass

Each line is checked in the code or by a test. "Bite" means `scripts/prove-tests-bite.mjs` breaks that control on purpose and the tests must fail. "Not verified" means it can only be confirmed once deployed or with a real account.

| Area | Control | Proof |
|---|---|---|
| Passwords | Argon2id; at least 15 characters; breached ones refused; unknown emails take the same time | test |
| Sign-up and email change | Codes hashed, 10 minutes, 5 tries. Changing email needs the password and a code from both addresses | test, bite |
| Enumeration | Sign-up, reset and email change answer the same for a taken address | test |
| Two-step | TOTP, encrypted at rest, a code works once, recovery codes hashed | test |
| Sessions | `__Host-session`, only the hash stored, 12 hours absolute, 15 minutes idle | test, bite |
| CSRF | Header bound to the session on every write, plus an Origin check | test, bite |
| Authorisation | Membership inside each query, so no row means 404. Photos, messages, the book, receipts and disputes each have a stranger test | test, bite |
| Money input | The amount comes from the circle or the debt, never the client | test |
| Webhooks | HMAC-SHA512 of the raw body in constant time. A webhook only triggers a check with Paystack | test, bite |
| Double spending | Conditional claim, row locks, unique references, a frozen net amount on retries | test, bite, load |
| Ledger | Balanced at commit by the database; append-only by trigger; holdback table reconciled against it | test |
| Sealed book | Hash chain, append-only, walked nightly, and checked in the member's browser | test, bite, browser |
| Receipts | Signed tokens. A forged one looks like one that never existed. Strangers see initials only | test, bite |
| Record links | Made only by the member, 30 days, revocable, token stored hashed | test, bite |
| Pictures | Type read from the bytes, never the browser's word. SVG and HTML refused. Size capped. `nosniff` | test, bite |
| BVN | Sent to the provider and nowhere else. A test searches users and the audit log for it | test |
| Bank numbers and card tokens | Encrypted at rest. Only the last four are readable | test |
| Cash | Nothing counts until someone other than the recorder confirms | test, bite |
| Disputes | A screenshot never makes a payment count, and neither does an admin: only Paystack | test, bite |
| Offline copy | Reads only. Cleared on sign-out and on a 401. Photos and pictures are never saved | code; the offline open is browser-tested, the wipe isn't |
| CSV and PDF | Formula cells neutralised. Names can't break out of the PDF | test |
| Live keys | The boot refuses anything but `sk_test_` | code |
| Logs | Request id and path only. No bodies, query strings, tokens or BVN | code |
| Dependencies | `npm audit --omit=dev` in CI, failing on high. Moderate findings remain as of 5 November 2026 | run |
| Secrets in git | gitleaks in CI | Not verified: CI hasn't run |
| Headers (web) | CSP, frame rules, nosniff in `apps/web/public/_headers` | Not verified until deployed |
| Independent test | A penetration test by an outside company | **Not done** |
