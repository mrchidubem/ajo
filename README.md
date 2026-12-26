# Ajo

**Group savings people can trust.** Every member pays the same amount each cycle and one member receives the pot. Ajo adds what a notebook can't: payments checked with Paystack before they count, a ledger every member can verify, live chat for the circle, and rules that stop anyone collecting early and running.

**[Open Ajo](https://ajo.josephokafor.workers.dev)** · **[Try the demo, no account](https://ajo.josephokafor.workers.dev/demo)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screens/ajo-home-dark.webp">
  <img alt="Ajo's home screen: what you owe next, and every payment and pot on one timeline" src="docs/screens/ajo-home-light.webp" width="100%">
</picture>

## What it does

- **Pay without leaving the app.** Paystack's checkout opens over Ajo; when it says done, the server asks Paystack directly, so only Paystack's answer counts.
- **Pay the way you can.** Saved card, new card, bank transfer, USSD or cash, in every circle. Cash counts only when the person collecting says yes, and nobody can pay twice for the same turn.
- **A record every member can check.** A double-entry ledger: every movement is two entries that must balance, to the kobo.
- **Chat that feels like WhatsApp.** The whole circle or one person, with photos, PDFs, voice notes, replies, reactions, delete for me or for everyone, typing and read receipts, all instant.
- **Turns are earned by trust.** Someone new starts at the back, and an owner can require a verified identity and autopay before anyone takes an early turn.
- **Notifications you control.** In-app, email and phone, switched per topic; security and money problems always get through.
- **Five languages:** English, Nigerian Pidgin, Yorùbá, Igbo and Hausa. Every build checks that no phrase is missing; native speakers still have to read the four translations.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screens/ajo-pay-dark.webp">
    <img alt="Paying in Ajo" src="docs/screens/ajo-pay-light.webp" width="66%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screens/ajo-chat-dark-phone.webp">
    <img alt="The circle's chat on a phone" src="docs/screens/ajo-chat-light-phone.webp" width="22%">
  </picture>
</p>

## Engineering

| Promise | How it is kept |
|:--|:--|
| **The amount is never trusted** | The server decides what each member owes; the browser only says who is paying. |
| **Webhooks are idempotent** | Each Paystack event is stored by its id before it is applied, so a second delivery does nothing. |
| **The payout runs exactly once** | A queued job claims the cycle under a lock, so a retry or a second copy of the job can never pay twice. The idea as a small library you can read: [pay-once](https://github.com/mrchidubem/pay-once). |
| **Real-time without leaks** | Each circle and each person has a live room (a Durable Object). A room only says that something changed; the phone fetches what it is allowed to see. A message arrives in about 0.15 s. |
| **One codebase, two runtimes** | The same app runs on Cloudflare Workers (Hyperdrive, Queues, Durable Objects) and on Node (Redis, BullMQ, WebSockets). |
| **Tests that bite** | 448 server tests on a real PostgreSQL. A script breaks each of 41 protections on purpose and expects a test to fail for every one. A 1,000-payment load test ends with the books balanced. |

```mermaid
flowchart LR
  P[Phone] -->|HTTPS| W[Ajo Worker: Hono API + web app]
  P <-->|WebSocket| R[Live rooms: Durable Objects]
  W --> H[(PostgreSQL via Hyperdrive)]
  W --> Q[[Queue: payouts, reminders]]
  Q --> W
  W -->|verify payment| S[Paystack]
  S -->|signed webhook| W
```

**Stack:** React, TypeScript, Vite, Tailwind CSS, Hono, Zod, PostgreSQL, Cloudflare Workers, Durable Objects, Hyperdrive, Queues, Node.js, Redis, BullMQ, Paystack, Vitest, Playwright.

Ajo runs in Paystack test mode and never holds anyone's money. A real-money launch needs a licensed payments partner.

## Source code

The code lives in a private repository. I'm glad to walk an engineering team through it, live and in detail.

**[mrchidubem8@gmail.com](mailto:mrchidubem8@gmail.com)** · [Portfolio](https://portfolio.josephokafor.workers.dev) · [LinkedIn](https://www.linkedin.com/in/dubicventures)
