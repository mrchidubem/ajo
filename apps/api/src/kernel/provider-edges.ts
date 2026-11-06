import type { Config } from "../config.js";
import {
  GoogleOAuth,
  LogEmail,
  NoBreachCheck,
  NoGoogle,
  NoPush,
  NoTexts,
  Paystack,
  PaystackIdentity,
  PwnedPasswords,
  ResendEmail,
  SimulatedIdentity,
  SimulatedPayouts,
  TermiiTexts,
  WebPushSender,
} from "./adapters.js";
import type { EmailMessage } from "./ports.js";

/** The outside services both doors share: Node (edges.ts) and Workers (worker.ts). */
export function providerEdges(cfg: Config, logEmail: (m: EmailMessage) => void) {
  const paystack = new Paystack(cfg.PAYSTACK_SECRET_KEY, cfg.PAYSTACK_BASE_URL);
  return {
    email:
      cfg.EMAIL_PROVIDER === "resend"
        ? new ResendEmail(cfg.RESEND_API_KEY!, cfg.EMAIL_FROM, cfg.RESEND_BASE_URL)
        : new LogEmail(logEmail),
    payments: paystack,
    payouts: cfg.PAYOUT_PROVIDER === "paystack" ? paystack : new SimulatedPayouts(),
    breached: cfg.BREACH_CHECK === "on" ? new PwnedPasswords() : new NoBreachCheck(),
    texts:
      cfg.TEXT_PROVIDER === "termii" && cfg.TERMII_API_KEY
        ? new TermiiTexts(cfg.TERMII_API_KEY, cfg.TERMII_FROM)
        : new NoTexts(),
    identity: cfg.PAYOUT_PROVIDER === "paystack" ? new PaystackIdentity(paystack) : new SimulatedIdentity(),
    push:
      cfg.VAPID_PUBLIC_KEY && cfg.VAPID_PRIVATE_KEY
        ? new WebPushSender(cfg.VAPID_PUBLIC_KEY, cfg.VAPID_PRIVATE_KEY, cfg.APP_URL)
        : new NoPush(),
    google:
      cfg.GOOGLE_CLIENT_ID && cfg.GOOGLE_CLIENT_SECRET
        ? new GoogleOAuth(cfg.GOOGLE_CLIENT_ID, cfg.GOOGLE_CLIENT_SECRET, cfg.GOOGLE_AUTH_URL, cfg.GOOGLE_TOKEN_URL)
        : new NoGoogle(),
  };
}
