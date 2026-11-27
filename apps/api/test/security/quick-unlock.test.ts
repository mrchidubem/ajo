import { beforeEach, describe, expect, it } from "vitest";
import { sha256 } from "../../src/kernel/crypto.js";
import { weakPin } from "../../src/modules/auth/quick-unlock.js";
import { makeWorld, PASSWORD, type World } from "../harness/world.js";

let w: World;
beforeEach(async () => {
  w = await makeWorld();
});

const PIN = "482915";
/** A person signed in on a phone, who then turns quick unlock on. */
const trusted = async (name = "Ada") => {
  const m = await new w.Client().signUp(name);
  const r = await m.req("POST", "/api/v1/auth/device", { pin: PIN, password: PASSWORD });
  expect(r.status).toBe(201);
  return { m, set: r.setCookie ?? "" };
};
/** The 15 idle minutes pass: the session is gone, the device key stays. */
const idle = (userId: string) =>
  w.db.query("update sessions set last_seen_at=now()-interval '16 minutes' where user_id=$1", [userId]);

describe("quick unlock: trusting a device", () => {
  it("needs your password as well as a session, and refuses a PIN anyone would guess", async () => {
    const m = await new w.Client().signUp("Ada");
    expect((await m.req("POST", "/api/v1/auth/device", { pin: PIN, password: "not it" })).status).toBe(422);
    for (const easy of ["000000", "123456", "654321", "121212", "123123", "112233"]) {
      const r = await m.req("POST", "/api/v1/auth/device", { pin: easy, password: PASSWORD });
      expect(r.status).toBe(422);
      expect(r.json.code).toBe("WEAK_PIN");
    }
    expect((await m.req("POST", "/api/v1/auth/device", { pin: "48291", password: PASSWORD })).status).toBe(422);
    expect(await w.count("select count(*) as n from trusted_devices where user_id=$1", [m.id])).toBe(0);
    const out = new w.Client();
    expect((await out.req("POST", "/api/v1/auth/device", { pin: PIN, password: PASSWORD })).status).toBe(401);
  });

  it("the key is a __Host- cookie, HttpOnly, Secure, SameSite=Strict, for 90 days; only hashes are stored", async () => {
    const { m, set } = await trusted();
    expect(set).toMatch(/^__Host-device=/);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/Secure/i);
    expect(set).toMatch(/SameSite=Strict/i);
    expect(set).toMatch(/Max-Age=7776000/i);
    const key = m.jar.get("__Host-device")!;
    const row = await w.one("select token_hash,pin_hash from trusted_devices where user_id=$1", [m.id]);
    expect((row.token_hash as Buffer).equals(sha256(key))).toBe(true);
    expect(row.pin_hash).toMatch(/^\$argon2id\$/);
    expect(row.pin_hash).not.toContain(PIN);
  });

  it("knows the PINs people guess first", () => {
    for (const p of ["111111", "234567", "987654", "454545", "789789"]) expect(weakPin(p)).toBe(true);
    for (const p of ["482915", "730264", "190837"]) expect(weakPin(p)).toBe(false);
  });
});

describe("quick unlock: unlocking", () => {
  it("after the idle sign-out, the right PIN opens a new session on that device", async () => {
    const { m } = await trusted("Ada Obi");
    await idle(m.id);
    expect((await m.req("GET", "/api/v1/users/me")).status).toBe(401);
    const status = await m.req("GET", "/api/v1/auth/device");
    expect(status.json).toEqual({ trusted: true, name: "Ada", fingerprint: false });
    const r = await m.req("POST", "/api/v1/auth/unlock", { pin: PIN });
    expect(r.status).toBe(200);
    expect(r.setCookie).toMatch(/^__Host-session=/);
    expect((await m.req("GET", "/api/v1/users/me")).status).toBe(200);
    expect(await w.count("select count(*) as n from audit_log where action='device.unlocked'")).toBe(1);
  });

  it("a browser without the device key can't unlock, even with the right PIN", async () => {
    await trusted();
    const other = new w.Client();
    expect((await other.req("GET", "/api/v1/auth/device")).json).toEqual({ trusted: false });
    const r = await other.req("POST", "/api/v1/auth/unlock", { pin: PIN });
    expect(r.status).toBe(401);
    expect(r.json.code).toBe("NOT_TRUSTED");
  });

  it("wrong PINs count; a right one starts the count again", async () => {
    const { m } = await trusted();
    await idle(m.id);
    for (let i = 0; i < 4; i++) {
      const r = await m.req("POST", "/api/v1/auth/unlock", { pin: "111222" });
      expect(r.json.code).toBe("WRONG_PIN");
    }
    expect((await m.req("POST", "/api/v1/auth/unlock", { pin: PIN })).status).toBe(200);
    expect((await w.one("select failed_tries from trusted_devices where user_id=$1", [m.id])).failed_tries).toBe(0);
  });

  it("five wrong PINs and the device is no longer trusted: the right PIN fails and the key is cleared", async () => {
    const { m } = await trusted();
    await idle(m.id);
    let last: Awaited<ReturnType<typeof m.req>> | null = null;
    for (let i = 0; i < 5; i++) last = await m.req("POST", "/api/v1/auth/unlock", { pin: "111222" });
    expect(last!.status).toBe(401);
    expect(last!.json.code).toBe("DEVICE_LOCKED");
    expect(m.jar.has("__Host-device")).toBe(false);
    expect(
      await w.count("select count(*) as n from trusted_devices where user_id=$1 and revoked_at is null", [m.id]),
    ).toBe(0);
    expect(await w.count("select count(*) as n from audit_log where action='device.locked_out'")).toBe(1);
  });

  it("a stolen device key still needs the PIN, and an expired device can't unlock", async () => {
    const { m } = await trusted();
    const thief = new w.Client();
    thief.cookie = `__Host-device=${m.jar.get("__Host-device")}`;
    expect((await thief.req("POST", "/api/v1/auth/unlock", { pin: "999111" })).json.code).toBe("WRONG_PIN");
    await w.db.query("update trusted_devices set expires_at=now()-interval '1 second' where user_id=$1", [m.id]);
    expect((await m.req("POST", "/api/v1/auth/unlock", { pin: PIN })).json.code).toBe("NOT_TRUSTED");
  });
});

describe("quick unlock ends wherever sessions end", () => {
  it("resetting the password ends every device's trust", async () => {
    const { m } = await trusted();
    await new w.Client().req("POST", "/api/v1/auth/forgot", { email: m.email });
    const token = /token=([\w-]+)/.exec(w.email.to(m.email).at(-1)!.text)![1]!;
    const next = "a fresh long passphrase 42";
    expect((await new w.Client().req("POST", "/api/v1/auth/reset", { token, password: next })).status).toBe(200);
    expect((await m.req("POST", "/api/v1/auth/unlock", { pin: PIN })).json.code).toBe("NOT_TRUSTED");
  });

  it("sign out everywhere else keeps this device and ends the others", async () => {
    const phone = await trusted("Ada");
    const laptop = new w.Client();
    await laptop.signIn(phone.m.email);
    const r2 = await laptop.req("POST", "/api/v1/auth/device", { pin: "730264", password: PASSWORD });
    expect(r2.status).toBe(201);
    expect((await phone.m.req("POST", "/api/v1/users/me/sessions/revoke-others")).status).toBe(200);
    await idle(phone.m.id);
    expect((await phone.m.req("POST", "/api/v1/auth/unlock", { pin: PIN })).status).toBe(200);
    expect((await laptop.req("POST", "/api/v1/auth/unlock", { pin: "730264" })).json.code).toBe("NOT_TRUSTED");
  });

  it("turning it off on the device stops it at once", async () => {
    const { m } = await trusted();
    expect((await m.req("GET", "/api/v1/auth/device/mine")).json).toEqual({ on: true });
    expect((await m.req("POST", "/api/v1/auth/device/forget")).status).toBe(200);
    expect(m.jar.has("__Host-device")).toBe(false);
    expect((await m.req("GET", "/api/v1/auth/device/mine")).json).toEqual({ on: false });
  });
});
