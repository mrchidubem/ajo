import { TrustDevice, UnlockWithPin } from "@ajo/shared";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Config } from "../../config.js";
import { type Ctx, RouteTable } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import { perIpLimit, setSessionCookie } from "./guards.js";
import { DEVICE_DAYS, type QuickUnlockService } from "./quick-unlock.js";

// The device's key: HttpOnly so page code can never read it, Strict so no other site can send it.
const deviceCookie = (c: Ctx) => getCookie(c, "device", "host");
const setDeviceCookie = (c: Ctx, token: string) =>
  setCookie(c, "device", token, {
    prefix: "host",
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: "/",
    maxAge: DEVICE_DAYS * 86400,
  });
const clearDeviceCookie = (c: Ctx) => deleteCookie(c, "device", { prefix: "host", secure: true, path: "/" });

export function quickUnlockRoutes(qu: QuickUnlockService, rate: RateLimiter, cfg: Config) {
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/auth/device",
      summary: "Is this device trusted for quick unlock, and whose is it",
      guard: "public",
      handle: async (c) => c.json(await qu.status(deviceCookie(c))),
    })
    .add({
      method: "get",
      path: "/api/v1/auth/device/mine",
      summary: "Is quick unlock on for the device behind this session",
      guard: "session",
      handle: async (c) => c.json({ on: await qu.isOn(c.get("sessionHash")) }),
    })
    .add({
      method: "post",
      path: "/api/v1/auth/device",
      summary: "Trust this device: set a 6-digit PIN, confirmed with your password or an emailed code",
      guard: "session",
      body: TrustDevice,
      errors: ["WEAK_PIN", "WRONG_PASSWORD", "BAD_CODE"],
      handle: async (c, b) => {
        const token = await qu.trust(
          c.get("user"),
          c.get("sessionHash"),
          b.pin,
          b.password,
          c.req.header("user-agent") ?? null,
        );
        setDeviceCookie(c, token);
        return c.json({ ok: true }, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/auth/device/forget",
      summary: "Stop trusting this device",
      guard: "public",
      handle: async (c) => {
        await qu.forget(deviceCookie(c), null);
        clearDeviceCookie(c);
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/auth/unlock",
      summary: "Open a new session on a trusted device with its PIN",
      guard: "public",
      body: UnlockWithPin,
      before: [perIpLimit(rate, cfg, "unlock", 30, 900)],
      errors: ["WRONG_PIN", "DEVICE_LOCKED", "NOT_TRUSTED", "RATE_LIMITED"],
      handle: async (c, b) => {
        try {
          setSessionCookie(c, await qu.unlock(deviceCookie(c), b.pin, c.req.header("user-agent") ?? null));
          return c.json({ ok: true });
        } catch (e) {
          // a device that is no longer trusted forgets its key
          if (e instanceof Error && "code" in e && (e.code === "DEVICE_LOCKED" || e.code === "NOT_TRUSTED"))
            clearDeviceCookie(c);
          throw e;
        }
      },
    });
}
