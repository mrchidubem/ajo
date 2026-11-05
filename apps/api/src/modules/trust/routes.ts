import type { Config } from "../../config.js";
import { RouteTable, uuidParam } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import { perIpLimit } from "../auth/guards.js";
import type { TrustService } from "./service.js";

export function trustRoutes(trust: TrustService, rate: RateLimiter, cfg: Config) {
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/circles/:id/book",
      summary: "The sealed book: every line and its hash, for your browser to check",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json(await trust.book(uuidParam(c, "id"), c.get("user").id)),
    })
    .add({
      method: "get",
      path: "/api/v1/payments/:reference/receipt",
      summary: "Your receipt for a payment or a pot, with the link that proves it",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json(await trust.receipt(c.req.param("reference") ?? "", c.get("user").id)),
    })
    .add({
      method: "get",
      path: "/api/v1/payments/:reference/receipt.pdf",
      summary: "The same receipt, as a PDF",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => {
        const pdf = await trust.receiptPdf(c.req.param("reference") ?? "", c.get("user").id);
        return c.body(new Uint8Array(pdf), 200, {
          "content-type": "application/pdf",
          "content-disposition": 'attachment; filename="ajo-receipt.pdf"',
        });
      },
    })
    .add({
      method: "get",
      path: "/api/v1/receipts/:token",
      summary: "Anyone with the code can check a receipt is genuine. Shows initials only",
      guard: "public",
      before: [perIpLimit(rate, cfg, "receipt", 120, 3600)],
      errors: ["NOT_FOUND", "RATE_LIMITED"],
      handle: async (c) => c.json(await trust.publicReceipt(c.req.param("token") ?? "")),
    })
    .add({
      method: "get",
      path: "/api/v1/me/record",
      summary: "Your payment record across every circle",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json(await trust.myRecord(c.get("user").id)),
    })
    .add({
      method: "get",
      path: "/api/v1/me/record/links",
      summary: "The links to your record that still work",
      guard: "session",
      handle: async (c) => c.json({ links: await trust.listShares(c.get("user").id) }),
    })
    .add({
      method: "post",
      path: "/api/v1/me/record/links",
      summary: "Make a link to your record, for 30 days. Only you can make one",
      guard: "session",
      errors: ["RATE_LIMITED"],
      handle: async (c) => {
        await rate.check(`record-link:${c.get("user").id}`, 10, 3600);
        return c.json(await trust.createShare(c.get("user").id), 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/me/record/links/:id/revoke",
      summary: "Stop a link working, now",
      guard: "session",
      handle: async (c) => {
        await trust.revokeShare(c.get("user").id, uuidParam(c, "id"));
        return c.json({ ok: true });
      },
    })
    .add({
      method: "get",
      path: "/api/v1/records/:token",
      summary: "A record someone chose to share. Their link, their choice",
      guard: "public",
      before: [perIpLimit(rate, cfg, "record", 60, 3600)],
      errors: ["NOT_FOUND", "RATE_LIMITED"],
      handle: async (c) => c.json(await trust.sharedRecord(c.req.param("token") ?? "")),
    });
}
