import { PushForget, PushSubscribe } from "@ajo/shared";
import { RouteTable } from "../../kernel/http.js";
import type { NotificationService } from "./service.js";

export function pushRoutes(notifications: NotificationService) {
  const ok = { ok: true };
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/me/push",
      summary: "Whether phone notifications are switched on here, and the key a phone needs to ask for them",
      guard: "session",
      handle: (c) => c.json({ publicKey: notifications.pushKey() }),
    })
    .add({
      method: "post",
      path: "/api/v1/me/push",
      summary: "Tell this phone when something happens",
      guard: "session",
      body: PushSubscribe,
      errors: ["NOT_AVAILABLE"],
      handle: async (c, b) => {
        await notifications.subscribePush(c.get("user").id, b);
        return c.json(ok, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/me/push/off",
      summary: "Stop telling this phone",
      guard: "session",
      body: PushForget,
      handle: async (c, b) => {
        await notifications.unsubscribePush(c.get("user").id, b.endpoint);
        return c.json(ok);
      },
    });
}
