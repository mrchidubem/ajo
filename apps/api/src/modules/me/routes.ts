import { RouteTable } from "../../kernel/http.js";
import type { MeService } from "./service.js";

export function meRoutes(me: MeService) {
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/me/home",
      summary: "What you owe now, what you've saved, your next pot and your circles",
      guard: "session",
      handle: async (c) => c.json(await me.home(c.get("user").id)),
    })
    .add({
      method: "get",
      path: "/api/v1/me/upcoming",
      summary: "Every date still to come across your circles",
      guard: "session",
      handle: async (c) => c.json({ rows: await me.upcoming(c.get("user").id) }),
    })
    .add({
      method: "get",
      path: "/api/v1/me/payments",
      summary: "Everything you've paid and received",
      guard: "session",
      handle: async (c) => c.json(await me.payments(c.get("user").id)),
    })
    .add({
      method: "get",
      path: "/api/v1/me/activity",
      summary: "What needs you, and what has happened in your circles",
      guard: "session",
      handle: async (c) => c.json(await me.activity(c.get("user").id)),
    })
    .add({
      method: "post",
      path: "/api/v1/me/activity/seen",
      summary: "Mark your activity as read",
      guard: "session",
      handle: async (c) => {
        await me.markActivitySeen(c.get("user").id);
        return c.json({ ok: true });
      },
    });
}
