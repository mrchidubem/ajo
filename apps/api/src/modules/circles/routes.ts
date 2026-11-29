import {
  AcceptInvite,
  CreateCircle,
  PayoutOrder,
  PickTurn,
  RunAgain,
  Toggle,
  TurnMode,
  RenameCircle,
} from "@ajo/shared";
import { getCookie } from "hono/cookie";
import type { Config } from "../../config.js";
import { RouteTable, uuidParam } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import { perIpLimit } from "../auth/guards.js";
import type { AuthService } from "../auth/service.js";
import type { CircleService } from "./service.js";

export function circleRoutes(circles: CircleService, auth: AuthService, rate: RateLimiter, cfg: Config) {
  const ok = { ok: true };
  return new RouteTable()
    .add({
      method: "post",
      path: "/api/v1/circles",
      summary: "Create a circle. You are its owner and first member",
      guard: "session",
      body: CreateCircle,
      errors: ["START_DATE_PAST", "OPEN_DEBT"],
      handle: async (c, b) => c.json({ id: await circles.create(c.get("user"), b) }, 201),
    })
    .add({
      method: "get",
      path: "/api/v1/circles",
      summary: "The circles you are in",
      guard: "session",
      handle: async (c) => c.json({ circles: await circles.list(c.get("user").id) }),
    })
    .add({
      method: "get",
      path: "/api/v1/circles/:id",
      summary: "One circle: members, schedule and the current cycle",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json(await circles.detail(uuidParam(c, "id"), c.get("user").id)),
    })
    .add({
      method: "put",
      path: "/api/v1/circles/:id/order",
      summary: "Set who receives the pot in which cycle, before the start",
      guard: "session",
      body: PayoutOrder,
      errors: ["NOT_FOUND", "NOT_OWNER", "ALREADY_STARTED", "BAD_ORDER", "MEMBERS_CHOOSE"],
      handle: async (c, b) => {
        await circles.setOrder(uuidParam(c, "id"), c.get("user").id, b.userIds);
        return c.json(ok);
      },
    })
    .add({
      method: "put",
      path: "/api/v1/circles/:id/turn-mode",
      summary: "Who decides the order: the owner, or each member picking an open turn",
      guard: "session",
      body: TurnMode,
      errors: ["NOT_FOUND", "NOT_OWNER", "ALREADY_STARTED"],
      handle: async (c, b) => {
        await circles.setTurnMode(uuidParam(c, "id"), c.get("user").id, b.mode);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/turn",
      summary: "Take an open turn, where members choose their own",
      guard: "session",
      body: PickTurn,
      errors: ["NOT_FOUND", "ALREADY_STARTED", "OWNER_SETS_ORDER", "TURN_TAKEN", "BAD_ORDER", "EARLY_TURN_TRUST"],
      handle: async (c, b) => {
        await circles.pickTurn(uuidParam(c, "id"), c.get("user").id, b.position);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/again",
      summary: "Run a finished circle again. Everyone from last time is told, and joins if they want to",
      guard: "session",
      body: RunAgain,
      errors: ["NOT_FOUND", "NOT_OWNER", "NOT_FINISHED", "START_DATE_PAST", "OPEN_DEBT"],
      handle: async (c, b) =>
        c.json({ id: await circles.runAgain(uuidParam(c, "id"), c.get("user"), b.startsOn) }, 201),
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/start",
      summary: "Start the circle: fixes the order and creates the cycles",
      guard: "session",
      errors: ["NOT_FOUND", "NOT_OWNER", "ALREADY_STARTED", "TOO_FEW_MEMBERS", "EARLY_TURN_TRUST"],
      handle: async (c) => {
        await circles.start(uuidParam(c, "id"), c.get("user").id);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/invites",
      summary: "A signed invite link, valid for 7 days",
      guard: "session",
      errors: ["NOT_FOUND", "NOT_OWNER", "ALREADY_STARTED"],
      handle: async (c) => c.json(await circles.createInvite(uuidParam(c, "id"), c.get("user").id), 201),
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/leave",
      summary: "Leave a circle that hasn't started",
      guard: "session",
      errors: ["NOT_FOUND", "OWNER_CANNOT_LEAVE", "ALREADY_STARTED"],
      handle: async (c) => {
        await circles.leave(uuidParam(c, "id"), c.get("user"));
        return c.json(ok);
      },
    })
    .add({
      method: "put",
      path: "/api/v1/circles/:id/name",
      summary: "Owner or co-owner: rename the circle. Only the name changes",
      guard: "session",
      body: RenameCircle,
      errors: ["NOT_FOUND", "NOT_OWNER"],
      handle: async (c, b) => {
        await circles.rename(uuidParam(c, "id"), c.get("user").id, b.name);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/cancel",
      summary: "Owner: cancel a circle that hasn't started. Nothing has been paid; everyone who joined is told",
      guard: "session",
      errors: ["NOT_FOUND", "NOT_OWNER", "ALREADY_STARTED"],
      handle: async (c) => {
        await circles.cancel(uuidParam(c, "id"), c.get("user").id);
        return c.json(ok);
      },
    })
    .add({
      method: "put",
      path: "/api/v1/circles/:id/show-record",
      summary: "Let this circle's members see your payment record. Off unless you say so",
      guard: "session",
      body: Toggle,
      errors: ["NOT_FOUND"],
      handle: async (c, b) => {
        await circles.setShowRecord(uuidParam(c, "id"), c.get("user").id, b.on);
        return c.json(ok);
      },
    })
    .add({
      method: "put",
      path: "/api/v1/circles/:id/early-turns",
      summary: "Owner, before the start: early turns only for members with a checked identity and autopay",
      guard: "session",
      body: Toggle,
      errors: ["NOT_FOUND", "NOT_OWNER", "ALREADY_STARTED"],
      handle: async (c, b) => {
        await circles.setEarlyTurnCheck(uuidParam(c, "id"), c.get("user").id, b.on);
        return c.json(ok);
      },
    })
    .add({
      method: "put",
      path: "/api/v1/circles/:id/autopay",
      summary: "Turn autopay on or off for this circle",
      guard: "session",
      body: Toggle,
      errors: ["NOT_FOUND", "NO_CARD"],
      handle: async (c, b) => {
        await circles.setAutopay(uuidParam(c, "id"), c.get("user").id, b.on);
        return c.json(ok);
      },
    })
    .add({
      method: "get",
      path: "/api/v1/circles/:id/members/:userId",
      summary: "A member's payment record, for people in the same circle",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) =>
        c.json(await circles.memberRecord(uuidParam(c, "id"), c.get("user").id, uuidParam(c, "userId"))),
    })
    .add({
      method: "get",
      path: "/api/v1/circles/:id/statement",
      summary: "Every line in the pool, with a running balance",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json(await circles.statement(uuidParam(c, "id"), c.get("user").id)),
    })
    .add({
      method: "get",
      path: "/api/v1/circles/:id/statement.csv",
      summary: "The same statement, as a spreadsheet",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => {
        const csv = await circles.statementCsv(uuidParam(c, "id"), c.get("user").id);
        return c.body(csv, 200, {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="ajo-statement.csv"',
        });
      },
    })
    .add({
      method: "get",
      path: "/api/v1/invites/:token",
      summary: "What an invite is for, so you can decide before signing in",
      guard: "public",
      before: [perIpLimit(rate, cfg, "invite", 120, 3600)],
      errors: ["BAD_INVITE", "RATE_LIMITED"],
      handle: async (c) => {
        const cookie = getCookie(c, "session", "host");
        const found = cookie ? await auth.userForToken(cookie) : null;
        return c.json(await circles.readInvite(c.req.param("token") ?? "", found?.user.id ?? null));
      },
    })
    .add({
      method: "post",
      path: "/api/v1/invites/:token/accept",
      summary: "Join the circle, having agreed to what you're promising",
      guard: "session",
      body: AcceptInvite,
      errors: ["BAD_INVITE", "ALREADY_MEMBER", "CIRCLE_FULL", "ALREADY_STARTED", "OPEN_DEBT", "VALIDATION"],
      handle: async (c, b) =>
        c.json({ circleId: await circles.acceptInvite(c.req.param("token") ?? "", c.get("user"), b.version) }),
    });
}
