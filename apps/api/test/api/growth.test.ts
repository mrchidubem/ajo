import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { isPushAddress } from "../../src/modules/notifications/service.js";
import { AGREED, daysFromNow, makeWorld, PASSWORD, type World } from "../harness/world.js";

let w: World;
beforeEach(async () => {
  w = await makeWorld();
});
type Client = InstanceType<World["Client"]>;

const circleBody = (over: object = {}) => ({
  name: "Office circle",
  contributionMinor: 1_000_000,
  frequency: "monthly",
  maxMembers: 4,
  startsOn: daysFromNow(10),
  holdbackPct: 0,
  ...over,
});
async function forming(owner: Client, over: object = {}) {
  const c = await owner.req("POST", "/api/v1/circles", circleBody(over));
  expect(c.status).toBe(201);
  const invite = await owner.req("POST", `/api/v1/circles/${c.json.id}/invites`);
  return { id: c.json.id as string, token: invite.json.token as string };
}
const join = (m: Client, token: string) => m.req("POST", `/api/v1/invites/${token}/accept`, AGREED);

async function codeFor(address: string, name?: string) {
  const s = await new w.Client().req("POST", "/api/v1/auth/code", { email: address, ...(name ? { name } : {}) });
  expect(s.status).toBe(201);
  return { ticketId: s.json.ticketId as string, code: w.email.lastCodeFor(address) };
}

describe("signing up with a code", () => {
  it("makes an account with no password at all", async () => {
    const m = await new w.Client().signUpWithCode("Ada Obi", "ada@ajo.test");
    const me = await m.req("GET", "/api/v1/users/me");
    expect(me.json.user.name).toBe("Ada Obi");
    expect(me.json.user.hasPassword).toBe(false);
    expect(await w.count("select count(*) as n from users where password_hash is null")).toBe(1);
  });

  it("asks for a name only when it has none, and keeps the code good for that one more step", async () => {
    const t = await codeFor("new@ajo.test");
    const c = new w.Client();
    const first = await c.req("POST", "/api/v1/auth/code/verify", t);
    expect(first.json).toEqual({ needName: true });
    expect(await w.count("select count(*) as n from users")).toBe(0);
    const second = await c.req("POST", "/api/v1/auth/code/verify", { ...t, name: "Bola" });
    expect(second.json).toEqual({ twoStep: false, created: true });
    await c.refreshMe();
    expect(c.name).toBe("Bola");
  });

  it("keeps the language they were already reading in", async () => {
    const t = await codeFor("pg@ajo.test", "Tobi");
    const c = new w.Client();
    await c.req("POST", "/api/v1/auth/code/verify", { ...t, language: "pg" });
    expect((await c.refreshMe()).user.language).toBe("pg");
  });

  it("a code signs an existing person in, and works only once", async () => {
    const m = await new w.Client().signUp("Ada");
    const t = await codeFor(m.email);
    const c = new w.Client();
    expect((await c.req("POST", "/api/v1/auth/code/verify", t)).json).toEqual({ twoStep: false, created: false });
    await c.refreshMe();
    expect(c.id).toBe(m.id);
    expect((await new w.Client().req("POST", "/api/v1/auth/code/verify", t)).status).toBe(422);
  });

  it("a code doesn't get past two-step sign-in", async () => {
    const m = await new w.Client().signUp("Ada");
    await w.db.query("update users set totp_enabled_at=now() where id=$1", [m.id]);
    const c = new w.Client();
    const r = await c.req("POST", "/api/v1/auth/code/verify", await codeFor(m.email));
    expect(r.json.twoStep).toBe(true);
    expect(c.cookie).toBe("");
  });

  it("an account with no password can't be signed into with one", async () => {
    const m = await new w.Client().signUpWithCode("Ada", "ada@ajo.test");
    const r = await new w.Client().req("POST", "/api/v1/auth/signin", {
      email: m.email,
      password: "anything at all here",
    });
    expect(r.status).toBe(401);
    expect(r.json.code).toBe("BAD_CREDENTIALS");
  });
});

describe("proving it's you, with no password", () => {
  const code = (m: Client) => w.email.lastCodeFor(m.email);

  it("a first password needs an emailed code, then works", async () => {
    const m = await new w.Client().signUpWithCode("Ada", "ada@ajo.test");
    const noCode = await m.req("POST", "/api/v1/users/me/password", { current: "123456", next: PASSWORD });
    expect(noCode.json.code).toBe("BAD_CODE");
    expect((await m.req("POST", "/api/v1/users/me/confirm-code")).status).toBe(200);
    const set = await m.req("POST", "/api/v1/users/me/password", { current: code(m), next: PASSWORD });
    expect(set.status).toBe(200);
    expect((await m.refreshMe()).user.hasPassword).toBe(true);
    expect((await new w.Client().signIn(m.email)).status).toBe(200);
  });

  it("five wrong tries burn the code, even for the right one after", async () => {
    const m = await new w.Client().signUpWithCode("Ada", "ada@ajo.test");
    await m.req("POST", "/api/v1/users/me/confirm-code");
    const right = code(m);
    const wrong = right === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await m.req("POST", "/api/v1/users/me/delete", { password: wrong });
    const late = await m.req("POST", "/api/v1/users/me/delete", { password: right });
    expect(late.json.code).toBe("BAD_CODE");
    expect((await m.refreshMe()).user.name).toBe("Ada");
  });

  it("a code works once", async () => {
    const m = await new w.Client().signUpWithCode("Ada", "ada@ajo.test");
    await m.req("POST", "/api/v1/users/me/confirm-code");
    const right = code(m);
    expect((await m.req("POST", "/api/v1/users/me/password", { current: right, next: PASSWORD })).status).toBe(200);
    const b = await new w.Client().signUpWithCode("Bola", "bola@ajo.test");
    await b.req("POST", "/api/v1/users/me/confirm-code");
    const hers = code(b);
    expect((await b.req("POST", "/api/v1/users/me/delete", { password: code(m) })).json.code).toBe("BAD_CODE");
    expect((await b.req("POST", "/api/v1/users/me/delete", { password: hers })).status).toBe(200);
    expect((await b.req("POST", "/api/v1/users/me/delete", { password: hers })).status).toBe(401);
  });

  it("deleting the account takes the code too", async () => {
    const m = await new w.Client().signUpWithCode("Ada", "ada@ajo.test");
    const refused = await m.req("POST", "/api/v1/users/me/delete", { password: "000000" });
    expect(refused.status).toBe(422);
    await m.req("POST", "/api/v1/users/me/confirm-code");
    const r = await m.req("POST", "/api/v1/users/me/delete", { password: code(m) });
    expect(r.status).toBe(200);
  });

  it("someone with a password still uses their password", async () => {
    const m = await new w.Client().signUp("Ada");
    await m.req("POST", "/api/v1/users/me/confirm-code");
    const r = await m.req("POST", "/api/v1/users/me/password", { current: code(m), next: `${PASSWORD} two` });
    expect(r.json.code).toBe("WRONG_PASSWORD");
  });
});

describe("Google", () => {
  /** Follows the two redirects as a browser would, keeping the state cookie between them. */
  async function viaGoogle(next = "/", cookieState?: string) {
    const c = new w.Client();
    const start = await w.app.request(`/api/v1/auth/google?next=${encodeURIComponent(next)}`);
    expect(start.status).toBe(302);
    const location = start.headers.get("location")!;
    const state = new URL(location).searchParams.get("state")!;
    const cookie = start.headers.get("set-cookie")!.split(";")[0]!;
    const back = await w.app.request(`/api/v1/auth/google/callback?state=${state}&code=abc`, {
      headers: { cookie: cookieState ?? cookie },
    });
    const session = back.headers
      .getSetCookie()
      .find((x) => x.startsWith("__Host-session=") && !x.startsWith("__Host-session=;"));
    if (session) c.cookie = session.split(";")[0]!;
    return { c, back, location, to: back.headers.get("location") ?? "" };
  }

  it("is switched off until it has its keys, and says so", async () => {
    w.google.available = false;
    expect((await new w.Client().req("GET", "/api/v1/auth/options")).json).toEqual({ google: false });
    expect((await new w.Client().req("GET", "/api/v1/auth/google")).status).toBe(503);
  });

  it("starts an account for a new person, and returns them to where they were going", async () => {
    const { c, to, location } = await viaGoogle("/invites/abc?join=1");
    expect(location).toContain("code_challenge=");
    expect(to).toBe(`${w.cfg.APP_URL}/invites/abc?join=1`);
    const me = await c.refreshMe();
    expect(me.user.email).toBe("g@ajo.test");
    expect(me.user.name).toBe("Gabi Google");
    expect(me.user.hasPassword).toBe(false);
  });

  it("the second time, it is the same account", async () => {
    await viaGoogle();
    const { c } = await viaGoogle();
    await c.refreshMe();
    expect(await w.count("select count(*) as n from users")).toBe(1);
    expect(c.email).toBe("g@ajo.test");
  });

  it("joins an account with the same verified address", async () => {
    const m = await new w.Client().signUp("Ada", "g@ajo.test");
    const { c } = await viaGoogle();
    await c.refreshMe();
    expect(c.id).toBe(m.id);
    expect(c.name).toBe("Ada");
  });

  it("an unverified address joins nothing and starts nothing", async () => {
    await new w.Client().signUp("Ada", "g@ajo.test");
    w.google.profile = { ...w.google.profile, emailVerified: false };
    const { to, back } = await viaGoogle();
    expect(to).toContain("/signin?failed=google");
    expect(back.headers.getSetCookie().some((x) => x.startsWith("__Host-session=") && !x.includes("Max-Age=0"))).toBe(
      false,
    );
    expect(await w.one("select google_sub from users where email='g@ajo.test'")).toEqual({ google_sub: null });
  });

  it("a callback this browser didn't start is refused", async () => {
    const { to } = await viaGoogle("/", "__Host-google=somebody-elses-state");
    expect(to).toContain("/signin?failed=google");
    expect(await w.count("select count(*) as n from users")).toBe(0);
    expect(w.google.asked).toEqual([]);
  });

  it("a state works once, and a link can't send you off the site", async () => {
    const { to } = await viaGoogle("https://evil.test/x");
    expect(to).toBe(`${w.cfg.APP_URL}/?signed-in=1`);
    const start = await w.app.request("/api/v1/auth/google?next=//evil.test");
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const cookie = start.headers.get("set-cookie")!.split(";")[0]!;
    const url = `/api/v1/auth/google/callback?state=${state}&code=abc`;
    expect((await w.app.request(url, { headers: { cookie } })).headers.get("location")).toBe(
      `${w.cfg.APP_URL}/?signed-in=1`,
    );
    expect((await w.app.request(url, { headers: { cookie } })).headers.get("location")).toContain("failed=google");
  });

  it("a two-step account goes on to its second step, with no session yet", async () => {
    const m = await new w.Client().signUp("Ada", "g@ajo.test");
    await w.db.query("update users set totp_enabled_at=now() where id=$1", [m.id]);
    const { c, to } = await viaGoogle("/circles");
    expect(to).toContain("/signin?ticket=");
    expect(to).toContain("next=%2Fcircles");
    expect(c.cookie).toBe("");
  });

  it("Google being down is a message, not a crash", async () => {
    w.google.down = true;
    const { to } = await viaGoogle();
    expect(to).toContain("/signin?failed=google");
  });
});

describe("phone notifications", () => {
  const phone = (n = 1) => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/${n}`,
    p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    auth: "tBHItJI5svbpez7KI4CCXg",
  });

  it("only ever posts to the phone makers' push services", () => {
    for (const good of [
      "https://fcm.googleapis.com/fcm/send/x",
      "https://web.push.apple.com/x",
      "https://updates.push.services.mozilla.com/x",
      "https://wns2-par02p.notify.windows.com/x",
    ]) {
      expect(isPushAddress(good), good).toBe(true);
    }
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/x",
      "https://fcm.googleapis.com.evil.test/x",
      "https://evilpush.apple.com/x",
      "not a url",
    ]) {
      expect(isPushAddress(bad), bad).toBe(false);
    }
  });

  it("refuses an address that isn't a push service", async () => {
    const m = await new w.Client().signUp("Ada");
    const r = await m.req("POST", "/api/v1/me/push", { ...phone(), endpoint: "https://169.254.169.254/x" });
    expect(r.status).toBe(422);
    expect(await w.count("select count(*) as n from push_subscriptions")).toBe(0);
  });

  it("is hidden until it has keys", async () => {
    w.push.available = false;
    w.push.publicKey = null;
    const m = await new w.Client().signUp("Ada");
    expect((await m.req("GET", "/api/v1/me/push")).json).toEqual({ publicKey: null });
    expect((await m.req("POST", "/api/v1/me/push", phone())).status).toBe(503);
  });

  it("news that emails someone also reaches their phone, with a link to the right place", async () => {
    const owner = await new w.Client().signUp("Ada");
    await owner.req("POST", "/api/v1/me/push", phone());
    const { id, token } = await forming(owner);
    const friend = await new w.Client().signUp("Bola");
    await join(friend, token);
    await w.drain();
    expect(w.push.sent).toHaveLength(1);
    expect(w.push.sent[0]!.message.body).toContain("Bola");
    expect(w.push.sent[0]!.message.url).toContain(`/circles/${id}`);
    expect(w.email.to(owner.email).some((m) => m.subject.includes("Bola"))).toBe(true);
  });

  it("a code or a security notice never goes to a phone", async () => {
    const m = await new w.Client().signUp("Ada");
    await m.req("POST", "/api/v1/me/push", phone());
    await m.req("POST", "/api/v1/users/me/password", { current: PASSWORD, next: `${PASSWORD} again` });
    await new w.Client().req("POST", "/api/v1/auth/code", { email: m.email });
    await w.drain();
    expect(w.push.sent).toEqual([]);
  });

  it("a phone that is gone is forgotten; a failing push service doesn't stop the email", async () => {
    const owner = await new w.Client().signUp("Ada");
    await owner.req("POST", "/api/v1/me/push", phone(1));
    await owner.req("POST", "/api/v1/me/push", phone(2));
    const { token } = await forming(owner);
    w.push.gone.add(phone(1).endpoint);
    await join(await new w.Client().signUp("Bola"), token);
    await w.drain();
    expect(w.push.sent.map((p) => p.endpoint)).toEqual([phone(2).endpoint]);
    expect(await w.count("select count(*) as n from push_subscriptions")).toBe(1);

    w.push.down = true;
    const before = w.email.to(owner.email).length;
    await join(await new w.Client().signUp("Chi"), token);
    await w.drain();
    expect(w.email.to(owner.email).length).toBe(before + 1);
  });

  it("switching off stops it, and only for your own phone", async () => {
    const a = await new w.Client().signUp("Ada");
    const b = await new w.Client().signUp("Bola");
    await a.req("POST", "/api/v1/me/push", phone());
    await b.req("POST", "/api/v1/me/push/off", { endpoint: phone().endpoint });
    expect(await w.count("select count(*) as n from push_subscriptions")).toBe(1);
    await a.req("POST", "/api/v1/me/push/off", { endpoint: phone().endpoint });
    expect(await w.count("select count(*) as n from push_subscriptions")).toBe(0);
  });

  it("a phone belongs to whoever last signed in on it", async () => {
    const a = await new w.Client().signUp("Ada");
    const b = await new w.Client().signUp("Bola");
    await a.req("POST", "/api/v1/me/push", phone());
    await b.req("POST", "/api/v1/me/push", phone());
    expect(await w.one("select user_id from push_subscriptions")).toEqual({ user_id: b.id });
  });
});

describe("the wall", () => {
  async function circle() {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner);
    const friend = await new w.Client().signUp("Bola");
    await join(friend, token);
    await w.drain();
    return { owner, friend, id };
  }

  it("everyone in the circle sees a post, and it stays out of private messages", async () => {
    const { owner, friend, id } = await circle();
    expect((await friend.req("POST", `/api/v1/circles/${id}/wall`, { body: "  Hello all  " })).status).toBe(201);
    const seen = await owner.req("GET", `/api/v1/circles/${id}/wall`);
    expect(seen.json.posts).toHaveLength(1);
    expect(seen.json.posts[0]).toMatchObject({ fromName: "Bola", body: "Hello all", mine: false, canRemove: true });
    expect((await owner.req("GET", `/api/v1/circles/${id}/messages`)).json.messages).toEqual([]);
  });

  it("nobody outside can read it or write on it, and it never says the circle exists", async () => {
    const { friend, id } = await circle();
    await friend.req("POST", `/api/v1/circles/${id}/wall`, { body: "Hi" });
    const stranger = await new w.Client().signUp("Nosy");
    expect((await stranger.req("GET", `/api/v1/circles/${id}/wall`)).status).toBe(404);
    expect((await stranger.req("POST", `/api/v1/circles/${id}/wall`, { body: "Hi" })).status).toBe(404);
  });

  it("an empty post is refused", async () => {
    const { friend, id } = await circle();
    expect((await friend.req("POST", `/api/v1/circles/${id}/wall`, { body: "   " })).status).toBe(422);
  });

  it("tells phones and the bell, but sends nobody an email per post", async () => {
    const { owner, friend, id } = await circle();
    await owner.req("POST", "/api/v1/me/push", {
      endpoint: "https://fcm.googleapis.com/fcm/send/owner",
      p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
      auth: "tBHItJI5svbpez7KI4CCXg",
    });
    const before = w.email.sent.length;
    await friend.req("POST", `/api/v1/circles/${id}/wall`, { body: "Pay by Friday please" });
    await w.drain();
    expect(w.email.sent.length).toBe(before);
    expect(w.push.sent).toHaveLength(1);
    expect(w.push.sent[0]!.message.title).toContain("Bola");
    expect(w.push.sent[0]!.message.url).toContain("/messages");
    const bell = await owner.req("GET", "/api/v1/me/activity");
    expect(bell.json.rows.find((r: { kind: string }) => r.kind === "wall")).toMatchObject({
      who: "Bola",
      circleId: id,
    });
    // and not in the writer's own bell
    const mine = await friend.req("GET", "/api/v1/me/activity");
    expect(mine.json.rows.some((r: { kind: string }) => r.kind === "wall")).toBe(false);
  });

  it("someone who turned messages off isn't alerted about the wall", async () => {
    const { owner, friend, id } = await circle();
    await owner.req("POST", "/api/v1/me/push", {
      endpoint: "https://fcm.googleapis.com/fcm/send/owner",
      p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
      auth: "tBHItJI5svbpez7KI4CCXg",
    });
    await owner.req("PUT", "/api/v1/users/me/notifications", {
      reminders: true,
      receipts: true,
      payouts: true,
      joins: true,
      messages: false,
    });
    await friend.req("POST", `/api/v1/circles/${id}/wall`, { body: "Quiet please" });
    await w.drain();
    expect(w.push.sent).toEqual([]);
  });

  it("you can take down your own post; the owner can take down any; nobody else can", async () => {
    const { owner, friend, id } = await circle();
    const third = await new w.Client().signUp("Chi");
    const { token } = (await owner.req("POST", `/api/v1/circles/${id}/invites`)).json;
    await join(third, token);
    await friend.req("POST", `/api/v1/circles/${id}/wall`, { body: "One" });
    const postId = (await friend.req("GET", `/api/v1/circles/${id}/wall`)).json.posts[0].id as string;
    expect((await third.req("POST", `/api/v1/circles/${id}/wall/${postId}/remove`)).status).toBe(403);
    expect((await friend.req("POST", `/api/v1/circles/${id}/wall/${postId}/remove`)).status).toBe(200);
    await friend.req("POST", `/api/v1/circles/${id}/wall`, { body: "Two" });
    const second = (await friend.req("GET", `/api/v1/circles/${id}/wall`)).json.posts[0].id as string;
    expect((await owner.req("POST", `/api/v1/circles/${id}/wall/${second}/remove`)).status).toBe(200);
    expect((await owner.req("GET", `/api/v1/circles/${id}/wall`)).json.posts).toEqual([]);
    expect(await w.auditCount("wall.removed")).toBe(2);
  });
});

describe("a polite reminder", () => {
  async function due(days = 2) {
    const r = await w.runningCircle(3);
    await w.db.query("update cycles set due_on=$2 where id=$1", [r.cycleId, daysFromNow(days)]);
    return { ...r, a: r.members[0]!, b: r.members[1]!, c: r.members[2]! };
  }
  const nudge = (from: Client, id: string, to: Client) =>
    from.req("POST", `/api/v1/circles/${id}/nudge`, { userId: to.id });

  it("reaches the person, by name, and only them", async () => {
    const { a, b, c, circleId } = await due();
    expect((await nudge(a, circleId, b)).status).toBe(201);
    await w.drain();
    const mail = w.email.to(b.email).filter((m) => m.subject.includes("waiting on your"));
    expect(mail).toHaveLength(1);
    expect(mail[0]!.subject).toContain(a.name);
    const bell = await b.req("GET", "/api/v1/me/activity");
    expect(bell.json.rows.find((r: { kind: string }) => r.kind === "nudge")).toMatchObject({ who: a.name });
    const others = await c.req("GET", "/api/v1/me/activity");
    expect(others.json.rows.some((r: { kind: string }) => r.kind === "nudge")).toBe(false);
  });

  it("shows up as done for the sender, and can't be sent twice", async () => {
    const { a, b, circleId } = await due();
    await nudge(a, circleId, b);
    const again = await nudge(a, circleId, b);
    expect(again.status).toBe(409);
    expect(again.json.code).toBe("ALREADY_REMINDED");
    const d = await a.req("GET", `/api/v1/circles/${circleId}`);
    expect(d.json.members.find((m: { userId: string }) => m.userId === b.id).remindedByMe).toBe(true);
    const seenByOther = await b.req("GET", `/api/v1/circles/${circleId}`);
    expect(seenByOther.json.members.every((m: { remindedByMe: boolean }) => !m.remindedByMe)).toBe(true);
  });

  it("two people reminding someone on one day is one message", async () => {
    const { a, b, c, circleId } = await due();
    await nudge(a, circleId, b);
    expect((await nudge(c, circleId, b)).status).toBe(201);
    await w.drain();
    expect(w.email.to(b.email).filter((m) => m.subject.includes("waiting on your"))).toHaveLength(1);
  });

  it("not too early, not at someone who has paid, not at yourself, and not from outside", async () => {
    const { a, b, circleId, cycleId } = await due(8);
    const early = await nudge(a, circleId, b);
    expect(early.json.code).toBe("TOO_EARLY");
    await w.db.query("update cycles set due_on=$2 where id=$1", [cycleId, daysFromNow(1)]);
    expect((await nudge(a, circleId, a)).status).toBe(422);
    await w.pay(b, cycleId);
    expect((await nudge(a, circleId, b)).json.code).toBe("ALREADY_DONE");
    const stranger = await new w.Client().signUp("Nosy");
    expect((await nudge(stranger, circleId, b)).status).toBe(404);
    expect((await a.req("POST", `/api/v1/circles/${circleId}/nudge`, { userId: stranger.id })).status).toBe(422);
  });

  it("someone who turned reminders off isn't emailed", async () => {
    const { a, b, circleId } = await due();
    await b.req("PUT", "/api/v1/users/me/notifications", {
      reminders: false,
      receipts: true,
      payouts: true,
      joins: true,
    });
    expect((await nudge(a, circleId, b)).status).toBe(201);
    await w.drain();
    expect(w.email.to(b.email).some((m) => m.subject.includes("waiting on your"))).toBe(false);
  });

  it("a circle that hasn't started has nothing to remind about", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner);
    const friend = await new w.Client().signUp("Bola");
    await join(friend, token);
    expect((await nudge(owner, id, friend)).json.code).toBe("CYCLE_CLOSED");
  });
});

describe("choosing your turn", () => {
  const pick = (m: Client, id: string, position: number) => m.req("POST", `/api/v1/circles/${id}/turn`, { position });
  const turns = async (m: Client, id: string) =>
    (await m.req("GET", `/api/v1/circles/${id}`)).json.members.map((x: { name: string; position: number }) => [
      x.name,
      x.position,
    ]);

  it("is off unless the owner chooses it", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id } = await forming(owner);
    expect((await pick(owner, id, 2)).json.code).toBe("OWNER_SETS_ORDER");
  });

  it("each member takes an open turn; a taken one is refused; a joiner gets the first free", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner, { turnMode: "choose" });
    const b = await new w.Client().signUp("Bola");
    await join(b, token);
    expect((await pick(b, id, 4)).status).toBe(200);
    expect((await pick(owner, id, 4)).json.code).toBe("TURN_TAKEN");
    expect((await pick(owner, id, 3)).status).toBe(200);
    const c = await new w.Client().signUp("Chi");
    await join(c, token);
    expect(await turns(owner, id)).toEqual([
      ["Chi", 1],
      ["Ada", 3],
      ["Bola", 4],
    ]);
  });

  it("two people can't both get the same turn", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner, { turnMode: "choose" });
    const b = await new w.Client().signUp("Bola");
    await join(b, token);
    await w.warmPool();
    const answers = await Promise.all([pick(owner, id, 3), pick(b, id, 3)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
  });

  it("a turn past the end of the circle is refused", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id } = await forming(owner, { turnMode: "choose", maxMembers: 3 });
    expect((await pick(owner, id, 4)).json.code).toBe("BAD_ORDER");
  });

  it("the owner can't reorder people who chose, by hand or by record", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner, { turnMode: "choose" });
    const b = await new w.Client().signUp("Bola");
    await join(b, token);
    expect((await owner.req("PUT", `/api/v1/circles/${id}/order`, { userIds: [b.id, owner.id] })).json.code).toBe(
      "MEMBERS_CHOOSE",
    );
    expect((await owner.req("POST", `/api/v1/circles/${id}/order/by-record`)).json.code).toBe("MEMBERS_CHOOSE");
  });

  it("only the owner switches it, and leaving doesn't move anyone else's turn", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner);
    const b = await new w.Client().signUp("Bola");
    await join(b, token);
    expect((await b.req("PUT", `/api/v1/circles/${id}/turn-mode`, { mode: "choose" })).status).toBe(403);
    expect((await owner.req("PUT", `/api/v1/circles/${id}/turn-mode`, { mode: "choose" })).status).toBe(200);
    const c = await new w.Client().signUp("Chi");
    await join(c, token);
    await pick(c, id, 4);
    await b.req("POST", `/api/v1/circles/${id}/leave`);
    expect(await turns(owner, id)).toEqual([
      ["Ada", 1],
      ["Chi", 4],
    ]);
  });

  it("at the start, the gaps close: turns become the cycles, in the order chosen", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner, { turnMode: "choose", maxMembers: 5 });
    const b = await new w.Client().signUp("Bola");
    await join(b, token);
    await pick(owner, id, 5);
    await pick(b, id, 2);
    expect((await owner.req("POST", `/api/v1/circles/${id}/start`)).status).toBe(200);
    const d = await owner.req("GET", `/api/v1/circles/${id}`);
    expect(d.json.cycles.map((y: { recipientName: string; number: number }) => [y.recipientName, y.number])).toEqual([
      ["Bola", 1],
      ["Ada", 2],
    ]);
    expect(await turns(owner, id)).toEqual([
      ["Bola", 1],
      ["Ada", 2],
    ]);
    expect((await pick(b, id, 2)).json.code).toBe("ALREADY_STARTED");
  });
});

describe("running it again", () => {
  async function finished() {
    const r = await w.runningCircle(2);
    await w.db.query("update circles set status='finished' where id=$1", [r.circleId]);
    return { ...r, a: r.members[0]!, b: r.members[1]! };
  }
  const again = (m: Client, id: string, startsOn = daysFromNow(5)) =>
    m.req("POST", `/api/v1/circles/${id}/again`, { startsOn });

  it("only a finished circle, only by whoever runs it", async () => {
    const r = await w.runningCircle(2);
    expect((await again(r.owner, r.circleId)).json.code).toBe("NOT_FINISHED");
    await w.db.query("update circles set status='finished' where id=$1", [r.circleId]);
    expect((await again(r.members[1]!, r.circleId)).status).toBe(403);
    const stranger = await new w.Client().signUp("Nosy");
    expect((await again(stranger, r.circleId)).status).toBe(404);
    expect((await again(r.owner, r.circleId, daysFromNow(-1))).json.code).toBe("START_DATE_PAST");
  });

  it("the new round has the same rules, the owner in it, and nobody signed up without saying so", async () => {
    const { a, b, circleId } = await finished();
    await w.db.query("update circles set grace_days=5 where id=$1", [circleId]);
    const r = await again(a, circleId);
    expect(r.status).toBe(201);
    const d = await a.req("GET", `/api/v1/circles/${r.json.id}`);
    expect(d.json.circle).toMatchObject({
      status: "forming",
      name: "Office circle",
      graceDays: 5,
      againOf: circleId,
      startsOn: daysFromNow(5),
    });
    expect(d.json.members).toHaveLength(1);
    expect((await b.req("GET", `/api/v1/circles/${r.json.id}`)).status).toBe(404);
  });

  it("everyone from last time hears about it, and can join with one tap", async () => {
    const { a, b, circleId } = await finished();
    const r = await again(a, circleId);
    await w.drain();
    const mail = w.email.to(b.email).find((m) => m.subject.includes("again"))!;
    expect(mail.subject).toContain(a.name);
    const token = /\/invites\/(\S+)/.exec(mail.text)![1]!;
    const bell = await b.req("GET", "/api/v1/me/activity");
    expect(bell.json.rows.find((x: { kind: string }) => x.kind === "again")).toMatchObject({
      who: a.name,
      circleId,
    });
    const view = await b.req("GET", `/api/v1/circles/${circleId}`);
    expect(view.json.again).toMatchObject({ circleId: r.json.id, joined: false, status: "forming", ownerName: a.name });
    expect((await join(b, view.json.again.inviteToken)).status).toBe(200);
    expect((await join(new w.Client(), token)).status).toBe(401);
    const after = await b.req("GET", `/api/v1/circles/${circleId}`);
    expect(after.json.again.joined).toBe(true);
  });

  it("asking twice gives the same round", async () => {
    const { a, circleId } = await finished();
    const one = await again(a, circleId);
    const two = await again(a, circleId);
    expect(two.json.id).toBe(one.json.id);
    expect(await w.count("select count(*) as n from circles where again_of=$1", [circleId])).toBe(1);
  });
});

describe("a pot with nowhere to land", () => {
  const prompts = (m: Client) => w.email.to(m.email).filter((x) => x.subject.includes("Where should it land"));

  it("asks a week, three days and one day before, and only then", async () => {
    const r = await w.runningCircle(2);
    const who = r.members[0]!;
    await w.db.query("update cycles set due_on=$2 where id=$1", [r.cycles[0]!.id, daysFromNow(7)]);
    await w.k.notifications.sendReminders(daysFromNow(0));
    await w.k.notifications.sendReminders(daysFromNow(0));
    await w.drain();
    expect(prompts(who)).toHaveLength(1);
    expect(prompts(who)[0]!.text).toContain("/settings?tab=Payout%20account");
    await w.k.notifications.sendReminders(daysFromNow(1));
    await w.drain();
    expect(prompts(who)).toHaveLength(1);
    await w.k.notifications.sendReminders(daysFromNow(4));
    await w.drain();
    expect(prompts(who)).toHaveLength(2);
  });

  it("doesn't ask someone whose bank we already have, or anyone in a cash circle", async () => {
    const r = await w.runningCircle(2);
    const who = r.members[0]!;
    await w.db.query("update users set account_last4='6789' where id=$1", [who.id]);
    await w.db.query("update cycles set due_on=$2 where id=$1", [r.cycles[0]!.id, daysFromNow(7)]);
    await w.k.notifications.sendReminders(daysFromNow(0));
    await w.drain();
    expect(prompts(who)).toHaveLength(0);

    const cash = await w.runningCircle(2, 1_000_000, { holdbackPct: 0, moneyMode: "cash" });
    await w.db.query("update cycles set due_on=$2 where id=$1", [cash.cycles[0]!.id, daysFromNow(7)]);
    await w.k.notifications.sendReminders(daysFromNow(0));
    await w.drain();
    expect(prompts(cash.members[0]!)).toHaveLength(0);
  });
});

describe("an invite link pasted into WhatsApp", () => {
  const page = async (token: string) => {
    const res = await w.app.request(`/invites/${token}`);
    return { res, html: await res.text() };
  };

  it("says who is asking, how much, and what you get back, with no script run", async () => {
    const owner = await new w.Client().signUp("Ada Obi");
    const { token } = await forming(owner);
    const { res, html } = await page(token);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(html).toContain('property="og:title" content="Ada Obi wants you in Office circle"');
    expect(html).toContain("₦10,000 a month for 4 months. You receive ₦40,000 once. 1 of 4 have joined.");
    expect(html).toContain(`property="og:image" content="${w.cfg.APP_URL}/img/invite-card.png"`);
    expect(html).toContain('name="robots" content="noindex"');
  });

  it("a name can't break out of the page", async () => {
    const owner = await new w.Client().signUp('Ada"><script>alert(1)</script>');
    const { token } = await forming(owner, { name: "<img src=x onerror=alert(2)>" });
    const { html } = await page(token);
    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });

  it("a bad or expired link gives the plain card, and says nothing about any circle", async () => {
    const owner = await new w.Client().signUp("Ada Obi");
    const { token, id } = await forming(owner);
    const tampered = await page(`${id}.${Math.floor(Date.now() / 1000) + 999}.bad`);
    expect(tampered.res.status).toBe(200);
    expect(tampered.html).toContain("You&#39;ve been invited to a savings circle on Ajo");
    expect(tampered.html).not.toContain("Ada Obi");
    expect(token).toContain(id);
    expect((await page(randomUUID())).res.status).toBe(200);
  });

  it("a mended page keeps the website's own head, not the API's rules", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { token } = await forming(owner);
    const { res } = await page(token);
    expect(res.headers.get("content-security-policy") ?? "").not.toContain("default-src 'none'");
  });
});
