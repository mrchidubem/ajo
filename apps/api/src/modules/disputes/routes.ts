import { FileDispute, ResolveDispute } from "@ajo/shared";
import { RouteTable, uuidParam } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import type { DisputeService } from "./service.js";

export function disputeRoutes(disputes: DisputeService, rate: RateLimiter) {
  return new RouteTable()
    .add({
      method: "post",
      path: "/api/v1/cycles/:id/disputes",
      summary: "I paid but it doesn't show. Stops the payment being marked missed while it is checked",
      guard: "session",
      body: FileDispute,
      errors: ["NOT_FOUND", "ALREADY_PAID", "ALREADY_DONE", "BAD_IMAGE", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`dispute:${c.get("user").id}`, 5, 3600);
        return c.json({ id: await disputes.file(uuidParam(c, "id"), c.get("user").id, b) }, 201);
      },
    })
    .add({
      method: "get",
      path: "/api/v1/circles/:id/disputes",
      summary: "Your disputes in this circle, with every step. The owner sees that one is open, not its detail",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json({ disputes: await disputes.forCircle(uuidParam(c, "id"), c.get("user").id) }),
    })
    .add({
      method: "get",
      path: "/api/v1/admin/disputes",
      summary: "Open disputes, oldest deadline first",
      guard: "admin",
      handle: async (c) => c.json({ disputes: await disputes.openForAdmin() }),
    })
    .add({
      method: "get",
      path: "/api/v1/admin/disputes/:id/proof",
      summary: "The member's picture",
      guard: "admin",
      errors: ["NOT_FOUND"],
      handle: async (c) => {
        const p = await disputes.proof(uuidParam(c, "id"));
        return c.body(new Uint8Array(p.bytes), 200, { "content-type": p.type, "cache-control": "no-store" });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/admin/disputes/:id/resolve",
      summary: "Answer a dispute. Found still has to be confirmed by Paystack",
      guard: "admin",
      body: ResolveDispute,
      errors: ["NOT_FOUND", "ALREADY_DONE", "NOT_REFUNDABLE"],
      handle: async (c, b) => {
        await disputes.resolve(uuidParam(c, "id"), c.get("user").id, b.found, b.note);
        return c.json({ ok: true });
      },
    });
}
