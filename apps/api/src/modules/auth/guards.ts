import { getConnInfo } from "@hono/node-server/conninfo";
import type { MiddlewareHandler } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Config } from "../../config.js";
import { sameText } from "../../kernel/crypto.js";
import { AppError } from "../../kernel/errors.js";
import type { AppEnv, Ctx, Guards } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import { SESSION_ABSOLUTE_HOURS } from "./repository.js";
import type { AuthService } from "./service.js";

export const setSessionCookie = (c: Ctx, token: string) =>
  setCookie(c, "session", token, {
    prefix: "host",
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_ABSOLUTE_HOURS * 3600,
  });
export const clearSessionCookie = (c: Ctx) => deleteCookie(c, "session", { prefix: "host", secure: true, path: "/" });

/** The socket's address, or the one header the platform's proxy sets: trust exactly the hops we have. */
export function clientIp(c: Ctx, cfg: Config) {
  if (cfg.CLIENT_IP_HEADER) {
    const value = c.req.header(cfg.CLIENT_IP_HEADER);
    if (value) return value.split(",").at(-1)!.trim();
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "local"; // in-process test requests have no socket
  }
}

/** Per-IP limit, for routes that have no session to count against. */
export const perIpLimit = (
  rate: RateLimiter,
  cfg: Config,
  name: string,
  max: number,
  seconds: number,
): MiddlewareHandler<AppEnv> => {
  return async (c, next) => {
    await rate.check(`${name}:ip:${clientIp(c, cfg)}`, max, seconds);
    await next();
  };
};

export function buildGuards(auth: AuthService, cfg: Config): Guards {
  const origin: MiddlewareHandler<AppEnv> = async (c, next) => {
    const sent = c.req.header("origin");
    if (c.req.method !== "GET" && sent && sent !== cfg.APP_URL) throw new AppError("BAD_ORIGIN");
    await next();
  };
  const session: MiddlewareHandler<AppEnv> = async (c, next) => {
    const token = getCookie(c, "session", "host");
    if (!token) throw new AppError("UNAUTHENTICATED");
    const found = await auth.userForToken(token);
    if (!found) throw new AppError("UNAUTHENTICATED");
    c.set("user", found.user);
    c.set("sessionToken", token);
    c.set("sessionHash", found.tokenHash);
    if (c.req.method !== "GET" && !sameText(c.req.header("x-csrf-token") ?? "", auth.csrfFor(token))) {
      throw new AppError("CSRF");
    }
    await next();
  };
  // 404, not 403: nobody else should learn the console exists
  const admin: MiddlewareHandler<AppEnv> = async (c, next) => {
    if (!auth.isAdmin(c.get("user").email)) throw new AppError("NOT_FOUND");
    await next();
  };
  return {
    public: [origin],
    session: [origin, session],
    admin: [origin, session, admin],
    signature: [],
  };
}
