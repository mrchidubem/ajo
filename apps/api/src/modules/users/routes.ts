import { ChangePassword, ConfirmPassword, NotifyPrefs, PayoutAccount, SixDigits, UpdateProfile } from "@ajo/shared";
import { RouteTable } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import type { UserService } from "./service.js";

export function userRoutes(users: UserService, rate: RateLimiter) {
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/users/me",
      summary: "The current user and the CSRF token",
      guard: "session",
      handle: (c) => c.json(users.me(c.get("user"), c.get("sessionToken"))),
    })
    .add({
      method: "put",
      path: "/api/v1/users/me",
      summary: "Change your name or language",
      guard: "session",
      body: UpdateProfile,
      handle: async (c, b) => {
        await users.updateProfile(c.get("user").id, b);
        return c.json({ ok: true });
      },
    })
    .add({
      method: "put",
      path: "/api/v1/users/me/notifications",
      summary: "Choose which emails you get",
      guard: "session",
      body: NotifyPrefs,
      handle: async (c, b) => {
        await users.setNotify(c.get("user").id, b);
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/confirm-code",
      summary: "No password? Email a code that proves it's you, for the things that need one",
      guard: "session",
      errors: ["RATE_LIMITED", "UNAVAILABLE"],
      handle: async (c) => {
        await users.sendConfirmCode(c.get("user"));
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/password",
      summary: "Change or set your password and sign out your other devices",
      guard: "session",
      body: ChangePassword,
      errors: ["WRONG_PASSWORD", "BREACHED_PASSWORD", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`password:${c.get("user").id}`, 5, 900);
        await users.changePassword(c.get("user"), c.get("sessionHash"), b.current, b.next);
        return c.json({ ok: true });
      },
    })
    .add({
      method: "get",
      path: "/api/v1/users/me/sessions",
      summary: "Your signed-in devices",
      guard: "session",
      handle: async (c) => c.json({ sessions: await users.listSessions(c.get("user").id, c.get("sessionHash")) }),
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/sessions/revoke-others",
      summary: "Sign out everywhere else",
      guard: "session",
      handle: async (c) => {
        await users.revokeOtherSessions(c.get("user").id, c.get("sessionHash"));
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/sessions/:id/revoke",
      summary: "Sign out one device",
      guard: "session",
      handle: async (c) => {
        await users.revokeSession(c.get("user").id, c.req.param("id") ?? "", c.get("sessionHash"));
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/2fa/setup",
      summary: "Start two-step sign-in: returns the secret for your authenticator app",
      guard: "session",
      errors: ["ALREADY_ON"],
      handle: async (c) => c.json(await users.beginTwoStep(c.get("user"))),
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/2fa/enable",
      summary: "Turn it on with a code from the app. Returns recovery codes, once",
      guard: "session",
      body: SixDigits,
      errors: ["BAD_CODE"],
      handle: async (c, b) => c.json({ recoveryCodes: await users.enableTwoStep(c.get("user"), b.code) }),
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/2fa/disable",
      summary: "Turn it off, with your password",
      guard: "session",
      body: ConfirmPassword,
      errors: ["WRONG_PASSWORD"],
      handle: async (c, b) => {
        await users.disableTwoStep(c.get("user"), b.password);
        return c.json({ ok: true });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/payout-account/resolve",
      summary: "Look up the account name, to confirm before saving",
      guard: "session",
      body: PayoutAccount,
      errors: ["BAD_ACCOUNT", "PROVIDER_UNAVAILABLE"],
      handle: async (c, b) => c.json(await users.resolveAccount(b.bankCode, b.accountNumber)),
    })
    .add({
      method: "put",
      path: "/api/v1/users/me/payout-account",
      summary: "Save the account your pot is paid to",
      guard: "session",
      body: PayoutAccount,
      errors: ["BAD_ACCOUNT", "PROVIDER_UNAVAILABLE"],
      handle: async (c, b) => c.json(await users.savePayoutAccount(c.get("user"), b.bankCode, b.accountNumber)),
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/card/remove",
      summary: "Remove your saved card and turn off autopay",
      guard: "session",
      handle: async (c) => {
        await users.removeCard(c.get("user").id);
        return c.json({ ok: true });
      },
    });
}
