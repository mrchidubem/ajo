import { ResolveReview } from "@ajo/shared";
import { AppError } from "../../kernel/errors.js";
import { type Ctx, RouteTable } from "../../kernel/http.js";
import type { AdminService } from "./service.js";

const reviewId = (c: Ctx) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) throw new AppError("NOT_FOUND");
  return id;
};

export function adminRoutes(admin: AdminService) {
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/admin/overview",
      summary: "The console: totals, overdue circles, the review list and the audit log",
      guard: "admin",
      handle: async (c) => c.json(await admin.overview()),
    })
    .add({
      method: "post",
      path: "/api/v1/admin/review/:id/resolve",
      summary: "Mark a review item as dealt with",
      guard: "admin",
      body: ResolveReview,
      errors: ["ALREADY_DONE"],
      handle: async (c, b) => {
        await admin.resolve(reviewId(c), c.get("user").id, b.note);
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/admin/review/:id/refund",
      summary: "Refund a payment the ledger never counted",
      guard: "admin",
      errors: ["NOT_REFUNDABLE", "ALREADY_DONE", "PROVIDER_UNAVAILABLE"],
      handle: async (c) => {
        await admin.refund(reviewId(c), c.get("user").id);
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/admin/reconcile",
      summary: "Check the books now",
      guard: "admin",
      handle: async (c) => c.json({ problems: await admin.reconcile() }),
    });
}
