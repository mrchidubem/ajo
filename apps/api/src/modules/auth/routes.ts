import { Forgot, Reset, SignIn, SignUp, TwoStepChallenge, Verify } from "@ajo/shared";
import type { Config } from "../../config.js";
import { RouteTable } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import { clearSessionCookie, perIpLimit, setSessionCookie } from "./guards.js";
import type { AuthService } from "./service.js";

export function authRoutes(auth: AuthService, rate: RateLimiter, cfg: Config) {
  const limit = (name: string, max: number, seconds: number) => [perIpLimit(rate, cfg, name, max, seconds)];
  return new RouteTable()
    .add({
      method: "post",
      path: "/api/v1/auth/signup",
      summary: "Send a code and open a sign-up ticket",
      guard: "public",
      body: SignUp,
      before: limit("signup", 30, 3600),
      errors: ["RATE_LIMITED", "UNAVAILABLE"],
      handle: async (c, b) => c.json({ ticketId: await auth.signUp(b.email, b.name) }, 201),
    })
    .add({
      method: "post",
      path: "/api/v1/auth/verify",
      summary: "Ticket, code and password: creates the user and a session",
      guard: "public",
      body: Verify,
      before: limit("verify", 60, 3600),
      errors: ["BAD_CODE", "BREACHED_PASSWORD", "RATE_LIMITED", "UNAVAILABLE"],
      handle: async (c, b) => {
        setSessionCookie(c, await auth.verify(b.ticketId, b.code, b.password, c.req.header("user-agent") ?? null));
        return c.json({ ok: true }, 201);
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
