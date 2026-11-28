import { paymentFeeMinor } from "@ajo/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { sha256 } from "../../src/kernel/crypto.js";
import { totpAt } from "../../src/kernel/crypto.js";
import { AGREED, APP_URL, PASSWORD, type World, makeWorld } from "../harness/world.js";

let w: World;
beforeEach(async () => {
  w = await makeWorld();
});

const tokenOf = (cookie: string) => cookie.split("=")[1] ?? "";

describe("sessions", () => {
  it("the cookie is __Host-, HttpOnly, Secure, SameSite=Lax, with a 12 hour life", async () => {
    const m = await new w.Client().signUp("Ada");
    const out = new w.Client();
    const r = await out.req("POST", "/api/v1/auth/signin", { email: m.email, password: PASSWORD });
    const c = r.setCookie ?? "";
    expect(c).toMatch(/^__Host-session=/);
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/Secure/i);
    expect(c).toMatch(/SameSite=Lax/i);
    expect(c).toMatch(/Path=\//i);
    expect(c).not.toMatch(/Domain=/i);
    expect(c).toMatch(/Max-Age=43200/i);
  });

  it("only the token's hash is stored, and each sign-in gets a new token", async () => {
    const m = await new w.Client().signUp("Ada");
    const first = tokenOf(m.cookie);
    const again = new w.Client();
    await again.signIn(m.email);
    expect(tokenOf(again.cookie)).not.toBe(first);
    const rows = await w.db.query("select token_hash from sessions where user_id=$1", [m.id]);
    expect(rows.rowCount).toBe(2);
    for (const r of rows.rows) expect((r.token_hash as Buffer).length).toBe(32);
    expect(await w.count("select count(*) as n from sessions where token_hash=$1", [sha256(first)])).toBe(1);
    expect(await w.count("select count(*) as n from sessions where encode(token_hash,'escape')=$1", [first])).toBe(0);
  });

  it("past 12 hours a session is dead, however active", async () => {
    const m = await new w.Client().signUp("Ada");
    await w.db.query("update sessions set expires_at=now()-interval '1 second' where user_id=$1", [m.id]);
    expect((await m.req("GET", "/api/v1/users/me")).status).toBe(401);
  });

  it("15 idle minutes end a session; activity keeps it alive", async () => {
    const m = await new w.Client().signUp("Ada");
    await w.db.query("update sessions set last_seen_at=now()-interval '14 minutes' where user_id=$1", [m.id]);
    expect((await m.req("GET", "/api/v1/users/me")).status).toBe(200);
    await w.db.query("update sessions set last_seen_at=now()-interval '16 minutes' where user_id=$1", [m.id]);
    expect((await m.req("GET", "/api/v1/users/me")).status).toBe(401);
  });

  it("sign-out kills the session on the server, not just the cookie", async () => {
    const m = await new w.Client().signUp("Ada");
    const stolen = m.cookie;
    expect((await m.req("POST", "/api/v1/auth/signout")).status).toBe(200);
    const thief = new w.Client();
    thief.cookie = stolen;
    expect((await thief.req("GET", "/api/v1/users/me")).status).toBe(401);
  });
});

describe("CSRF and origin", () => {
  it("a write without the token is refused, and with another session's token too", async () => {
    const a = await new w.Client().signUp("Ada");
    const b = await new w.Client().signUp("Bola");
    const good = a.csrf;
    a.csrf = "";
    expect((await a.req("PUT", "/api/v1/users/me", { name: "New" })).status).toBe(403);
    a.csrf = b.csrf;
    expect((await a.req("PUT", "/api/v1/users/me", { name: "New" })).json.code).toBe("CSRF");
    a.csrf = good;
    expect((await a.req("PUT", "/api/v1/users/me", { name: "New" })).status).toBe(200);
  });

  it("another site's origin is refused, even with a good token", async () => {
    const a = await new w.Client().signUp("Ada");
    const r = await a.req("PUT", "/api/v1/users/me", { name: "New" }, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
    expect(r.json.code).toBe("BAD_ORIGIN");
    expect((await a.req("PUT", "/api/v1/users/me", { name: "New" }, { origin: APP_URL })).status).toBe(200);
    expect(
      (
        await new w.Client().req(
          "POST",
          "/api/v1/auth/signin",
          { email: a.email, password: PASSWORD },
          { origin: "https://evil.example" },
        )
      ).status,
    ).toBe(403);
  });

  it("CORS only names the app, and never a wildcard", async () => {
    const r = await new w.Client().req("OPTIONS", "/api/v1/circles", undefined, {
      origin: "https://evil.example",
      "access-control-request-method": "POST",
    });
    expect(r.headers.get("access-control-allow-origin")).not.toBe("*");
    expect(r.headers.get("access-control-allow-origin")).not.toBe("https://evil.example");
    const ok = await new w.Client().req("OPTIONS", "/api/v1/circles", undefined, {
      origin: APP_URL,
      "access-control-request-method": "POST",
    });
    expect(ok.headers.get("access-control-allow-origin")).toBe(APP_URL);
    expect(ok.headers.get("access-control-allow-credentials")).toBe("true");
  });
});

describe("who can see what", () => {
  it("a stranger gets 404 for every part of a circle, never 403", async () => {
    const { circleId, cycleId, owner } = await w.runningCircle(2);
    const stranger = await new w.Client().signUp("Stranger");
    for (const path of ["", "/statement", "/statement.csv", `/members/${owner.id}`]) {
      expect((await stranger.req("GET", `/api/v1/circles/${circleId}${path}`)).status).toBe(404);
    }
    expect((await stranger.req("PUT", `/api/v1/circles/${circleId}/autopay`, { on: true })).status).toBe(404);
    expect((await stranger.req("POST", `/api/v1/circles/${circleId}/start`)).status).toBe(404);
    expect(
      (
        await stranger.req(
          "POST",
          `/api/v1/cycles/${cycleId}/contributions`,
          {},
          { "idempotency-key": "stranger-key-1" },
        )
      ).status,
    ).toBe(404);
  });

  it("a member can't read someone else's payment by its reference", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    const { reference } = await w.pay(members[0]!, cycleId);
    expect((await members[0]!.req("GET", `/api/v1/payments/${reference}`)).status).toBe(200);
    expect((await members[1]!.req("GET", `/api/v1/payments/${reference}`)).status).toBe(404);
  });

  it("a member's record is visible only inside a shared circle", async () => {
    const a = await w.runningCircle(2);
    const b = await w.runningCircle(2);
    expect((await a.members[0]!.req("GET", `/api/v1/circles/${a.circleId}/members/${a.members[1]!.id}`)).status).toBe(
      200,
    );
    expect((await a.members[0]!.req("GET", `/api/v1/circles/${a.circleId}/members/${b.members[1]!.id}`)).status).toBe(
      404,
    );
    expect((await a.members[0]!.req("GET", `/api/v1/circles/${b.circleId}/members/${b.members[1]!.id}`)).status).toBe(
      404,
    );
  });

  it("the admin console answers 404 to everyone else", async () => {
    const m = await new w.Client().signUp("Ada");
    expect((await m.req("GET", "/api/v1/admin/overview")).status).toBe(404);
    expect((await m.req("POST", "/api/v1/admin/review/1/resolve", {})).status).toBe(404);
    expect((await new w.Client().req("GET", "/api/v1/admin/overview")).status).toBe(401);
    const admin = await w.admin();
    expect((await admin.req("GET", "/api/v1/admin/overview")).status).toBe(200);
  });

  it("only the owner invites, orders and starts", async () => {
    const owner = await new w.Client().signUp("Owner");
    const member = await new w.Client().signUp("Member");
    const c = await owner.req("POST", "/api/v1/circles", {
      name: "C",
      contributionMinor: 100,
      frequency: "weekly",
      maxMembers: 3,
      startsOn: "2099-01-01",
    });
    const id = c.json.id;
    const inv = await owner.req("POST", `/api/v1/circles/${id}/invites`);
    await member.req("POST", `/api/v1/invites/${inv.json.token}/accept`, AGREED);
    expect((await member.req("POST", `/api/v1/circles/${id}/invites`)).json.code).toBe("NOT_OWNER");
    expect((await member.req("POST", `/api/v1/circles/${id}/start`)).json.code).toBe("NOT_OWNER");
    expect((await member.req("PUT", `/api/v1/circles/${id}/order`, { userIds: [member.id, owner.id] })).json.code).toBe(
      "NOT_OWNER",
    );
  });
});

describe("invites", () => {
  const setup = async () => {
    const owner = await new w.Client().signUp("Owner");
    const c = await owner.req("POST", "/api/v1/circles", {
      name: "C",
      contributionMinor: 100,
      frequency: "weekly",
      maxMembers: 3,
      startsOn: "2099-01-01",
    });
    return {
      owner,
      id: c.json.id as string,
      token: (await owner.req("POST", `/api/v1/circles/${c.json.id}/invites`)).json.token as string,
    };
  };

  it("a tampered invite is refused", async () => {
    const { token } = await setup();
    const joiner = await new w.Client().signUp("Joiner");
    const [id, exp, sig] = token.split(".");
    const tampered = [
      `${id}.${Number(exp) + 999}.${sig}`,
      `${token}x`,
      "nonsense",
      `${id}.${exp}.`,
      `00000000-0000-4000-8000-000000000000.${exp}.${sig}`,
    ];
    for (const t of tampered) {
      const r = await joiner.req("POST", `/api/v1/invites/${t}/accept`, AGREED);
      expect(r.status).toBe(404);
      expect(r.json.code).toBe("BAD_INVITE");
    }
  });

  it("an expired invite is refused, even correctly signed", async () => {
    const { id } = await setup();
    const joiner = await new w.Client().signUp("Joiner");
    const { hmacBase64 } = await import("../../src/kernel/crypto.js");
    const past = Math.floor(Date.now() / 1000) - 10;
    const token = `${id}.${past}.${hmacBase64("x".repeat(40), `invite:${id}:${past}`)}`;
    expect((await joiner.req("POST", `/api/v1/invites/${token}/accept`, AGREED)).json.code).toBe("BAD_INVITE");
  });

  it("two people racing for the last place: exactly one gets it", async () => {
    const owner = await new w.Client().signUp("Owner");
    const c = await owner.req("POST", "/api/v1/circles", {
      name: "C",
      contributionMinor: 100,
      frequency: "weekly",
      maxMembers: 2,
      startsOn: "2099-01-01",
    });
    const inv = await owner.req("POST", `/api/v1/circles/${c.json.id}/invites`);
    const a = await new w.Client().signUp("A");
    const b = await new w.Client().signUp("B");
    await w.warmPool();
    const [x, y] = await Promise.all(
      [a, b].map((m) => m.req("POST", `/api/v1/invites/${inv.json.token}/accept`, AGREED)),
    );
    expect([x!.status, y!.status].sort()).toEqual([200, 422]);
    expect(await w.count("select count(*) as n from memberships where circle_id=$1", [c.json.id])).toBe(2);
  });
});

describe("nothing reveals who has an account", () => {
  it("asking for a code answers the same for a registered email and a new one, and renames nobody", async () => {
    const m = await new w.Client().signUp("Ada");
    const known = await new w.Client().req("POST", "/api/v1/auth/code", { email: m.email, name: "Fake" });
    const unknown = await new w.Client().req("POST", "/api/v1/auth/code", { email: "new@ajo.test", name: "New" });
    expect([known.status, unknown.status]).toEqual([201, 201]);
    expect(Object.keys(known.json)).toEqual(Object.keys(unknown.json));
    // the same email, word for word, apart from the code
    const words = (address: string) => w.email.to(address).at(-1)!.text.replace(/\d{6}/g, "");
    expect(words(m.email)).toBe(words("new@ajo.test"));
    const c = new w.Client();
    const v = await c.req("POST", "/api/v1/auth/code/verify", {
      ticketId: known.json.ticketId,
      code: w.email.lastCodeFor(m.email),
    });
    expect(v.json).toEqual({ twoStep: false, created: false });
    await c.refreshMe();
    expect(c.name).toBe("Ada");
    expect(await w.count("select count(*) as n from users where email=$1", [m.email])).toBe(1);
  });

  it("sign-in gives one answer for a wrong password and an unknown email", async () => {
    const m = await new w.Client().signUp("Ada");
    const wrong = await new w.Client().req("POST", "/api/v1/auth/signin", {
      email: m.email,
      password: "not-the-password-at-all",
    });
    const unknown = await new w.Client().req("POST", "/api/v1/auth/signin", {
      email: "nobody@ajo.test",
      password: "not-the-password-at-all",
    });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    const strip = (j: any) => ({ ...j, requestId: "" });
    expect(strip(wrong.json)).toEqual(strip(unknown.json));
  });

  it("forgot-password answers the same either way", async () => {
    const m = await new w.Client().signUp("Ada");
    const known = await new w.Client().req("POST", "/api/v1/auth/forgot", { email: m.email });
    const unknown = await new w.Client().req("POST", "/api/v1/auth/forgot", { email: "nobody@ajo.test" });
    expect(known.status).toBe(200);
    expect(known.json).toEqual(unknown.json);
    expect(w.email.to("nobody@ajo.test").length).toBe(0);
  });
});

describe("limits", () => {
  it("sign-in: five failures lock the email, with Retry-After, even for the right password", async () => {
    const m = await new w.Client().signUp("Ada");
    const c = new w.Client();
    for (let i = 0; i < 5; i++)
      expect(
        (await c.req("POST", "/api/v1/auth/signin", { email: m.email, password: "wrong-password-here" })).status,
      ).toBe(401);
    const r = await c.req("POST", "/api/v1/auth/signin", { email: m.email, password: PASSWORD });
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("sign-up is limited per email, and per IP", async () => {
    const c = new w.Client();
    for (let i = 0; i < 5; i++)
      expect((await c.req("POST", "/api/v1/auth/code", { email: "a@ajo.test", name: "A" })).status).toBe(201);
    expect((await c.req("POST", "/api/v1/auth/code", { email: "a@ajo.test", name: "A" })).status).toBe(429);
    for (let i = 0; i < 24; i++) await c.req("POST", "/api/v1/auth/code", { email: `n${i}@ajo.test`, name: "N" });
    expect((await c.req("POST", "/api/v1/auth/code", { email: "other@ajo.test", name: "O" })).status).toBe(429);
  });

  it("the client IP comes from the one configured header, so a spoofed one doesn't escape the limit", async () => {
    const proxied = await makeWorld({ CLIENT_IP_HEADER: "fly-client-ip" });
    const c = new proxied.Client();
    const send = (i: number, spoof: string) =>
      c.req(
        "POST",
        "/api/v1/auth/forgot",
        { email: `n${i}@ajo.test` },
        { "fly-client-ip": "9.9.9.9", "x-forwarded-for": spoof },
      );
    for (let i = 0; i < 20; i++) expect((await send(i, `1.1.1.${i}`)).status).toBe(200);
    expect((await send(99, "2.2.2.2")).status).toBe(429);
    w = proxied;
  });

  it("a body over 64 KB answers 413", async () => {
    const r = await new w.Client().req(
      "POST",
      "/api/v1/auth/signin",
      JSON.stringify({ email: "a@ajo.test", password: "x".repeat(70_000) }),
    );
    expect(r.status).toBe(413);
    expect(r.json.code).toBe("TOO_LARGE");
  });
});

describe("codes and links", () => {
  it("the sign-up code is never stored plain", async () => {
    const r = await new w.Client().req("POST", "/api/v1/auth/code", { email: "a@ajo.test", name: "A" });
    const stored = w.kv.raw(`code:${r.json.ticketId}`)!;
    expect(stored).not.toContain(w.email.lastCodeFor("a@ajo.test"));
  });

  it("the code expires after 10 minutes", async () => {
    const r = await new w.Client().req("POST", "/api/v1/auth/code", { email: "a@ajo.test", name: "A" });
    const started = Date.now();
    w.kv.now = () => started + 601_000;
    const v = await new w.Client().req("POST", "/api/v1/auth/code/verify", {
      ticketId: r.json.ticketId,
      code: w.email.lastCodeFor("a@ajo.test"),
      password: PASSWORD,
    });
    expect(v.status).toBe(422);
  });

  it("five wrong tries burn the ticket, even for the right code after", async () => {
    const r = await new w.Client().req("POST", "/api/v1/auth/code", { email: "a@ajo.test", name: "A" });
    const right = w.email.lastCodeFor("a@ajo.test");
    const wrong = right === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++)
      await new w.Client().req("POST", "/api/v1/auth/code/verify", {
        ticketId: r.json.ticketId,
        code: wrong,
        password: PASSWORD,
      });
    const v = await new w.Client().req("POST", "/api/v1/auth/code/verify", {
      ticketId: r.json.ticketId,
      code: right,
      password: PASSWORD,
    });
    expect(v.status).toBe(422);
    expect(await w.count("select count(*) as n from users")).toBe(0);
  });

  it("a password under 15 characters, or a breached one, is refused", async () => {
    const m = await new w.Client().signUp("Ada");
    const short = await m.req("POST", "/api/v1/users/me/password", { current: PASSWORD, next: "only-14-chars!" });
    expect(short.status).toBe(422);
    expect(short.json.errors[0].path).toBe("next");
    w.breached.bad.add("password-password-password");
    const bad = await m.req("POST", "/api/v1/users/me/password", {
      current: PASSWORD,
      next: "password-password-password",
    });
    expect(bad.json.code).toBe("BREACHED_PASSWORD");
    const long = "a long pass phrase ".repeat(5);
    expect((await m.req("POST", "/api/v1/users/me/password", { current: PASSWORD, next: long })).status).toBe(200);
  });

  it("a reset link works once, is stored hashed, expires, and signs out every device", async () => {
    const m = await new w.Client().signUp("Ada");
    await new w.Client().req("POST", "/api/v1/auth/forgot", { email: m.email });
    const link = w.email.to(m.email).at(-1)!.text;
    const token = /token=([\w-]+)/.exec(link)![1]!;
    expect(await w.count("select count(*) as n from password_resets where token_hash=$1", [sha256(token)])).toBe(1);

    const next = "a brand new long password";
    expect((await new w.Client().req("POST", "/api/v1/auth/reset", { token, password: next })).status).toBe(200);
    expect((await m.req("GET", "/api/v1/users/me")).status).toBe(401);
    expect(
      (await new w.Client().req("POST", "/api/v1/auth/reset", { token, password: "and another long password" })).json
        .code,
    ).toBe("BAD_TOKEN");
    expect((await new w.Client().signIn(m.email, next)).status).toBe(200);

    await new w.Client().req("POST", "/api/v1/auth/forgot", { email: m.email });
    const second = /token=([\w-]+)/.exec(
      w.email
        .to(m.email)
        .filter((x) => x.subject.includes("Reset"))
        .at(-1)!.text,
    )![1]!;
    await w.db.query("update password_resets set expires_at=now()-interval '1 minute'");
    expect(
      (await new w.Client().req("POST", "/api/v1/auth/reset", { token: second, password: "yet another long password" }))
        .json.code,
    ).toBe("BAD_TOKEN");
  });
});

describe("two-step sign-in", () => {
  const withTwoStep = async () => {
    const m = await new w.Client().signUp("Ada");
    const setup = await m.req("POST", "/api/v1/users/me/2fa/setup");
    const secret = setup.json.secret as string;
    const step = Math.floor(Date.now() / 30_000);
    const on = await m.req("POST", "/api/v1/users/me/2fa/enable", { code: totpAt(secret, step) });
    expect(on.status).toBe(200);
    return { m, secret, step, recovery: on.json.recoveryCodes as string[] };
  };

  it("the secret is encrypted and the recovery codes are hashed", async () => {
    const { m, secret, recovery } = await withTwoStep();
    const row = await w.one("select totp_enc,recovery_hashes from users where id=$1", [m.id]);
    expect(row.totp_enc).not.toContain(secret);
    expect(row.recovery_hashes).not.toContain(recovery[0]);
    expect(recovery.length).toBe(8);
  });

  it("the password alone doesn't sign in, and a wrong code doesn't either", async () => {
    const { m } = await withTwoStep();
    const c = new w.Client();
    const first = await c.req("POST", "/api/v1/auth/signin", { email: m.email, password: PASSWORD });
    expect(first.json.twoStep).toBe(true);
    expect(first.setCookie).toBeNull();
    const r = await c.req("POST", "/api/v1/auth/2fa", { ticketId: first.json.ticketId, code: "000000" });
    expect(r.status).toBe(422);
    expect((await c.req("GET", "/api/v1/users/me")).status).toBe(401);
  });

  it("a code can't be used twice", async () => {
    const { m, secret, step } = await withTwoStep();
    const first = new w.Client();
    const t1 = await first.req("POST", "/api/v1/auth/signin", { email: m.email, password: PASSWORD });
    expect(
      (await first.req("POST", "/api/v1/auth/2fa", { ticketId: t1.json.ticketId, code: totpAt(secret, step) })).status,
    ).toBe(200);
    const second = new w.Client();
    const t2 = await second.req("POST", "/api/v1/auth/signin", { email: m.email, password: PASSWORD });
    expect(
      (await second.req("POST", "/api/v1/auth/2fa", { ticketId: t2.json.ticketId, code: totpAt(secret, step) })).status,
    ).toBe(422);
  });

  it("a recovery code works once", async () => {
    const { m, recovery } = await withTwoStep();
    const use = async () => {
      const c = new w.Client();
      const t = await c.req("POST", "/api/v1/auth/signin", { email: m.email, password: PASSWORD });
      return (await c.req("POST", "/api/v1/auth/2fa", { ticketId: t.json.ticketId, code: recovery[0] })).status;
    };
    expect(await use()).toBe(200);
    expect(await use()).toBe(422);
  });

  it("five wrong codes burn the ticket", async () => {
    const { m, secret, step } = await withTwoStep();
    const c = new w.Client();
    const t = await c.req("POST", "/api/v1/auth/signin", { email: m.email, password: PASSWORD });
    for (let i = 0; i < 5; i++) await c.req("POST", "/api/v1/auth/2fa", { ticketId: t.json.ticketId, code: "000000" });
    expect(
      (await c.req("POST", "/api/v1/auth/2fa", { ticketId: t.json.ticketId, code: totpAt(secret, step + 1) })).status,
    ).toBe(422);
  });

  it("turning it off needs the password", async () => {
    const { m } = await withTwoStep();
    expect((await m.req("POST", "/api/v1/users/me/2fa/disable", { password: "wrong-password" })).json.code).toBe(
      "WRONG_PASSWORD",
    );
    expect((await m.req("POST", "/api/v1/users/me/2fa/disable", { password: PASSWORD })).status).toBe(200);
    expect((await new w.Client().signIn(m.email)).json.twoStep).toBe(false);
  });
});

describe("data at rest", () => {
  it("bank numbers are encrypted; only the last four are readable, and the API never returns the rest", async () => {
    const m = await new w.Client().signUp("Ada");
    await m.req("PUT", "/api/v1/users/me/payout-account", { bankCode: "058", accountNumber: "0123456789" });
    const row = await w.one("select account_enc,account_last4 from users where id=$1", [m.id]);
    expect(row.account_enc).not.toContain("0123456789");
    expect(row.account_last4).toBe("6789");
    const me = await m.req("GET", "/api/v1/users/me");
    expect(JSON.stringify(me.json)).not.toContain("0123456789");
    expect(me.json.user.payoutAccount.last4).toBe("6789");
  });

  it("a tampered sealed value won't open", async () => {
    const { Sealer } = await import("../../src/kernel/crypto.js");
    const s = new Sealer("y".repeat(40));
    const sealed = s.seal("0123456789");
    expect(s.unseal(sealed)).toBe("0123456789");
    const parts = sealed.split(".");
    parts[3] = `${parts[3]}AA`;
    expect(() => s.unseal(parts.join("."))).toThrow();
    expect(() => new Sealer("z".repeat(40)).unseal(sealed)).toThrow();
  });

  it("the API never returns a password hash, a session hash or a card code", async () => {
    const { members, cycleId, circleId } = await w.runningCircle(2);
    w.paystack.reusableCards = true;
    await w.pay(members[0]!, cycleId, { autopay: true });
    const bodies = await Promise.all(
      ["/api/v1/users/me", "/api/v1/users/me/sessions", `/api/v1/circles/${circleId}`, "/api/v1/me/home"].map((p) =>
        members[0]!.req("GET", p),
      ),
    );
    const all = JSON.stringify(bodies.map((b) => b.json));
    expect(all).not.toMatch(/argon2/);
    expect(all).not.toContain("AUTH_secret_card_code");
    expect(all).not.toContain("token_hash");
    expect(all).not.toContain(tokenOf(members[0]!.cookie));
  });
});

describe("answers", () => {
  it("every error is the same problem+json shape, with no stack", async () => {
    const r = await new w.Client().req("GET", "/api/v1/nothing-here");
    expect(r.status).toBe(404);
    expect(r.headers.get("content-type")).toContain("application/problem+json");
    expect(Object.keys(r.json).sort()).toEqual(["code", "detail", "requestId", "status", "title", "type"]);
    const v = await new w.Client().req("POST", "/api/v1/auth/signin", { email: "not-an-email", password: "" });
    expect(v.status).toBe(422);
    expect(v.json.errors.map((e: { path: string }) => e.path).sort()).toEqual(["email", "password"]);
    expect(JSON.stringify(v.json)).not.toContain("at async");
  });

  it("a request id comes back on success and failure; a hostile one is replaced", async () => {
    const ok = await new w.Client().req("GET", "/health/live", undefined, { "x-request-id": "my-trace-0001" });
    expect(ok.headers.get("x-request-id")).toBe("my-trace-0001");
    const bad = await new w.Client().req("GET", "/health/live", undefined, { "x-request-id": "bad id\twith <junk>" });
    expect(bad.headers.get("x-request-id")).not.toContain("<");
  });

  it("secure headers on everything; no-store on the API", async () => {
    const m = await new w.Client().signUp("Ada");
    const r = await m.req("GET", "/api/v1/users/me");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("strict-transport-security")).toBeTruthy();
    expect(r.headers.get("x-frame-options")).toBeTruthy();
    expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  it("SQL in any field stays text", async () => {
    const m = await new w.Client().signUp("Robert'); drop table users;--");
    const me = await m.refreshMe();
    expect(me.user.name).toBe("Robert'); drop table users;--");
    expect(await w.count("select count(*) as n from users")).toBe(1);
    const r = await m.req("GET", "/api/v1/circles/' OR 1=1 --");
    expect(r.status).toBe(404);
  });

  it("a spreadsheet can't be made to run a member's name as a formula", async () => {
    const { owner, cycleId, circleId } = await w.runningCircle(2);
    await w.db.query("update users set name='=HYPERLINK(1)' where id=$1", [owner.id]);
    await w.pay(owner, cycleId);
    const csv = await owner.req("GET", `/api/v1/circles/${circleId}/statement.csv`);
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect(csv.json).toContain(`"'=HYPERLINK(1)`);
    expect(csv.json).not.toContain(`"=HYPERLINK`);
  });

  it("the amount can't be chosen by the client", async () => {
    const { owner, cycleId } = await w.runningCircle(2, 1_000_000);
    const r = await owner.req(
      "POST",
      `/api/v1/cycles/${cycleId}/contributions`,
      { amountMinor: 1 },
      { "idempotency-key": "cheap-key-0001" },
    );
    expect(r.status).toBe(201);
    expect(w.paystack.charges.get(r.json.reference)!.amountMinor).toBe(1_000_000 + paymentFeeMinor(1_000_000));
  });
});

describe("config", () => {
  const base = {
    DATABASE_URL: "postgres://x",
    CSRF_SECRET: "x".repeat(40),
    DATA_KEY: "y".repeat(40),
    PAYSTACK_SECRET_KEY: "sk_test_x",
  };

  it("a live Paystack key refuses to boot", () => {
    expect(() => loadConfig({ ...base, PAYSTACK_SECRET_KEY: "sk_live_x" })).toThrow(/PAYSTACK_SECRET_KEY/);
  });
  it("a missing variable stops the boot and is named", () => {
    expect(() => loadConfig({ ...base, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...base, CSRF_SECRET: "short" })).toThrow(/CSRF_SECRET/);
  });
  it("printing emails instead of sending them is refused in production", () => {
    expect(() => loadConfig({ ...base, NODE_ENV: "production", EMAIL_PROVIDER: "log" })).toThrow(/EMAIL_PROVIDER/);
    expect(() => loadConfig({ ...base, EMAIL_PROVIDER: "resend" })).toThrow(/RESEND_API_KEY/);
  });
  it("config can't be changed after it's loaded", () => {
    const c = loadConfig(base) as { PORT: number };
    expect(() => {
      c.PORT = 1;
    }).toThrow();
  });
});
