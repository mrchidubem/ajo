# Security pass

Each line was checked in the code or by a test. "Test" names where it is proven. "Deploy" means it can only be confirmed on the live site.

| Area | Control | Proof |
|---|---|---|
| Passwords | Argon2id; unknown emails compared against a dummy hash, so timing does not reveal accounts | code, `auth-circles.test.ts` |
| Sign-up | Code stored hashed, 10-minute TTL, 5 tries, account created only after verifying; same answer for an existing email | test |
| Rate limits | Sign-up and sign-in, by email and by IP; the 6th wrong password is refused | test |
| Sessions | `__Host-session`: HttpOnly, Secure, SameSite=Lax. Only the token's hash is stored. Sign-out revokes; expiry enforced | test |
| CSRF | Every session write needs `x-csrf-token`, bound to the session; pre-session writes check Origin | test |
| CORS | One allowed origin, with credentials | code |
| Authorisation | Non-members get 404 on circles, statements and cycles; owner-only actions answer 403 | test |
| Invites | HMAC-signed, expiring; a tampered token is refused; the last place cannot be taken twice | test |
| Money input | The amount comes from the circle; the client's number is ignored | test |
| Webhooks | HMAC-SHA512 on the raw body, compared in constant time; forged is refused; size limited | test |
| Payment truth | The webhook's word is not enough: the worker verifies with Paystack and checks amount, currency and reference | test |
| Ledger | Balanced at commit by the database; append-only; reference unique | test |
| Live keys | The app refuses to start with `sk_live_` | code |
| Secrets | Read from the environment; `.env` is git-ignored; none in the repository | `git grep` |
| Logs | Structured, with a request id; no passwords, tokens or card data. Sign-up codes appear only with `EMAIL_PROVIDER=log`, so production must use a real provider | code |
| CSV | Cells that could run as spreadsheet formulas are neutralised | code |
| Headers (API) | Hono secure headers, including HSTS | code |
| Headers (frontend) | CSP, frame denial, nosniff in `web/public/_headers` | Deploy |
| Bank details | Account numbers are stored in plain text so a recipient can be recreated; the API returns the last 4 only | known limit |
| Dependencies | `npm audit` runs in CI | Deploy |
