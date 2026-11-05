import { Decide, RecordCash } from "@ajo/shared";
import { RouteTable, uuidParam } from "../../kernel/http.js";
import type { CashService } from "./service.js";

export function cashRoutes(cash: CashService) {
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/circles/:id/cash",
      summary: "The cash record, and what is waiting for your answer",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json({ records: await cash.list(uuidParam(c, "id"), c.get("user").id) }),
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/cash/contribution",
      summary: "Record cash handed over. It counts only when the other person confirms",
      guard: "session",
      body: RecordCash,
      errors: ["NOT_FOUND", "NOT_OWNER", "NOT_A_MEMBER", "ALREADY_PAID", "ALREADY_DONE", "CYCLE_CLOSED"],
      handle: async (c, b) => {
        await cash.recordContribution(uuidParam(c, "id"), c.get("user").id, b.userId);
        return c.json({ ok: true }, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/cash/pot",
      summary: "Record handing over the pot. It closes only when the receiver confirms",
      guard: "session",
      errors: ["NOT_FOUND", "NOT_OWNER", "ALREADY_DONE", "CYCLE_CLOSED"],
      handle: async (c) => {
        await cash.recordPot(uuidParam(c, "id"), c.get("user").id);
        return c.json({ ok: true }, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/cash/:id/decide",
      summary: "Say whether this cash really changed hands",
      guard: "session",
      body: Decide,
      errors: ["NOT_FOUND", "ALREADY_DONE", "NOT_YOUR_TURN_TO_CONFIRM"],
      handle: async (c, b) => {
        await cash.decide(uuidParam(c, "id"), c.get("user").id, b.yes);
        return c.json({ ok: true });
      },
    });
}
