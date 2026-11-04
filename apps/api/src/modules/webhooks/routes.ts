import { RouteTable } from "../../kernel/http.js";
import type { WebhookService } from "./service.js";

export function webhookRoutes(webhooks: WebhookService) {
  return new RouteTable().add({
    method: "post",
    path: "/api/v1/webhooks/paystack",
    summary: "Paystack events. Proves itself with its signature, stores the event and answers at once",
    guard: "signature",
    errors: ["VALIDATION"],
    handle: async (c) => {
      // the raw text: the signature covers these exact bytes, not a re-serialised copy
      await webhooks.receive(await c.req.text(), c.req.header("x-paystack-signature"), c.get("requestId"));
      return c.json({ ok: true });
    },
  });
}
