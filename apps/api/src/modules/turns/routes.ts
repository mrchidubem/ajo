import { AskEmergency, AskReplaceOwner, AskSwap, CoOwner, Decide, Handover, Toggle } from "@ajo/shared";
import { RouteTable, uuidParam } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import type { TurnService } from "./service.js";

const ok = { ok: true };

export function turnRoutes(turns: TurnService, rate: RateLimiter) {
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/circles/:id/turns",
      summary: "Swaps, votes and who runs the circle",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json(await turns.view(uuidParam(c, "id"), c.get("user").id)),
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/swaps",
      summary: "Ask another member to swap turns. Nothing changes unless they agree",
      guard: "session",
      body: AskSwap,
      errors: [
        "NOT_FOUND",
        "NOT_A_MEMBER",
        "ALREADY_RECEIVED",
        "TURN_LOCKED",
        "ALREADY_DONE",
        "CYCLE_CLOSED",
        "RATE_LIMITED",
      ],
      handle: async (c, b) => {
        await rate.check(`swap:${c.get("user").id}`, 10, 3600);
        await turns.askSwap(uuidParam(c, "id"), c.get("user").id, b.toUserId, b.reason);
        return c.json(ok, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/swaps/:id/decide",
      summary: "Agree to or decline a swap. The person asking can only take it back",
      guard: "session",
      body: Decide,
      errors: [
        "NOT_FOUND",
        "ALREADY_DONE",
        "ALREADY_RECEIVED",
        "TURN_LOCKED",
        "NOT_YOUR_TURN_TO_CONFIRM",
        "EARLY_TURN_TRUST",
      ],
      handle: async (c, b) => {
        await turns.decideSwap(uuidParam(c, "id"), c.get("user").id, b.yes);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/votes/emergency",
      summary: "Ask the circle to let you collect next. Over half must agree within 3 days",
      guard: "session",
      body: AskEmergency,
      errors: ["NOT_FOUND", "VOTE_OPEN", "ALREADY_RECEIVED", "ALREADY_DONE", "CYCLE_CLOSED"],
      handle: async (c, b) => {
        await turns.askEmergency(uuidParam(c, "id"), c.get("user").id, b.reason);
        return c.json(ok, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/votes/replace-owner",
      summary: "Ask the circle to replace its owner. Two thirds must agree within 3 days",
      guard: "session",
      body: AskReplaceOwner,
      errors: ["NOT_FOUND", "VOTE_OPEN", "NOT_A_MEMBER", "NOT_OWNER"],
      handle: async (c, b) => {
        await turns.askReplaceOwner(uuidParam(c, "id"), c.get("user").id, b.newOwnerId, b.reason);
        return c.json(ok, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/votes/:id/ballot",
      summary: "Cast your vote, once",
      guard: "session",
      body: Decide,
      errors: ["NOT_FOUND", "ALREADY_DONE", "NOT_YOUR_TURN_TO_CONFIRM"],
      handle: async (c, b) => {
        await turns.cast(uuidParam(c, "id"), c.get("user").id, b.yes);
        return c.json(ok);
      },
    })
    .add({
      method: "put",
      path: "/api/v1/circles/:id/co-owner",
      summary: "Make a member a co-owner, or stop. Owner only",
      guard: "session",
      body: CoOwner,
      errors: ["NOT_FOUND", "NOT_OWNER", "NOT_A_MEMBER"],
      handle: async (c, b) => {
        await turns.setCoOwner(uuidParam(c, "id"), c.get("user").id, b.userId, b.on);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/handover",
      summary: "Offer your circle to another member. They must accept",
      guard: "session",
      body: Handover,
      errors: ["NOT_FOUND", "NOT_OWNER", "NOT_A_MEMBER", "ALREADY_DONE"],
      handle: async (c, b) => {
        await turns.offerHandover(uuidParam(c, "id"), c.get("user").id, b.userId);
        return c.json(ok, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/handover/decide",
      summary: "Accept or decline ownership. The owner can take the offer back",
      guard: "session",
      body: Decide,
      errors: ["NOT_FOUND", "NOT_YOUR_TURN_TO_CONFIRM"],
      handle: async (c, b) => {
        await turns.decideHandover(uuidParam(c, "id"), c.get("user").id, b.yes);
        return c.json(ok);
      },
    })
    .add({
      method: "put",
      path: "/api/v1/circles/:id/share-record",
      summary: "Let this circle's order use your payment record. Off unless you say so",
      guard: "session",
      body: Toggle,
      errors: ["NOT_FOUND"],
      handle: async (c, b) => {
        await turns.setShareRecord(uuidParam(c, "id"), c.get("user").id, b.on);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/order/by-record",
      summary: "Order the circle by payment record, before the start",
      guard: "session",
      errors: ["NOT_FOUND", "NOT_OWNER", "ALREADY_STARTED"],
      handle: async (c) => {
        await turns.orderByRecord(uuidParam(c, "id"), c.get("user").id);
        return c.json(ok);
      },
    });
}
