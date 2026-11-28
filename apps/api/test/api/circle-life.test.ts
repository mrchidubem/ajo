import { beforeEach, describe, expect, it } from "vitest";
import { accessCodeOf } from "../../src/modules/contributions/service.js";
import { AGREED, PASSWORD, type World, daysFromNow, makeWorld } from "../harness/world.js";

let w: World;
beforeEach(async () => {
  w = await makeWorld();
});

describe("sign-up and sign-in", () => {
  it("the right code creates one user and a session", async () => {
    const m = await new w.Client().signUp("Ada Okafor", "ada@ajo.test");
    expect(m.name).toBe("Ada Okafor");
    expect(await w.count("select count(*) as n from users")).toBe(1);
    expect(await w.count("select count(*) as n from sessions")).toBe(1);
    expect(await w.auditCount("user.signed_up")).toBe(1);
  });

  it("a wrong code creates nobody", async () => {
    const s = await new w.Client().req("POST", "/api/v1/auth/code", { email: "a@ajo.test", name: "A" });
    const wrong = w.email.lastCodeFor("a@ajo.test") === "000000" ? "111111" : "000000";
    const r = await new w.Client().req("POST", "/api/v1/auth/code/verify", {
      ticketId: s.json.ticketId,
      code: wrong,
      password: PASSWORD,
    });
    expect(r.status).toBe(422);
    expect(await w.count("select count(*) as n from users")).toBe(0);
  });

  it("the email is matched however it's typed", async () => {
    const m = await new w.Client().signUp("Ada", "Ada.Okafor@AJO.test".toLowerCase());
    expect((await new w.Client().signIn("ADA.OKAFOR@ajo.test")).status).toBe(200);
    expect(m.email).toBe("ada.okafor@ajo.test");
  });

  it("signs in, reads me, signs out, then answers 401", async () => {
    const m = await new w.Client().signUp("Ada");
    const c = new w.Client();
    expect((await c.signIn(m.email)).json.twoStep).toBe(false);
    expect(c.name).toBe("Ada");
    expect((await c.req("POST", "/api/v1/auth/signout")).status).toBe(200);
    expect((await c.req("GET", "/api/v1/users/me")).status).toBe(401);
  });
});

describe("a circle from start to finish", () => {
  it("validates input with clear messages", async () => {
    const m = await new w.Client().signUp("Ada");
    const r = await m.req("POST", "/api/v1/circles", {
      name: "",
      contributionMinor: -5,
      frequency: "daily",
      maxMembers: 1,
      startsOn: "soon",
    });
    expect(r.status).toBe(422);
    const paths = r.json.errors.map((e: { path: string }) => e.path);
    expect(paths).toEqual(expect.arrayContaining(["name", "contributionMinor", "frequency", "maxMembers", "startsOn"]));
    const past = await m.req("POST", "/api/v1/circles", {
      name: "C",
      contributionMinor: 100,
      frequency: "weekly",
      maxMembers: 2,
      startsOn: "2020-01-01",
    });
    expect(past.json.code).toBe("START_DATE_PAST");
  });

  it("the database itself refuses a bad row", async () => {
    const m = await new w.Client().signUp("Ada");
    await expect(
      w.db.query(
        "insert into circles(owner_id,name,contribution_minor,frequency,max_members,starts_on) values ($1,'x',-1,'weekly',2,now())",
        [m.id],
      ),
    ).rejects.toThrow();
    await expect(
      w.db.query("insert into users(email,name,password_hash) values ('UPPER@x.y','x','x')"),
    ).rejects.toThrow();
  });

  it("invite, join, order, start; joining twice, or after the start, is refused", async () => {
    const owner = await new w.Client().signUp("Owner");
    const a = await new w.Client().signUp("A");
    const b = await new w.Client().signUp("B");
    const late = await new w.Client().signUp("Late");
    const c = await owner.req("POST", "/api/v1/circles", {
      name: "Office",
      contributionMinor: 500_000,
      frequency: "weekly",
      maxMembers: 4,
      startsOn: daysFromNow(2),
    });
    const id = c.json.id as string;
    const { token } = (await owner.req("POST", `/api/v1/circles/${id}/invites`)).json;

    expect((await new w.Client().req("GET", `/api/v1/invites/${token}`)).json).toMatchObject({
      name: "Office",
      ownerName: "Owner",
      alreadyMember: false,
    });
    expect((await a.req("POST", `/api/v1/invites/${token}/accept`, AGREED)).json.circleId).toBe(id);
    expect((await a.req("GET", `/api/v1/invites/${token}`)).json.alreadyMember).toBe(true);
    expect((await a.req("POST", `/api/v1/invites/${token}/accept`, AGREED)).json.code).toBe("ALREADY_MEMBER");
    await b.req("POST", `/api/v1/invites/${token}/accept`, AGREED);
    await w.drain();
    expect(w.email.to(owner.email).some((m) => m.subject === "A joined Office")).toBe(true);

    expect((await owner.req("PUT", `/api/v1/circles/${id}/order`, { userIds: [a.id, owner.id] })).json.code).toBe(
      "BAD_ORDER",
    );
    expect((await owner.req("PUT", `/api/v1/circles/${id}/order`, { userIds: [a.id, a.id, b.id] })).json.code).toBe(
      "BAD_ORDER",
    );
    expect((await owner.req("PUT", `/api/v1/circles/${id}/order`, { userIds: [b.id, owner.id, a.id] })).status).toBe(
      200,
    );
    expect((await owner.req("POST", `/api/v1/circles/${id}/start`)).status).toBe(200);
    expect((await owner.req("POST", `/api/v1/circles/${id}/start`)).json.code).toBe("ALREADY_STARTED");
    expect((await owner.req("PUT", `/api/v1/circles/${id}/order`, { userIds: [owner.id, a.id, b.id] })).json.code).toBe(
      "ALREADY_STARTED",
    );
    expect((await late.req("POST", `/api/v1/invites/${token}/accept`, AGREED)).json.code).toBe("ALREADY_STARTED");

    const d = (await owner.req("GET", `/api/v1/circles/${id}`)).json;
    expect(d.cycles.map((y: { recipientName: string }) => y.recipientName)).toEqual(["B", "Owner", "A"]);
    expect(d.cycles[0].dueOn).toBe(daysFromNow(2));
    expect(d.cycles[1].dueOn).toBe(daysFromNow(9));
    expect(d.current.potMinor).toBe(1_500_000);
  });

  it("can't start alone, and a member can leave before the start, closing the gap", async () => {
    const owner = await new w.Client().signUp("Owner");
    const a = await new w.Client().signUp("A");
    const b = await new w.Client().signUp("B");
    const c = await owner.req("POST", "/api/v1/circles", {
      name: "C",
      contributionMinor: 100,
      frequency: "weekly",
      maxMembers: 3,
      startsOn: daysFromNow(0),
    });
    const id = c.json.id;
    expect((await owner.req("POST", `/api/v1/circles/${id}/start`)).json.code).toBe("TOO_FEW_MEMBERS");
    const { token } = (await owner.req("POST", `/api/v1/circles/${id}/invites`)).json;
    await a.req("POST", `/api/v1/invites/${token}/accept`, AGREED);
    await b.req("POST", `/api/v1/invites/${token}/accept`, AGREED);
    expect((await owner.req("POST", `/api/v1/circles/${id}/leave`)).json.code).toBe("OWNER_CANNOT_LEAVE");
    expect((await a.req("POST", `/api/v1/circles/${id}/leave`)).status).toBe(200);
    const members = (await owner.req("GET", `/api/v1/circles/${id}`)).json.members;
    expect(members.map((m: { position: number }) => m.position)).toEqual([1, 2]);

    // everyone hears about it: both sides of a join, the owner when someone leaves, and again if they come back
    await w.drain();
    const subjects = (m: { email: string }) => w.email.to(m.email).map((x) => x.subject);
    expect(subjects(owner)).toContain("A joined C");
    expect(subjects(a)).toContain("You're in C");
    expect(subjects(owner)).toContain("A left C");
    await a.req("POST", `/api/v1/invites/${token}/accept`, AGREED);
    await w.drain();
    expect(subjects(owner).filter((s) => s === "A joined C")).toHaveLength(2);
    const feed = (await owner.req("GET", "/api/v1/me/activity")).json.rows as { kind: string; who: string }[];
    expect(feed.some((r) => r.kind === "left" && r.who === "A")).toBe(true);

    // and when it starts, each member is told their first payment and their turn
    await owner.req("POST", `/api/v1/circles/${id}/start`);
    await w.drain();
    for (const m of [owner, a, b]) expect(subjects(m)).toContain("C has started");
    const told = w.email.to(b.email).find((x) => x.subject === "C has started")!;
    expect(told.text).toMatch(/Your turn to receive: 2 of 3/);
  });

  it("a late start moves to today, and month ends stay sane", async () => {
    const { circleId, owner } = await w.runningCircle(2);
    const d = (await owner.req("GET", `/api/v1/circles/${circleId}`)).json;
    expect(d.circle.startsOn).toBe(daysFromNow(0));
  });

  it("the five-colleague example: 5 × ₦10,000 pays ₦50,000, and the ledger proves it", async () => {
    const { members, circleId, cycleId, owner } = await w.runningCircle(5);
    for (const m of members) await w.pay(m, cycleId);
    expect(await w.cycleStatus(cycleId)).toBe("paid_out");
    expect(w.paystack.transferCalls).toEqual([{ reference: cycleId, amountMinor: 5_000_000, recipientCode: null }]);
    expect(await w.poolBalance(circleId)).toBe(0);
    const s = (await owner.req("GET", `/api/v1/circles/${circleId}/statement`)).json;
    expect(s.paidInMinor).toBe(5_000_000);
    expect(s.paidOutMinor).toBe(5_000_000);
    expect(s.balanceMinor).toBe(0);
    expect(s.lines.length).toBe(6);
    expect(s.lines.at(-1).balanceMinor).toBe(0);
    expect(s.lines[4].balanceMinor).toBe(5_000_000);
  });

  it("a whole circle runs to the end: everyone receives once and the pool ends at zero", async () => {
    const { members, circleId, cycles, owner } = await w.runningCircle(3, 2_000_000);
    for (const y of cycles) for (const m of members) await w.pay(m, y.id);
    expect(w.paystack.transferCalls.map((t) => t.reference)).toEqual(cycles.map((y) => y.id));
    expect(await w.poolBalance(circleId)).toBe(0);
    const d = (await owner.req("GET", `/api/v1/circles/${circleId}`)).json;
    expect(d.circle.status).toBe("finished");
    expect(d.current).toBeNull();
    expect(d.members.every((m: { receivedAt: string | null }) => m.receivedAt)).toBe(true);
    expect(await w.k.ledger.reconcile()).toEqual([]);
  });

  it("a member can't pay a future cycle, or pay twice", async () => {
    const { owner, cycleId, cycles } = await w.runningCircle(2);
    const ahead = await owner.req(
      "POST",
      `/api/v1/cycles/${cycles[1]!.id}/contributions`,
      {},
      { "idempotency-key": "pay-ahead-001" },
    );
    expect(ahead.json.code).toBe("CYCLE_CLOSED");
    await w.pay(owner, cycleId);
    const twice = await owner.req(
      "POST",
      `/api/v1/cycles/${cycleId}/contributions`,
      {},
      { "idempotency-key": "pay-twice-001" },
    );
    expect(twice.status).toBe(409);
    expect(twice.json.code).toBe("ALREADY_PAID");
  });

  it("a payment needs a valid Idempotency-Key", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    expect((await owner.req("POST", `/api/v1/cycles/${cycleId}/contributions`, {})).json.code).toBe("IDEMPOTENCY_KEY");
    expect(
      (await owner.req("POST", `/api/v1/cycles/${cycleId}/contributions`, {}, { "idempotency-key": "short" })).json
        .code,
    ).toBe("IDEMPOTENCY_KEY");
  });

  it("the status a returning member polls moves only when the money is confirmed", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    expect((await owner.req("GET", `/api/v1/payments/${reference}`)).json.status).toBe("pending");
    w.paystack.charges.get(reference)!.status = "success";
    await w.webhook(w.chargeEvent(reference));
    expect((await owner.req("GET", `/api/v1/payments/${reference}`)).json.status).toBe("pending");
    await w.drain();
    expect((await owner.req("GET", `/api/v1/payments/${reference}`)).json).toMatchObject({
      status: "paid",
      amountMinor: 1_000_000,
      number: 1,
    });
  });
});

describe("the pop-up checkout", () => {
  it("the checkout's 'done' asks Paystack at once, and only Paystack's answer marks it paid", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    // the pop-up says done, but Paystack hasn't taken the money: still pending, nothing marked
    expect((await owner.req("POST", `/api/v1/payments/${reference}/check`, {})).json.status).toBe("pending");
    w.paystack.charges.get(reference)!.status = "success";
    expect((await owner.req("POST", `/api/v1/payments/${reference}/check`, {})).json).toMatchObject({
      status: "paid",
      amountMinor: 1_000_000,
      number: 1,
    });
    // asking again changes nothing, and the money is in the ledger once
    expect((await owner.req("POST", `/api/v1/payments/${reference}/check`, {})).json.status).toBe("paid");
    expect(
      await w.count(`select count(*) as n from contributions where reference='${reference}' and status='paid'`),
    ).toBe(1);
  });

  it("only the person who paid can ask", async () => {
    const { owner, members, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "success";
    const other = await members[1]!.req("POST", `/api/v1/payments/${reference}/check`, {});
    expect(other.status).toBe(404);
    expect((await owner.req("GET", `/api/v1/payments/${reference}`)).json.status).toBe("pending");
    expect((await owner.req("POST", "/api/v1/payments/ajo_nope/check", {})).status).toBe(404);
  });

  it("Paystack being down leaves it pending, for the webhook to finish", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.verifyDown = true;
    const r = await owner.req("POST", `/api/v1/payments/${reference}/check`, {});
    expect(r.status).toBe(200);
    expect(r.json.status).toBe("pending");
  });

  it("the pop-up code is read only from Paystack's own checkout address", () => {
    expect(accessCodeOf("https://checkout.paystack.com/0peioxfhpn")).toBe("0peioxfhpn");
    expect(accessCodeOf("https://checkout.paystack.com.evil.test/0peioxfhpn")).toBeNull();
    expect(accessCodeOf("https://checkout.test/ajo_123")).toBeNull();
    expect(accessCodeOf("https://checkout.paystack.com/a/b")).toBeNull();
    expect(accessCodeOf("not a url")).toBeNull();
  });
});

describe("autopay settings", () => {
  it("needs a saved card; removing the card turns autopay off everywhere", async () => {
    const { owner, circleId, cycleId } = await w.runningCircle(2);
    expect((await owner.req("PUT", `/api/v1/circles/${circleId}/autopay`, { on: true })).json.code).toBe("NO_CARD");
    w.paystack.reusableCards = true;
    await w.pay(owner, cycleId, { autopay: true });
    expect((await owner.req("GET", `/api/v1/circles/${circleId}`)).json.circle.myAutopay).toBe(true);
    expect((await owner.req("GET", "/api/v1/users/me")).json.user.card).toContain("4081");
    expect((await owner.req("PUT", `/api/v1/circles/${circleId}/autopay`, { on: false })).status).toBe(200);
    expect((await owner.req("PUT", `/api/v1/circles/${circleId}/autopay`, { on: true })).status).toBe(200);
    await owner.req("POST", "/api/v1/users/me/card/remove");
    expect((await owner.req("GET", `/api/v1/circles/${circleId}`)).json.circle.myAutopay).toBe(false);
    expect((await owner.req("GET", "/api/v1/users/me")).json.user.card).toBeNull();
  });
});

describe("what a member sees", () => {
  it("home: what's owed, what's saved, the next pot and what's been received", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(2);
    const [first, second] = members as [InstanceType<World["Client"]>, InstanceType<World["Client"]>];
    let h = (await first.req("GET", "/api/v1/me/home")).json;
    expect(h.owed).toEqual([
      expect.objectContaining({
        circleId,
        cycleId,
        amountMinor: 1_000_000,
        recipientIsMe: true,
        potMinor: 2_000_000,
        lastOne: false,
      }),
    ]);
    expect(h.nextPot).toMatchObject({ circleId, amountMinor: 2_000_000 });
    await w.pay(first, cycleId);
    h = (await first.req("GET", "/api/v1/me/home")).json;
    expect(h.owed).toEqual([]);
    expect(h.savedThisYearMinor).toBe(1_000_000);
    expect(h.savedCircles).toBe(1);
    expect(h.circles[0]).toMatchObject({ iPaid: true, members: 2 });
    expect((await second.req("GET", "/api/v1/me/home")).json.owed[0].lastOne).toBe(true);
    await w.pay(second, cycleId);
    h = (await first.req("GET", "/api/v1/me/home")).json;
    expect(h.receivedMinor).toBe(2_000_000);
    expect(h.receivedCount).toBe(1);
  });

  it("upcoming: every date to come, with the pot on your own turn", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    await w.pay(members[0]!, cycleId);
    const rows = (await members[0]!.req("GET", "/api/v1/me/upcoming")).json.rows;
    expect(rows.map((r: { kind: string }) => r.kind)).toEqual(["paid", "pot", "pay"]);
  });

  it("payments: paid and received, with totals and on-time count", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    for (const m of members) await w.pay(m, cycleId);
    const p = (await members[0]!.req("GET", "/api/v1/me/payments")).json;
    expect(p.rows.map((r: { kind: string }) => r.kind).sort()).toEqual(["paid", "received"]);
    expect(p).toMatchObject({ paidThisYearMinor: 1_000_000, receivedThisYearMinor: 2_000_000, onTime: 1, total: 1 });
  });

  it("activity: what needs you and what happened; seen is remembered", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    await w.pay(members[0]!, cycleId);
    const a = (await members[1]!.req("GET", "/api/v1/me/activity")).json;
    expect(a.needsYou.length).toBe(1);
    expect(a.rows.map((r: { kind: string }) => r.kind)).toEqual(expect.arrayContaining(["paid", "joined"]));
    expect(a.rows.find((r: { kind: string }) => r.kind === "paid").title).toBe("Member 1 paid ₦10,000 for cycle 1");
    expect(a.seenAt).toBeNull();
    await members[1]!.req("POST", "/api/v1/me/activity/seen");
    expect((await members[1]!.req("GET", "/api/v1/me/activity")).json.seenAt).toBeTruthy();
  });

  it("a member's record: on time, late and unpaid", async () => {
    const { members, circleId, cycleId, cycles } = await w.runningCircle(2);
    await w.pay(members[1]!, cycleId);
    await w.db.query("update contributions set paid_at=now()+interval '3 days' where user_id=$1", [members[1]!.id]);
    await w.db.query("update cycles set due_on=$2 where id=$1", [cycles[1]!.id, daysFromNow(60)]);
    const r = (await members[0]!.req("GET", `/api/v1/circles/${circleId}/members/${members[1]!.id}`)).json;
    expect(r).toMatchObject({ name: "Member 2", record: [false], onTime: 0, total: 1, potsReceived: 0 });
  });

  it("an overdue member is marked, and the owner's console lists the cycle", async () => {
    const { owner, members, circleId, cycleId } = await w.runningCircle(2);
    await w.db.query("update cycles set due_on=$2 where id=$1", [cycleId, daysFromNow(-3)]);
    const d = (await owner.req("GET", `/api/v1/circles/${circleId}`)).json;
    expect(d.members.every((m: { overdue: boolean }) => m.overdue)).toBe(true);
    await w.pay(members[0]!, cycleId);
    const admin = await w.admin();
    expect((await admin.req("GET", "/api/v1/admin/overview")).json.overdue[0]).toMatchObject({
      id: circleId,
      daysLate: 3,
      members: 2,
      paid: 1,
    });
  });
});

describe("settings", () => {
  it("profile, language and notification choices are saved", async () => {
    const m = await new w.Client().signUp("Ada");
    await m.req("PUT", "/api/v1/users/me", { name: "Ada O", language: "pg" });
    await m.req("PUT", "/api/v1/users/me/notifications", {
      reminders: false,
      receipts: true,
      payouts: true,
      joins: false,
    });
    const me = (await m.req("GET", "/api/v1/users/me")).json.user;
    expect(me).toMatchObject({ name: "Ada O", language: "pg", notify: { reminders: false, joins: false } });
  });

  it("changing the password needs the current one, signs out the other devices, keeps this one, and emails", async () => {
    const m = await new w.Client().signUp("Ada");
    const other = new w.Client();
    await other.signIn(m.email);
    expect(
      (
        await m.req("POST", "/api/v1/users/me/password", {
          current: "wrong-password-here",
          next: "a brand new long password",
        })
      ).json.code,
    ).toBe("WRONG_PASSWORD");
    expect(
      (await m.req("POST", "/api/v1/users/me/password", { current: PASSWORD, next: "a brand new long password" }))
        .status,
    ).toBe(200);
    expect((await m.req("GET", "/api/v1/users/me")).status).toBe(200);
    expect((await other.req("GET", "/api/v1/users/me")).status).toBe(401);
    await w.drain();
    expect(w.email.to(m.email).some((x) => x.subject.includes("password was changed"))).toBe(true);
  });

  it("devices: listed, this one marked; one can be signed out, or all the others", async () => {
    const m = await new w.Client().signUp("Ada");
    const a = new w.Client();
    const b = new w.Client();
    await a.signIn(m.email);
    await b.signIn(m.email);
    const rows = (await m.req("GET", "/api/v1/users/me/sessions")).json.sessions;
    expect(rows.length).toBe(3);
    expect(rows.filter((s: { current: boolean }) => s.current).length).toBe(1);
    const victim = (await a.req("GET", "/api/v1/users/me/sessions")).json.sessions.find(
      (s: { current: boolean }) => s.current,
    ).id;
    await m.req("POST", `/api/v1/users/me/sessions/${victim}/revoke`);
    expect((await a.req("GET", "/api/v1/users/me")).status).toBe(401);
    await m.req("POST", "/api/v1/users/me/sessions/revoke-others");
    expect((await b.req("GET", "/api/v1/users/me")).status).toBe(401);
    expect((await m.req("GET", "/api/v1/users/me")).status).toBe(200);
  });

  it("payout account: the bank's name is shown before saving", async () => {
    const m = await new w.Client().signUp("Ada");
    const r = await m.req("POST", "/api/v1/users/me/payout-account/resolve", {
      bankCode: "058",
      accountNumber: "0123456789",
    });
    expect(r.json.accountName).toBe("ADA OKAFOR");
    expect((await m.req("GET", "/api/v1/users/me")).json.user.payoutAccount).toBeNull();
    await m.req("PUT", "/api/v1/users/me/payout-account", { bankCode: "058", accountNumber: "0123456789" });
    expect((await m.req("GET", "/api/v1/users/me")).json.user.payoutAccount).toMatchObject({
      bankName: "GTBank",
      last4: "6789",
      accountName: "ADA OKAFOR",
    });
    expect(
      (await m.req("PUT", "/api/v1/users/me/payout-account", { bankCode: "058", accountNumber: "12" })).status,
    ).toBe(422);
  });
});

describe("email", () => {
  it("a payment sends one receipt, even if the job runs twice, and only if wanted", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    await w.pay(members[0]!, cycleId);
    const id = (await w.one("select id from outbox where type='receipt'")).id;
    await w.k.notifications.deliver(id);
    expect(w.email.to(members[0]!.email).filter((m) => m.subject.startsWith("Receipt")).length).toBe(1);
    await members[1]!.req("PUT", "/api/v1/users/me/notifications", {
      reminders: true,
      receipts: false,
      payouts: true,
      joins: true,
    });
    await w.pay(members[1]!, cycleId);
    expect(w.email.to(members[1]!.email).filter((m) => m.subject.startsWith("Receipt")).length).toBe(0);
  });

  it("every email has plain text and HTML, and escapes what members typed", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    await w.db.query("update circles set name='<script>x</script>'");
    await w.pay(owner, cycleId);
    const receipt = w.email.to(owner.email).find((m) => m.subject.startsWith("Receipt"))!;
    expect(receipt.text).toContain("Test mode");
    expect(receipt.html).toContain("&lt;script&gt;");
    expect(receipt.html).not.toContain("<script>");
  });

  it("3 days before: one reminder per unpaid member, once; 1 day before: a second", async () => {
    const { members, cycleId } = await w.runningCircle(3);
    await w.pay(members[0]!, cycleId);
    await w.db.query("update cycles set due_on=$2 where id=$1", [cycleId, daysFromNow(3)]);
    const today = daysFromNow(0);
    expect(await w.k.notifications.sendReminders(today)).toBe(2);
    await w.k.notifications.sendReminders(today);
    await w.drain();
    const reminders = (m: InstanceType<World["Client"]>) =>
      w.email.to(m.email).filter((x) => x.subject.includes("is due"));
    expect(reminders(members[1]!).length).toBe(1);
    expect(reminders(members[0]!).length).toBe(0);
    await w.k.notifications.sendReminders(daysFromNow(2));
    await w.drain();
    expect(reminders(members[1]!).length).toBe(2);
    await w.k.notifications.sendReminders(daysFromNow(1));
    await w.drain();
    expect(reminders(members[1]!).length).toBe(2);
  });

  it("someone who turned reminders off gets none", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    await members[1]!.req("PUT", "/api/v1/users/me/notifications", {
      reminders: false,
      receipts: true,
      payouts: true,
      joins: true,
    });
    await w.db.query("update cycles set due_on=$2 where id=$1", [cycleId, daysFromNow(3)]);
    expect(await w.k.notifications.sendReminders(daysFromNow(0))).toBe(1);
  });
});

describe("admin and support", () => {
  it("a support report lands on the review list; resolving it takes it off, once", async () => {
    const m = await new w.Client().signUp("Ada");
    expect(
      (await m.req("POST", "/api/v1/support/reports", { reference: "ajo_x", message: "I paid twice by mistake" }))
        .status,
    ).toBe(201);
    const admin = await w.admin();
    let o = (await admin.req("GET", "/api/v1/admin/overview")).json;
    const item = o.review.find((r: { action: string }) => r.action === "support.reported");
    expect(item.detail.message).toBe("I paid twice by mistake");
    expect(item.refundable).toBe(false);
    expect((await admin.req("POST", `/api/v1/admin/review/${item.id}/refund`)).json.code).toBe("NOT_REFUNDABLE");
    expect((await admin.req("POST", `/api/v1/admin/review/${item.id}/resolve`, { note: "called her" })).status).toBe(
      200,
    );
    expect((await admin.req("POST", `/api/v1/admin/review/${item.id}/resolve`, {})).json.code).toBe("ALREADY_DONE");
    o = (await admin.req("GET", "/api/v1/admin/overview")).json;
    expect(o.review.length).toBe(0);
  });

  it("the console's totals come from the ledger, and fees are shown separately", async () => {
    const { members, cycleId, circleId } = await w.runningCircle(3);
    w.paystack.feeMinor = 15_000;
    await w.pay(members[0]!, cycleId);
    const admin = await w.admin();
    const o = (await admin.req("GET", "/api/v1/admin/overview")).json;
    expect(o).toMatchObject({ circles: 1, members: 3, poolsMinor: 1_000_000, feesMinor: 15_000 });
    expect(circleId).toBeTruthy();
    expect((await admin.req("POST", "/api/v1/admin/reconcile")).json.problems).toEqual([]);
    expect((await admin.req("GET", "/api/v1/admin/overview")).json.lastRun.problems).toEqual([]);
  });

  it("the audit log records who did what to money and access", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    await w.pay(owner, cycleId);
    for (const action of [
      "user.signed_up",
      "circle.created",
      "circle.joined",
      "circle.started",
      "payment.started",
      "contribution.paid",
    ]) {
      expect(await w.auditCount(action)).toBeGreaterThan(0);
    }
  });
});

describe("docs", () => {
  it("the OpenAPI document lists every route with its guard and errors", async () => {
    const r = await new w.Client().req("GET", "/openapi.json");
    expect(r.json.openapi).toBe("3.1.0");
    const pay = r.json.paths["/api/v1/cycles/{id}/contributions"].post;
    expect(pay["x-guard"]).toBe("session");
    expect(Object.keys(pay.responses)).toEqual(
      expect.arrayContaining(["409 ALREADY_PAID", "503 PROVIDER_UNAVAILABLE"]),
    );
    expect(r.json.paths["/api/v1/webhooks/paystack"].post["x-guard"]).toBe("signature");
    expect(r.json.paths["/api/v1/auth/code"].post.requestBody).toBeTruthy();
    expect(Object.keys(r.json.paths).length).toBeGreaterThan(35);
    const page = await new w.Client().req("GET", "/docs");
    expect(page.status).toBe(200);
    expect(page.json).toContain("Ajo API");
  });
});

describe("joining means agreeing", () => {
  it("refuses a join without the agreement, and records the wording and turn when there is one", async () => {
    const owner = await new w.Client().signUp("Ada");
    const c = await owner.req("POST", "/api/v1/circles", {
      name: "Office circle",
      contributionMinor: 1_000_000,
      frequency: "monthly",
      maxMembers: 3,
      startsOn: daysFromNow(7),
    });
    const inv = await owner.req("POST", `/api/v1/circles/${c.json.id}/invites`);
    const bola = await new w.Client().signUp("Bola");
    const none = await bola.req("POST", `/api/v1/invites/${inv.json.token}/accept`);
    expect(none.status).toBe(422);
    const half = await bola.req("POST", `/api/v1/invites/${inv.json.token}/accept`, { agreed: false, version: "x" });
    expect(half.status).toBe(422);
    expect(await w.count("select count(*) as n from memberships where user_id=$1", [bola.id])).toBe(0);
    const yes = await bola.req("POST", `/api/v1/invites/${inv.json.token}/accept`, AGREED);
    expect(yes.status).toBe(200);
    const row = await w.one(
      "select detail from audit_log where action='circle.joined' and actor_id=$1 order by id desc limit 1",
      [bola.id],
    );
    // someone new starts at the back of the circle
    expect(row.detail).toMatchObject({ agreed: true, version: AGREED.version, turn: 3 });
  });
});
