import { Forgot, Reset, SignIn, StartCode, TwoStepChallenge, VerifyCode } from "@ajo/shared";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Config } from "../../config.js";
import { AppError, ProviderError } from "../../kernel/errors.js";
import { type Ctx, RouteTable } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import { clearSessionCookie, perIpLimit, setSessionCookie } from "./guards.js";
import type { AuthService } from "./service.js";

const param = (c: Ctx, name: string) => new URL(c.req.url).searchParams.get(name) ?? "";

export function authRoutes(auth: AuthService, rate: RateLimiter, cfg: Config) {
  const limit = (name: string, max: number, seconds: number) => [perIpLimit(rate, cfg, name, max, seconds)];
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/auth/options",
      summary: "Which ways of signing in are switched on",
      guard: "public",
      handle: (c) => c.json({ google: auth.googleAvailable }),
    })
    .add({
      method: "post",
      path: "/api/v1/auth/code",
      summary: "Email a 6-digit code. It signs you in, or starts your account",
      guard: "public",
      body: StartCode,
      before: limit("signup", 30, 3600),
      errors: ["RATE_LIMITED", "UNAVAILABLE"],
      handle: async (c, b) => c.json({ ticketId: await auth.startCode(b.email, b.name) }, 201),
    })
    .add({
      method: "post",
      path: "/api/v1/auth/code/verify",
      summary: "Check the code: signs you in, asks for your name, or asks for the second step",
      guard: "public",
      body: VerifyCode,
      before: limit("verify", 60, 3600),
      errors: ["BAD_CODE", "RATE_LIMITED", "UNAVAILABLE"],
      handle: async (c, b) => {
        const r = await auth.verifyCode(
          b.ticketId,
          b.code,
          { name: b.name, language: b.language },
          c.req.header("user-agent") ?? null,
        );
        if ("needName" in r) return c.json({ needName: true });
        if (r.twoStep) return c.json({ twoStep: true, ticketId: r.ticketId });
        setSessionCookie(c, r.token);
        return c.json({ twoStep: false, created: r.created });
      },
    })
    .add({
      method: "get",
      path: "/api/v1/auth/google",
      summary: "Go to Google to sign in",
      guard: "public",
      before: limit("google", 60, 3600),
      errors: ["NOT_AVAILABLE", "RATE_LIMITED"],
      handle: async (c) => {
        if (!auth.googleAvailable) throw new AppError("NOT_AVAILABLE");
        const next = param(c, "next") || "/";
        const safe = next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/";
        const { state, url } = await auth.googleStart(safe);
        setCookie(c, "google", state, {
          prefix: "host",
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
          path: "/",
          maxAge: 600,
        });
        return c.redirect(url);
      },
    })
    .add({
      method: "get",
      path: "/api/v1/auth/google/callback",
      summary: "Google sends you back here",
      guard: "public",
      before: limit("google", 60, 3600),
      errors: ["RATE_LIMITED"],
      handle: async (c) => {
        const cookieState = getCookie(c, "google", "host");
        deleteCookie(c, "google", { prefix: "host", secure: true, path: "/" });
        try {
          const r = await auth.googleFinish(
            param(c, "state"),
            cookieState,
            param(c, "code"),
            c.req.header("user-agent") ?? null,
          );
          if (r.twoStep) {
            const q = new URLSearchParams({ ticket: r.ticketId, next: r.next });
            return c.redirect(`${cfg.APP_URL}/signin?${q}`);
          }
          setSessionCookie(c, r.token);
          // the browser can't read this cookie, so "/" must be told there's someone here, or it shows the website
          return c.redirect(`${cfg.APP_URL}${r.next === "/" ? "/?signed-in=1" : r.next}`);
        } catch (e) {
          if (e instanceof AppError || e instanceof ProviderError)
            return c.redirect(`${cfg.APP_URL}/signin?failed=google`);
          throw e;
        }
      },
    })
    .add({
      method: "post",
      path: "/api/v1/auth/signin",
      summary: "Sets the session cookie, or asks for the second step",
      guard: "public",
      body: SignIn,
      before: limit("signin", 60, 900),
      errors: ["BAD_CREDENTIALS", "RATE_LIMITED", "UNAVAILABLE"],
      handle: async (c, b) => {
        const r = await auth.signIn(b.email, b.password, c.req.header("user-agent") ?? null);
        if (r.twoStep) return c.json({ twoStep: true, ticketId: r.ticketId });
        setSessionCookie(c, r.token);
        return c.json({ twoStep: false });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/auth/2fa",
      summary: "The second step of a sign-in: authenticator or recovery code",
      guard: "public",
      body: TwoStepChallenge,
      before: limit("2fa", 30, 900),
      errors: ["BAD_CODE", "RATE_LIMITED", "UNAVAILABLE"],
      handle: async (c, b) => {
        setSessionCookie(c, await auth.completeTwoStep(b.ticketId, b.code, c.req.header("user-agent") ?? null));
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/auth/signout",
      summary: "Revokes this session",
      guard: "session",
      handle: async (c) => {
        await auth.signOut(c.get("sessionHash"));
        clearSessionCookie(c);
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/auth/forgot",
      summary: "Emails a reset link. The same answer whether or not the account exists",
      guard: "public",
      body: Forgot,
      before: limit("forgot", 20, 3600),
      errors: ["RATE_LIMITED", "UNAVAILABLE"],
      handle: async (c, b) => {
        await auth.forgot(b.email);
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/auth/reset",
      summary: "Sets a new password and signs out every device",
      guard: "public",
      body: Reset,
      before: limit("reset", 20, 3600),
      errors: ["BAD_TOKEN", "BREACHED_PASSWORD", "RATE_LIMITED", "UNAVAILABLE"],
      handle: async (c, b) => {
        await auth.reset(b.token, b.password);
        return c.json({ ok: true });
      },
    });
}
