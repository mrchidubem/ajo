# ADR-001: the stack

**Decision.** Node 22, TypeScript, Hono and Zod for the API; PostgreSQL for data and the ledger; Redis and BullMQ for queues, schedules and one-time codes; Paystack in test mode; React and Vite for the frontend. API and worker run on a long-lived host, the frontend on static hosting.

**Why.**
- Money needs a database that can refuse bad data itself: constraints, a deferred balance trigger and transactions.
- Payouts need one scheduled job, not one per server. BullMQ job schedulers live in Redis, so several workers still fire each schedule once.
- Outbox rows are written in the same transaction as the money, so an email can never be lost or sent for a payment that rolled back.

**Consequences.** Three things to run (API, worker, Redis) instead of one. The Redis must be one BullMQ supports. Because the API and worker hold connections open, they run on servers, not Workers.

**Provider boundary.** Payments, payouts, email, the queue and the store are ports (`server/src/ports.ts`). Tests replace only those edges; the database in tests is a real PostgreSQL.
