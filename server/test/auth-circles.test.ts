import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db.js";
import { makeWorld, resetDb, startPg, stopPg } from "./helpers.js";

let db: Db;
let url: string;
let w: ReturnType<typeof makeWorld>;
beforeAll(async () => {
  ({ db, url } = await startPg());
}, 120000);
afterAll(async () => {
  await db.end();
  await stopPg();
});
beforeEach(async () => {
  await resetDb(db);
  w = makeWorld(db, url);
});

describe("sign-up with an email code", () => {
  const start = async (email = "ada@test.ng") => {
    const c = new w.Client();
    const r = await c.req("POST", "/api/v1/auth/signup", { name: "Ada", email, password: "correct-horse-battery" });
    return { c, ticket: r.json.ticket as string, status: r.status, email };
  };
  it("the right code creates one user and a session", async () => {
    const { c, ticket } = await start();
    expect((await db.query("select 1 from users")).rowCount).toBe(0);
    const v = await c.req("POST", "/api/v1/auth/verify", { ticket, code: w.mailer.codeFor("ada@test.ng") });
    expect(v.status).toBe(201);
    expect(v.headers.get("set-cookie")).toMatch(/__Host-session=.*HttpOnly.*Secure.*SameSite=Lax/i);
    expect((await c.req("GET", "/api/v1/users/me")).json.user.email).toBe("ada@test.ng");
    expect((await db.query("select 1 from users")).rowCount).toBe(1);
  });
  it("a wrong code is refused and creates nobody", async () => {
    const { c, ticket } = await start();
    const code = w.mailer.codeFor("ada@test.ng");
    expect((await c.req("POST", "/api/v1/auth/verify", { ticket, code: code === "111111" ? "222222" : "111111" })).status).toBe(422);
    expect((await db.query("select 1 from users")).rowCount).toBe(0);
  });
  it("an expired code is refused", async () => {
    const { c, ticket } = await start();
    const code = w.mailer.codeFor("ada@test.ng");
    const real = w.kv.now;
    w.kv.now = () => real() + 601_000;
    expect((await c.req("POST", "/api/v1/auth/verify", { ticket, code })).status).toBe(422);
  });
  it("five wrong tries burn the ticket, even for the right code after", async () => {
    const { c, ticket } = await start();
    const code = w.mailer.codeFor("ada@test.ng");
    const bad = code === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i++) await c.req("POST", "/api/v1/auth/verify", { ticket, code: bad });
    expect((await c.req("POST", "/api/v1/auth/verify", { ticket, code })).status).toBe(422);
  });
  it("the code is stored hashed", async () => {
    await start();
    const code = w.mailer.codeFor("ada@test.ng");
    expect([...w.kv.m.values()].some((x) => x.v.includes(code))).toBe(false);
  });
  it("an existing email gets the same answer and no second account", async () => {
    const a = await new w.Client().signup("Ada", "dup@test.ng");
    expect(a.id).toBeTruthy();
    const { status, ticket } = await start("dup@test.ng");
    expect(status).toBe(201);
    expect(ticket).toBeTruthy();
    expect((await db.query("select 1 from users where email='dup@test.ng'")).rowCount).toBe(1);
  });
  it("sign-up is rate limited per email", async () => {
    let last = 0;
    for (let i = 0; i < 6; i++) last = (await start("limit@test.ng")).status;
    expect(last).toBe(429);
  });
  it("refuses another site's origin", async () => {
    const c = new w.Client();
    const r = await c.req("POST", "/api/v1/auth/signup", { name: "A", email: "a@test.ng", password: "correct-horse-battery" }, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
  });
});

describe("sign-in and sessions", () => {
  const P = "correct-horse-battery";
  it("signs in, reads me, signs out; after sign-out it answers 401", async () => {
    const a = await new w.Client().signup("Ada", "ada@test.ng", P);
    const c = new w.Client();
    expect((await c.req("POST", "/api/v1/auth/signin", { email: "ADA@test.ng", password: P })).status).toBe(200);
    await c.refreshMe();
    expect(c.id).toBe(a.id);
    const old = c.cookie;
    expect((await c.req("POST", "/api/v1/auth/signout")).status).toBe(200);
    c.cookie = old;
    expect((await c.req("GET", "/api/v1/users/me")).status).toBe(401);
  });
  it("only the token's hash is stored", async () => {
    const a = await new w.Client().signup("Ada");
    const token = a.cookie.split("=")[1]!;
    expect((await db.query("select 1 from sessions where token_hash=$1", [token])).rowCount).toBe(0);
    expect((await db.query("select 1 from sessions")).rowCount).toBe(1);
  });
  it("a wrong password is refused; the 6th try is rate limited", async () => {
    await new w.Client().signup("Ada", "ada@test.ng", P);
    const c = new w.Client();
    for (let i = 0; i < 5; i++) expect((await c.req("POST", "/api/v1/auth/signin", { email: "ada@test.ng", password: "wrong-password" })).status).toBe(401);
    expect((await c.req("POST", "/api/v1/auth/signin", { email: "ada@test.ng", password: "wrong-password" })).status).toBe(429);
  });
  it("an expired session answers 401", async () => {
    const a = await new w.Client().signup("Ada");
    await db.query("update sessions set expires_at=now()-interval '1 minute'");
    expect((await a.req("GET", "/api/v1/users/me")).status).toBe(401);
  });
  it("a write without the CSRF header is refused", async () => {
    const a = await new w.Client().signup("Ada");
    a.csrf = "";
    const r = await a.req("POST", "/api/v1/circles", { name: "X", contributionMinor: 100, frequency: "weekly", maxMembers: 2, startsOn: w.today });
    expect(r.status).toBe(403);
  });
});

describe("circles", () => {
  const form = () => ({ name: "Office", contributionMinor: 1_000_000, frequency: "monthly", maxMembers: 3, startsOn: w.today });
  it("the database itself refuses invalid rows", async () => {
    const a = await new w.Client().signup("Ada");
    await expect(db.query("insert into circles(owner_id,name,contribution_minor,frequency,max_members,starts_on) values ($1,'x',0,'monthly',2,now())", [a.id])).rejects.toThrow();
    const c = await a.req("POST", "/api/v1/circles", form());
    await expect(db.query("insert into memberships(circle_id,user_id,payout_position) values ($1,$2,9)", [c.json.id, a.id])).rejects.toThrow();
  });
  it("validates input with clear messages", async () => {
    const a = await new w.Client().signup("Ada");
    const r = await a.req("POST", "/api/v1/circles", { ...form(), contributionMinor: -5 });
    expect(r.status).toBe(422);
    expect(r.json.error.fields[0].path).toBe("contributionMinor");
  });
  it("a non-member gets 404 and cannot read the statement", async () => {
    const a = await new w.Client().signup("Ada");
    const b = await new w.Client().signup("Bola");
    const { json } = await a.req("POST", "/api/v1/circles", form());
    expect((await b.req("GET", `/api/v1/circles/${json.id}`)).status).toBe(404);
    expect((await b.req("GET", `/api/v1/circles/${json.id}/statement`)).status).toBe(404);
    expect((await b.req("POST", `/api/v1/circles/${json.id}/start`)).status).toBe(404);
  });
  it("invite link: a member joins, cannot join twice, and a joiner past the limit is refused", async () => {
    const a = await new w.Client().signup("Ada");
    const { json } = await a.req("POST", "/api/v1/circles", { ...form(), maxMembers: 2 });
    const inv = await a.req("POST", `/api/v1/circles/${json.id}/invites`);
    const b = await new w.Client().signup("Bola");
    const c = await new w.Client().signup("Chi");
    expect((await b.req("POST", `/api/v1/invites/${inv.json.token}/accept`)).status).toBe(201);
    expect((await b.req("POST", `/api/v1/invites/${inv.json.token}/accept`)).status).toBe(409);
    expect((await c.req("POST", `/api/v1/invites/${inv.json.token}/accept`)).status).toBe(422);
  });
  it("a tampered invite is refused", async () => {
    const a = await new w.Client().signup("Ada");
    const { json } = await a.req("POST", "/api/v1/circles", form());
    const inv = await a.req("POST", `/api/v1/circles/${json.id}/invites`);
    const b = await new w.Client().signup("Bola");
    expect((await b.req("POST", `/api/v1/invites/${inv.json.token}x/accept`)).status).toBe(404);
  });
  it("two people racing for the last place: one gets in", async () => {
    const a = await new w.Client().signup("Ada");
    const { json } = await a.req("POST", "/api/v1/circles", { ...form(), maxMembers: 2 });
    const inv = await a.req("POST", `/api/v1/circles/${json.id}/invites`);
    const b = await new w.Client().signup("Bola");
    const c = await new w.Client().signup("Chi");
    const out = await Promise.all([b, c].map((u) => u.req("POST", `/api/v1/invites/${inv.json.token}/accept`)));
    expect(out.map((r) => r.status).sort()).toEqual([201, 422]);
  });
  it("only the owner sets the order; a member cannot, and it is fixed after the start", async () => {
    const { members, owner, circleId } = await w.runningCircle(2);
    const ids = [members[1]!.id, members[0]!.id];
    expect((await members[1]!.req("PUT", `/api/v1/circles/${circleId}/order`, { userIds: ids })).status).toBe(403);
    expect((await owner.req("PUT", `/api/v1/circles/${circleId}/order`, { userIds: ids })).status).toBe(422);
  });
  it("the owner can swap positions before the start", async () => {
    const a = await new w.Client().signup("Ada");
    const { json } = await a.req("POST", "/api/v1/circles", form());
    const inv = await a.req("POST", `/api/v1/circles/${json.id}/invites`);
    const b = await new w.Client().signup("Bola");
    await b.req("POST", `/api/v1/invites/${inv.json.token}/accept`);
    expect((await a.req("PUT", `/api/v1/circles/${json.id}/order`, { userIds: [b.id, a.id] })).status).toBe(200);
    await a.req("POST", `/api/v1/circles/${json.id}/start`);
    expect((await a.req("GET", `/api/v1/circles/${json.id}`)).json.current.recipient_id).toBe(b.id);
  });
});
