import { SupportReport } from "@ajo/shared";
import { RouteTable } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import type { SupportService } from "./service.js";

export function supportRoutes(support: SupportService, rate: RateLimiter) {
  return new RouteTable().add({
    method: "post",
    path: "/api/v1/support/reports",
    summary: "Report a problem with a payment",
    guard: "session",
    body: SupportReport,
    errors: ["RATE_LIMITED"],
    handle: async (c, b) => {
      await rate.check(`support:${c.get("user").id}`, 5, 3600);
      return c.json({ id: await support.report(c.get("user").id, b.reference, b.message) }, 201);
    },
  });
}
