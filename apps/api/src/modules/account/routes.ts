import {
  ChangeEmailConfirm,
  ChangeEmailStart,
  CheckIdentity,
  ConfirmPhone,
  DeleteAccount,
  NewPaymentMethod,
  SaveGoal,
  SavePhone,
  SendMessage,
  UploadPhoto,
} from "@ajo/shared";
import { RouteTable, uuidParam } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import { clearSessionCookie } from "../auth/guards.js";
import type { AccountService } from "./service.js";

const ok = { ok: true };

export function accountRoutes(account: AccountService, rate: RateLimiter) {
  return new RouteTable()
    .add({
      method: "post",
      path: "/api/v1/users/me/email",
      summary: "Start changing your email: a code goes to both addresses",
      guard: "session",
      body: ChangeEmailStart,
      errors: ["WRONG_PASSWORD", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`email-change:${c.get("user").id}`, 5, 3600);
        return c.json({ ticketId: await account.startEmailChange(c.get("user"), b.email, b.password) }, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/email/confirm",
      summary: "Finish changing your email, with both codes. Other devices are signed out",
      guard: "session",
      body: ChangeEmailConfirm,
      errors: ["BAD_CODE"],
      handle: async (c, b) => {
        await account.confirmEmailChange(c.get("user"), c.get("sessionHash"), b.ticketId, b.oldCode, b.newCode);
        return c.json(ok);
      },
    })
    .add({
      method: "put",
      path: "/api/v1/users/me/photo",
      summary: "Set your photo. A JPG, PNG or WebP, under 48 KB",
      guard: "session",
      body: UploadPhoto,
      errors: ["BAD_IMAGE", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`photo:${c.get("user").id}`, 20, 3600);
        await account.setPhoto(c.get("user").id, b.base64);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/photo/remove",
      summary: "Remove your photo",
      guard: "session",
      handle: async (c) => {
        await account.removePhoto(c.get("user").id);
        return c.json(ok);
      },
    })
    .add({
      method: "get",
      path: "/api/v1/photos/:userId",
      summary: "A photo, for you and people you share a circle with",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => {
        const p = await account.photo(c.get("user").id, uuidParam(c, "userId"));
        return c.body(new Uint8Array(p.bytes), 200, {
          "content-type": p.type,
          // a new photo must show at once: the browser asks every time
          "cache-control": "private, no-cache",
        });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/payment-method",
      summary: "Change your card, or set up a bank mandate. Paystack proves it first",
      guard: "session",
      body: NewPaymentMethod,
      errors: ["PROVIDER_UNAVAILABLE", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`method:${c.get("user").id}`, 10, 3600);
        return c.json(await account.startMethodChange(c.get("user"), b.kind), 201);
      },
    })
    .add({
      method: "get",
      path: "/api/v1/users/me/payment-method/:reference",
      summary: "Where that change has got to",
      guard: "session",
      errors: ["NOT_FOUND", "PROVIDER_UNAVAILABLE"],
      handle: async (c) => c.json(await account.methodStatus(c.req.param("reference") ?? "", c.get("user").id)),
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/phone",
      summary: "Add a phone for SMS or WhatsApp. A code goes to it",
      guard: "session",
      body: SavePhone,
      errors: ["NOT_AVAILABLE", "PROVIDER_UNAVAILABLE", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`phone:${c.get("user").id}`, 5, 3600);
        return c.json({ ticketId: await account.startPhone(c.get("user"), b.phone, b.channel) }, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/phone/confirm",
      summary: "Prove the phone is yours",
      guard: "session",
      body: ConfirmPhone,
      errors: ["BAD_CODE"],
      handle: async (c, b) => {
        await account.confirmPhone(c.get("user"), b.ticketId, b.code);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/phone/remove",
      summary: "Stop texts and remove your phone",
      guard: "session",
      handle: async (c) => {
        await account.removePhone(c.get("user").id);
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/identity",
      summary: "Check your identity, before a pot can be sent. Your BVN isn't stored",
      guard: "session",
      body: CheckIdentity,
      errors: ["NEEDS_ACCOUNT", "PROVIDER_UNAVAILABLE", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`identity:${c.get("user").id}`, 5, 86_400);
        return c.json(await account.checkIdentity(c.get("user"), b.bvn));
      },
    })
    .add({
      method: "get",
      path: "/api/v1/users/me/export",
      summary: "Everything Ajo holds about you, as a file",
      guard: "session",
      errors: ["RATE_LIMITED"],
      handle: async (c) => {
        await rate.check(`export:${c.get("user").id}`, 5, 3600);
        return c.body(JSON.stringify(await account.exportData(c.get("user").id), null, 2), 200, {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": 'attachment; filename="my-ajo-data.json"',
        });
      },
    })
    .add({
      method: "post",
      path: "/api/v1/users/me/delete",
      summary: "Delete your account, once your circles are finished and nothing is owed",
      guard: "session",
      body: DeleteAccount,
      errors: ["WRONG_PASSWORD", "CANT_DELETE"],
      handle: async (c, b) => {
        await account.deleteAccount(c.get("user"), b.password);
        clearSessionCookie(c);
        return c.json(ok);
      },
    })
    .add({
      method: "get",
      path: "/api/v1/me/goals",
      summary: "What you're saving towards, and which pots get you there in time",
      guard: "session",
      handle: async (c) => c.json({ goals: await account.goals(c.get("user").id) }),
    })
    .add({
      method: "post",
      path: "/api/v1/me/goals",
      summary: "Add something to save towards",
      guard: "session",
      body: SaveGoal,
      handle: async (c, b) => c.json({ id: await account.saveGoal(c.get("user").id, b) }, 201),
    })
    .add({
      method: "post",
      path: "/api/v1/me/goals/:id/remove",
      summary: "Remove it",
      guard: "session",
      handle: async (c) => {
        await account.removeGoal(c.get("user").id, uuidParam(c, "id"));
        return c.json(ok);
      },
    })
    .add({
      method: "get",
      path: "/api/v1/circles/:id/messages",
      summary: "Your messages with this circle's owner",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json({ messages: await account.messages(uuidParam(c, "id"), c.get("user").id) }),
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/messages",
      summary: "Message the owner, or, if you are the owner, one member",
      guard: "session",
      body: SendMessage,
      errors: ["NOT_FOUND", "NOT_A_MEMBER", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`message:${c.get("user").id}`, 30, 3600);
        const message = await account.sendMessage(uuidParam(c, "id"), c.get("user"), b.body, b.toUserId, b.fileId);
        return c.json(message, 201);
      },
    });
}
