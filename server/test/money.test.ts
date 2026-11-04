import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addPeriod } from "../src/app.js";
import { tx, type Db } from "../src/db.js";
import { nightlyReconcile, payoutCycle, payoutSweep, processPaystackEvent, publishOutbox, sendEmail, sendReminders } from "../src/jobs.js";
import { poolBalance, post, reconcile } from "../src/ledger.js";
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
const holdPayouts = () => {
  // the automatic payout stays back so the test can drive it; payment events still flow
  const real = w.jobs.enqueue.bind(w.jobs);
  w.jobs.enqueue = async (name, id, data) => (name === "payout" ? undefined : real(name, id, data));
};
const pay = (m: any, cycleId: string, key: string) => m.req("POST", `/api/v1/cycles/${cycleId}/contributions`, undefined, { "idempotency-key": key });

describe("the ledger", () => {
  it("posts a balanced transaction", async () => {
    const ok = await tx(db, (c) => post(c, { kind: "t", reference: "a", memo: "m", legs: [{ kind: "provider_clearing", amountMinor: 5 }, { kind: "payout_clearing", amountMinor: -5 }] }));
    expect(ok).toBe(true);
  });
  it("the database refuses an unbalanced transaction", async () => {
    await expect(tx(db, (c) => post(c, { kind: "t", reference: "b", memo: "m", legs: [{ kind: "provider_clearing", amountMinor: 5 }, { kind: "payout_clearing", amountMinor: -4 }] }))).rejects.toThrow(/does not balance/);
    expect((await db.query("select 1 from ledger_transactions where reference='b'")).rowCount).toBe(0);
  });
  it("the same reference posts once", async () => {
    const legs = [{ kind: "provider_clearing" as const, amountMinor: 5 }, { kind: "payout_clearing" as const, amountMinor: -5 }];
    await tx(db, (c) => post(c, { kind: "t", reference: "c", memo: "m", legs }));
    expect(await tx(db, (c) => post(c, { kind: "t", reference: "c", memo: "m", legs }))).toBe(false);
  });
  it("is append-only", async () => {
    await tx(db, (c) => post(c, { kind: "t", reference: "d", memo: "m", legs: [{ kind: "provider_clearing", amountMinor: 5 }, { kind: "payout_clearing", amountMinor: -5 }] }));
    await expect(db.query("update ledger_entries set amount_minor=1")).rejects.toThrow(/append-only/);
    await expect(db.query("delete from ledger_entries")).rejects.toThrow(/append-only/);
  });
});

describe("starting a payment", () => {
  it("takes the amount from the circle, never the client", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    const r = await members[0]!.req("POST", `/api/v1/cycles/${cycleId}/contributions`, { amount: 100 }, { "idempotency-key": "key-00000001" });
    expect(r.status).toBe(201);
    expect(w.payments.charges.get(r.json.reference)!.amountMinor).toBe(1_000_000);
  });
  it("the same key twice gives the same answer and one Paystack call", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    const a = await pay(members[0], cycleId, "key-00000002");
    const b = await pay(members[0], cycleId, "key-00000002");
    expect(b.json).toEqual(a.json);
    expect(w.payments.initCalls).toBe(1);
  });
  it("another tab with a different key gets the payment already under way", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    const a = await pay(members[0], cycleId, "key-00000003");
    const b = await pay(members[0], cycleId, "key-00000004");
    expect(b.json.reference).toBe(a.json.reference);
  });
  it("needs a key; 404 for a non-member; 409 once paid", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    expect((await members[0]!.req("POST", `/api/v1/cycles/${cycleId}/contributions`)).status).toBe(422);
    const out = await new w.Client().signup("Stranger");
    expect((await pay(out, cycleId, "key-00000005")).status).toBe(404);
    await w.pay(members[0]!, cycleId);
    expect((await pay(members[0], cycleId, "key-00000006")).status).toBe(409);
  });
  it("retrying a failed key while another payment is under way returns that payment", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    w.payments.down = true;
    await pay(members[0], cycleId, "key-00000020");
    w.payments.down = false;
    const other = await pay(members[0], cycleId, "key-00000021");
    const retry = await pay(members[0], cycleId, "key-00000020");
    expect(retry.status).toBe(201);
    expect(retry.json.reference).toBe(other.json.reference);
  });
  it("Paystack down: 503, marked failed, and a retry with the same key works", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    w.payments.down = true;
    expect((await pay(members[0], cycleId, "key-00000007")).status).toBe(503);
    expect((await db.query("select status from contributions")).rows[0].status).toBe("failed");
    w.payments.down = false;
    const again = await pay(members[0], cycleId, "key-00000007");
    expect(again.status).toBe(201);
    expect((await db.query("select status from contributions")).rows[0].status).toBe("pending");
    expect((await db.query("select 1 from contributions")).rowCount).toBe(1);
  });
});

describe("the webhook", () => {
  it("a forged signature is refused and stores nothing", async () => {
    const r = await w.webhook({ event: "charge.success", data: { id: 1, reference: "x" } }, "deadbeef");
    expect(r.status).toBe(401);
    expect((await db.query("select 1 from webhook_events")).rowCount).toBe(0);
  });
  it("a paid member shows paid, the ledger balances, one receipt is queued", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(2);
    await w.pay(members[0]!, cycleId);
    expect((await db.query("select status from contributions")).rows[0].status).toBe("paid");
    expect(await poolBalance(db, circleId)).toBe(1_000_000);
    expect(await reconcile(db)).toEqual([]);
    expect((await db.query("select 1 from outbox where type='receipt'")).rowCount).toBe(1);
  });
  it("a repeated event changes nothing", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(2);
    const { ev } = await w.pay(members[0]!, cycleId);
    expect((await w.webhook(ev)).status).toBe(200);
    await w.drain();
    expect((await db.query("select 1 from webhook_events")).rowCount).toBe(1);
    expect(await poolBalance(db, circleId)).toBe(1_000_000);
    expect((await db.query("select 1 from outbox where type='receipt'")).rowCount).toBe(1);
  });
  it("the worker running the same event twice changes nothing", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(2);
    await w.pay(members[0]!, cycleId);
    const { id } = (await db.query("select id from webhook_events")).rows[0];
    await db.query("update webhook_events set processed_at=null");
    await processPaystackEvent(w.deps, id);
    expect(await poolBalance(db, circleId)).toBe(1_000_000);
  });
  it("a wrong amount never counts as paid", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(2);
    const r = await pay(members[0], cycleId, "key-00000008");
    w.payments.charges.set(r.json.reference, { amountMinor: 100, status: "success", currency: "NGN" });
    await w.webhook({ event: "charge.success", data: { id: 5, reference: r.json.reference, amount: 1_000_000 } });
    await w.drain();
    expect((await db.query("select status from contributions")).rows[0].status).toBe("failed");
    expect(await poolBalance(db, circleId)).toBe(0);
    expect((await db.query("select 1 from audit_log where action='payment.mismatch'")).rowCount).toBe(1);
  });
  it("a second charge for a member already paid is flagged for refund, not counted, and does not loop", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(3);
    w.payments.down = true;
    const failed = await pay(members[0], cycleId, "key-00000030");
    expect(failed.status).toBe(503);
    w.payments.down = false;
    await w.pay(members[0]!, cycleId);
    const ref = (await db.query("select reference from contributions where status='failed'")).rows[0].reference;
    w.payments.charges.set(ref, { amountMinor: 1_000_000, status: "success", currency: "NGN" });
    await w.webhook({ event: "charge.success", data: { id: 77, reference: ref } });
    await w.drain();
    expect(await poolBalance(db, circleId)).toBe(1_000_000);
    expect((await db.query("select 1 from audit_log where action='payment.duplicate_refund_due'")).rowCount).toBe(1);
    expect((await db.query("select 1 from webhook_events where processed_at is null")).rowCount).toBe(0);
  });
  it("the webhook's word is not enough: Paystack must confirm", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(2);
    const r = await pay(members[0], cycleId, "key-00000009");
    await w.webhook({ event: "charge.success", data: { id: 6, reference: r.json.reference, amount: 1_000_000 } });
    await w.drain();
    expect(await poolBalance(db, circleId)).toBe(0);
  });
  it("an unknown reference is recorded and changes nothing", async () => {
    await w.webhook({ event: "charge.success", data: { id: 7, reference: "nobody" } });
    await w.drain();
    expect((await db.query("select 1 from audit_log where action='payment.unknown_reference'")).rowCount).toBe(1);
    expect((await db.query("select processed_at from webhook_events")).rows[0].processed_at).not.toBeNull();
  });
  it("Paystack unreachable during verify: the event stays unprocessed, for a retry", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(2);
    const r = await pay(members[0], cycleId, "key-00000010");
    w.payments.charges.delete(r.json.reference);
    await w.webhook({ event: "charge.success", data: { id: 8, reference: r.json.reference } });
    await expect(w.drain()).rejects.toThrow();
    expect((await db.query("select processed_at from webhook_events")).rows[0].processed_at).toBeNull();
    w.payments.charges.set(r.json.reference, { amountMinor: 1_000_000, status: "success", currency: "NGN" });
    await processPaystackEvent(w.deps, (await db.query("select id from webhook_events")).rows[0].id);
    expect(await poolBalance(db, circleId)).toBe(1_000_000);
  });
});

describe("payouts, exactly once", () => {
  it("the five-colleague example: 5 x 10,000 pays 50,000, and the ledger proves it", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(5);
    for (const m of members) await w.pay(m, cycleId);
    const y = (await db.query("select * from cycles where id=$1", [cycleId])).rows[0];
    expect(y.status).toBe("paid_out");
    expect(y.recipient_id).toBe(members[0]!.id);
    expect(await poolBalance(db, circleId)).toBe(0);
    const payout = (await db.query("select e.amount_minor from ledger_transactions t join ledger_entries e on e.transaction_id=t.id where t.kind='payout' and e.amount_minor>0")).rows[0];
    expect(payout.amount_minor).toBe(5_000_000);
    const next = (await db.query("select * from cycles where circle_id=$1 and number=2", [circleId])).rows[0];
    expect(next.recipient_id).toBe(members[1]!.id);
    expect(next.status).toBe("open");
    expect(await reconcile(db)).toEqual([]);
  });
  it("nothing pays while a member is unpaid", async () => {
    const { members, cycleId } = await w.runningCircle(3);
    await w.pay(members[0]!, cycleId);
    expect(await payoutCycle(w.deps, cycleId)).toBe("skipped");
  });
  it("running the job twice pays once", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    for (const m of members) await w.pay(m, cycleId);
    expect(await payoutCycle(w.deps, cycleId)).toBe("skipped");
    expect((await db.query("select 1 from ledger_transactions where kind='payout'")).rowCount).toBe(1);
  });
  it("many workers at once: one claim wins, one transfer", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    holdPayouts();
    for (const m of members) await w.pay(m, cycleId);
    let calls = 0;
    const real = w.deps.payouts.transfer.bind(w.deps.payouts);
    w.deps.payouts.transfer = async (p) => {
      calls++;
      return real(p);
    };
    const out = await Promise.all(Array.from({ length: 8 }, () => payoutCycle(w.deps, cycleId)));
    expect(out.filter((x) => x === "paid")).toHaveLength(1);
    expect(calls).toBe(1);
    expect((await db.query("select 1 from ledger_transactions where kind='payout'")).rowCount).toBe(1);
  });
  it("the transfer reference is the cycle id", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    const seen: string[] = [];
    const real = w.deps.payouts.transfer.bind(w.deps.payouts);
    w.deps.payouts.transfer = async (p) => {
      seen.push(p.reference);
      return real(p);
    };
    for (const m of members) await w.pay(m, cycleId);
    expect(seen).toEqual([cycleId]);
  });
  it("a crash after the claim: the sweep resumes with the same reference and pays once", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    holdPayouts();
    for (const m of members) await w.pay(m, cycleId);
    const real = w.deps.payouts.transfer.bind(w.deps.payouts);
    w.deps.payouts.transfer = async () => {
      throw new Error("worker died");
    };
    await expect(payoutCycle(w.deps, cycleId)).rejects.toThrow("worker died");
    expect((await db.query("select status from cycles where id=$1", [cycleId])).rows[0].status).toBe("paying");
    expect((await db.query("select 1 from ledger_transactions where kind='payout'")).rowCount).toBe(0);
    w.deps.payouts.transfer = real;
    await db.query("update cycles set claimed_at=now()-interval '20 minutes' where id=$1", [cycleId]);
    expect((await payoutSweep(w.deps)).resumed).toBe(1);
    expect((await db.query("select status from cycles where id=$1", [cycleId])).rows[0].status).toBe("paid_out");
    expect((await db.query("select 1 from ledger_transactions where kind='payout'")).rowCount).toBe(1);
  });
  it("transfer.failed returns the money to the pool, tells the owner, and the retry pays once", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(2);
    for (const m of members) await w.pay(m, cycleId);
    await w.webhook({ event: "transfer.failed", data: { id: 99, reference: cycleId } });
    await w.drain();
    expect((await db.query("select status from cycles where id=$1", [cycleId])).rows[0].status).toBe("open");
    expect(await poolBalance(db, circleId)).toBe(2_000_000);
    expect((await db.query("select 1 from outbox where type='payout_failed'")).rowCount).toBe(1);
    expect(await payoutCycle(w.deps, cycleId)).toBe("paid");
    expect(await poolBalance(db, circleId)).toBe(0);
    expect((await db.query("select 1 from cycles where circle_id=$1 and number=2", [circleId])).rowCount).toBe(1);
    expect(await reconcile(db)).toEqual([]);
  });
  it("events out of order: transfer.success twice, then a reversal, stays balanced", async () => {
    const { members, circleId, cycleId } = await w.runningCircle(2);
    for (const m of members) await w.pay(m, cycleId);
    await w.webhook({ event: "transfer.success", data: { id: 100, reference: cycleId } });
    await w.webhook({ event: "transfer.success", data: { id: 100, reference: cycleId } });
    await w.webhook({ event: "transfer.reversed", data: { id: 101, reference: cycleId } });
    await w.drain();
    expect((await db.query("select 1 from ledger_transactions where kind='payout_settled'")).rowCount).toBe(1);
    expect(await poolBalance(db, circleId)).toBe(2_000_000);
    expect(await reconcile(db)).toEqual([]);
  });
  it("an unknown transfer reference is recorded and changes nothing", async () => {
    await w.webhook({ event: "transfer.failed", data: { id: 200, reference: "not-a-cycle" } });
    await w.drain();
    expect((await db.query("select 1 from audit_log where action='transfer.unknown_reference'")).rowCount).toBe(1);
  });
  it("a provider that needs a bank account holds the payout and asks the recipient", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    holdPayouts();
    for (const m of members) await w.pay(m, cycleId);
    (w.deps.payouts as { needsRecipient: boolean }).needsRecipient = true;
    expect(await payoutCycle(w.deps, cycleId)).toBe("held");
    expect((await db.query("select status from cycles where id=$1", [cycleId])).rows[0].status).toBe("open");
    expect((await db.query("select 1 from outbox where type='payout_held'")).rowCount).toBe(1);
  });
  it("a whole circle runs to the end: everyone receives once and the pool ends at zero", async () => {
    const { members, circleId } = await w.runningCircle(3);
    for (let n = 1; n <= 3; n++) {
      const y = (await db.query("select id,recipient_id from cycles where circle_id=$1 and number=$2", [circleId, n])).rows[0];
      expect(y.recipient_id).toBe(members[n - 1]!.id);
      for (const m of members) await w.pay(m, y.id);
    }
    expect((await db.query("select status from circles where id=$1", [circleId])).rows[0].status).toBe("finished");
    expect((await db.query("select 1 from ledger_transactions where kind='payout'")).rowCount).toBe(3);
    expect(await poolBalance(db, circleId)).toBe(0);
    expect(await nightlyReconcile(w.deps)).toEqual([]);
  });
  it("addPeriod keeps month ends sane", () => {
    expect(addPeriod("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(addPeriod("2026-12-15", "monthly")).toBe("2027-01-15");
    expect(addPeriod("2026-11-04", "weekly")).toBe("2026-11-11");
  });
});

describe("reconciliation", () => {
  it("finds a contribution marked paid with no ledger entry", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    const r = await pay(members[0], cycleId, "key-00000011");
    await db.query("update contributions set status='paid' where reference=$1", [r.json.reference]);
    expect((await reconcile(db)).map((x) => x.problem)).toEqual(["paid_without_ledger"]);
  });
});

describe("email", () => {
  it("a payment sends one receipt, even if the job runs twice", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    await w.pay(members[1]!, cycleId);
    w.mailer.sent.length = 0;
    expect(await publishOutbox(w.deps)).toBe(1);
    const { id } = (await db.query("select id from outbox")).rows[0];
    expect(await sendEmail(w.deps, id)).toBe(true);
    expect(await sendEmail(w.deps, id)).toBe(false);
    expect(w.mailer.sent).toHaveLength(1);
    expect(w.mailer.sent[0]!.subject).toMatch(/Receipt/);
  });
  it("a cycle due in 3 days sends one reminder per unpaid member, and only once", async () => {
    const { members, cycleId } = await w.runningCircle(3);
    await w.pay(members[0]!, cycleId);
    await db.query("delete from outbox");
    const due = (await db.query("select due_on from cycles where id=$1", [cycleId])).rows[0].due_on as string;
    const d = new Date(`${due}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 3);
    const threeBefore = d.toISOString().slice(0, 10);
    await sendReminders(w.deps, threeBefore);
    await sendReminders(w.deps, threeBefore);
    const rows = (await db.query("select payload from outbox where type='reminder'")).rows;
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.payload.to).sort()).toEqual([members[1]!.email, members[2]!.email].sort());
  });
  it("one day before sends a second, separate reminder; other days send none", async () => {
    const { cycleId } = await w.runningCircle(2);
    const due = (await db.query("select due_on from cycles where id=$1", [cycleId])).rows[0].due_on as string;
    const before = (n: number) => {
      const d = new Date(`${due}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - n);
      return d.toISOString().slice(0, 10);
    };
    expect(await sendReminders(w.deps, before(2))).toBe(0);
    await sendReminders(w.deps, before(1));
    expect((await db.query("select 1 from outbox where type='reminder'")).rowCount).toBe(2);
  });
});

describe("statement", () => {
  it("members see every line and a running balance; CSV matches", async () => {
    const { members, owner, circleId, cycleId } = await w.runningCircle(2);
    for (const m of members) await w.pay(m, cycleId);
    const s = await owner.req("GET", `/api/v1/circles/${circleId}/statement`);
    expect(s.json.lines).toHaveLength(3);
    expect(s.json.lines[2].amount_minor).toBe(-2_000_000);
    expect(s.json.lines[2].balance_minor).toBe(0);
    expect(s.json.balanceMinor).toBe(0);
    const csv = await owner.req("GET", `/api/v1/circles/${circleId}/statement.csv`);
    expect(String(csv.json).split("\r\n")).toHaveLength(4);
  });
});
