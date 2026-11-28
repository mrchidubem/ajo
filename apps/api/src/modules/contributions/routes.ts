import { StartPayment } from "@ajo/shared";
import { AppError } from "../../kernel/errors.js";
import { RouteTable, uuidParam } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import type { ContributionService } from "./service.js";

export function contributionRoutes(contributions: ContributionService, rate: RateLimiter) {
  return new RouteTable()
    .add({
      method: "post",
      path: "/api/v1/cycles/:id/contributions",
      summary: "Start paying this cycle. Needs an Idempotency-Key. The amount comes from the circle",
      guard: "session",
      body: StartPayment,
      errors: [
        "IDEMPOTENCY_KEY",
        "NOT_FOUND",
        "CYCLE_CLOSED",
        "ALREADY_PAID",
        "PAYMENT_IN_PROGRESS",
        "PROVIDER_UNAVAILABLE",
        "RATE_LIMITED",
        "CASH_CIRCLE",
      ],
      handle: async (c, b) => {
        const key = c.req.header("idempotency-key");
        if (!key || !/^[\w-]{8,100}$/.test(key)) throw new AppError("IDEMPOTENCY_KEY");
        await rate.check(`pay:${c.get("user").id}`, 30, 3600);
        return c.json(
          await contributions.start(c.get("user"), uuidParam(c, "id"), key, b.autopay === true, b.method),
          201,
        );
      },
    })
    .add({
      method: "get",
      path: "/api/v1/payments/:reference",
      summary: "Where a payment has got to. Read-only: a redirect back from Paystack proves nothing",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json(await contributions.status(c.req.param("reference") ?? "", c.get("user").id)),
    })
    .add({
      method: "post",
      path: "/api/v1/payments/:reference/check",
      summary: "The checkout says it went through: ask Paystack now. Only Paystack's answer marks it paid",
      guard: "session",
      errors: ["NOT_FOUND", "RATE_LIMITED"],
      handle: async (c) => {
        await rate.check(`paycheck:${c.get("user").id}`, 30, 600);
        return c.json(await contributions.check(c.req.param("reference") ?? "", c.get("user").id));
      },
    });
}
