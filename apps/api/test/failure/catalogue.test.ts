import { beforeEach, describe, expect, it, vi } from "vitest";
import { type World, daysFromNow, makeWorld } from "../harness/world.js";

// Every way the money can go wrong, one numbered test each. A new failure found in production gets a new number.

let w: World;
beforeEach(async () => {
  w = await makeWorld();
});

const payEveryone = async (members: InstanceType<World["Client"]>[], cycleId: string) => {
  for (const m of members) await w.pay(m, cycleId);
};

describe("taking a payment", () => {
  it("F01 Paystack down at checkout: 503, marked failed, and the same key works once it's back", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    w.paystack.paymentsDown = true;
    const key = { "idempotency-key": "retry-key-0001" };
    const down = await owner.req("POST", `/api/v1/cycles/${cycleId}/contributions`, {}, key);
    expect(down.status).toBe(503);
    expect((await w.one("select status from contributions where user_id=$1", [owner.id])).status).toBe("failed");
    w.paystack.paymentsDown = false;
    const up = await owner.req("POST", `/api/v1/cycles/${cycleId}/contributions`, {}, key);
    expect(up.status).toBe(201);
    expect(await w.count("select count(*) as n from contributions where user_id=$1", [owner.id])).toBe(1);
  });

  it("F02 crash between our row and Paystack: the member isn't blocked for ever", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    await w.db.query(
      `insert into contributions(cycle_id,user_id,amount_minor,reference,idempotency_key,created_at)
       values ($1,$2,1000000,'ajo_crashed','crash-key-1',now()-interval '11 minutes')`,
      [cycleId, owner.id],
    );
    const blocked = await owner.req(
      "POST",
      `/api/v1/cycles/${cycleId}/contributions`,
      {},
      { "idempotency-key": "next-key-001" },
    );
    expect(blocked.status).toBe(409);
    expect(blocked.json.code).toBe("PAYMENT_IN_PROGRESS");
    await w.k.contributions.sweepPending();
    const free = await owner.req(
      "POST",
      `/api/v1/cycles/${cycleId}/contributions`,
      {},
      { "idempotency-key": "next-key-001" },
    );
    expect(free.status).toBe(201);
  });

  it("F03 two tabs at once with different keys: one payment, the same link", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    await w.warmPool();
    const [a, b] = await Promise.all(
      ["tab-one-key-1", "tab-two-key-2"].map((k) =>
        owner.req("POST", `/api/v1/cycles/${cycleId}/contributions`, {}, { "idempotency-key": k }),
      ),
    );
    const statuses = [a!.status, b!.status].sort();
    expect(statuses[0]).toBe(201);
    expect([201, 409]).toContain(statuses[1]);
    expect(
      await w.count("select count(*) as n from contributions where cycle_id=$1 and status='pending'", [cycleId]),
    ).toBe(1);
  });

  it("F04 a key reused on another cycle is refused", async () => {
    const { owner, members, cycleId, cycles } = await w.runningCircle(2);
    const key = { "idempotency-key": "reused-key-01" };
    await owner.req("POST", `/api/v1/cycles/${cycleId}/contributions`, {}, key);
    await w.db.query("update contributions set status='failed' where user_id=$1", [owner.id]);
    expect(members.length).toBe(2);
    const r = await owner.req("POST", `/api/v1/cycles/${cycles[1]!.id}/contributions`, {}, key);
    expect(r.status).toBe(422);
    expect(r.json.code).toBe("IDEMPOTENCY_KEY");
  });

  it("F05 the checkout link for a payment under way isn't lost by a retry", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const key = { "idempotency-key": "same-key-0001" };
    const a = await owner.req("POST", `/api/v1/cycles/${cycleId}/contributions`, {}, key);
    const b = await owner.req("POST", `/api/v1/cycles/${cycleId}/contributions`, {}, key);
    expect(b.json).toEqual(a.json);
    expect(w.paystack.initializeCalls).toBe(1);
  });
});

describe("the webhook", () => {
  it("F06 a forged signature is refused and stores nothing", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    const r = await w.webhook(w.chargeEvent(reference), "0".repeat(128));
    expect(r.status).toBe(401);
    expect(await w.count("select count(*) as n from webhook_events")).toBe(0);
    expect(await w.paidCount(cycleId)).toBe(0);
  });

  it("F07 the same event twice changes nothing", async () => {
    const { owner, cycleId, circleId } = await w.runningCircle(2);
    const { event } = await w.pay(owner, cycleId);
    expect((await w.webhook(event)).status).toBe(200);
    await w.drain();
    expect(await w.paidCount(cycleId)).toBe(1);
    expect(await w.poolBalance(circleId)).toBe(1_000_000);
  });

  it("F08 two workers settling one payment at once: one ledger line", async () => {
    const { owner, cycleId, circleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "success";
    await w.warmPool();
    await Promise.all(Array.from({ length: 6 }, () => w.k.contributions.confirmCharge(reference)));
    expect(await w.paidCount(cycleId)).toBe(1);
    expect(await w.poolBalance(circleId)).toBe(1_000_000);
    expect(await w.count("select count(*) as n from ledger_transactions where kind='contribution'")).toBe(1);
    expect(await w.auditCount("contribution.paid")).toBe(1);
  });

  it("F09 the webhook's word is not enough: Paystack says it failed, so it isn't paid", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "failed";
    await w.webhook(w.chargeEvent(reference));
    await w.drain();
    expect(await w.paidCount(cycleId)).toBe(0);
  });

  it("F10 the wrong amount never counts, and is flagged for a person", async () => {
    const { owner, cycleId, circleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    const c = w.paystack.charges.get(reference)!;
    c.status = "success";
    c.amountMinor = 100;
    await w.webhook(w.chargeEvent(reference, 100));
    await w.drain();
    expect(await w.paidCount(cycleId)).toBe(0);
    expect(await w.poolBalance(circleId)).toBe(0);
    expect(await w.auditCount("payment.mismatch")).toBe(1);
  });

  it("F11 the wrong currency never counts", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    const c = w.paystack.charges.get(reference)!;
    c.status = "success";
    c.currency = "USD";
    await w.webhook(w.chargeEvent(reference));
    await w.drain();
    expect(await w.paidCount(cycleId)).toBe(0);
    expect(await w.auditCount("payment.mismatch")).toBe(1);
  });

  it("F12 charged twice for one cycle: counted once, the other flagged for refund, no loop", async () => {
    const { owner, cycleId, circleId } = await w.runningCircle(2);
    const first = await w.startPayment(owner, cycleId);
    // a failed attempt that Paystack later reports as successful, after a second attempt was paid
    await w.db.query("update contributions set status='failed' where reference=$1", [first]);
    await w.pay(owner, cycleId);
    w.paystack.charges.get(first)!.status = "success";
    await w.webhook(w.chargeEvent(first));
    await w.drain();
    expect(await w.paidCount(cycleId)).toBe(1);
    expect(await w.poolBalance(circleId)).toBe(1_000_000);
    expect(await w.auditCount("payment.duplicate_refund_due")).toBe(1);
  });

  it("F13 a reference we've never seen is recorded and changes nothing", async () => {
    const { cycleId } = await w.runningCircle(2);
    await w.webhook(w.chargeEvent("ajo_never_seen"));
    await w.drain();
    expect(await w.auditCount("payment.unknown_reference")).toBe(1);
    expect(await w.paidCount(cycleId)).toBe(0);
  });

  it("F14 Paystack unreachable during the check: the event stays unprocessed, and the retry works", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "success";
    w.paystack.verifyDown = true;
    await w.webhook(w.chargeEvent(reference));
    await expect(w.drain()).rejects.toThrow(/unreachable/);
    expect(await w.count("select count(*) as n from webhook_events where processed_at is null")).toBe(1);
    expect(await w.paidCount(cycleId)).toBe(0);
    w.paystack.verifyDown = false;
    const row = await w.one("select id from webhook_events");
    await w.k.webhooks.process(row.id);
    expect(await w.paidCount(cycleId)).toBe(1);
  });

  it("F15 the queue is down when the webhook arrives: still 200, nothing lost", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "success";
    w.queue.down = true;
    expect((await w.webhook(w.chargeEvent(reference))).status).toBe(200);
    w.queue.down = false;
    await w.db.query("update webhook_events set received_at=now()-interval '6 minutes'");
    await w.k.webhooks.requeueUnprocessed();
    expect(await w.paidCount(cycleId)).toBe(1);
  });

  it("F16 the database fails halfway through settling: nothing is half-done, and the retry settles it", async () => {
    const { owner, cycleId, circleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "success";
    const spy = vi.spyOn(w.k.notifications, "enqueue").mockRejectedValueOnce(new Error("connection lost"));
    await expect(w.k.contributions.confirmCharge(reference)).rejects.toThrow("connection lost");
    expect(await w.paidCount(cycleId)).toBe(0);
    expect(await w.poolBalance(circleId)).toBe(0);
    expect(await w.auditCount("contribution.paid")).toBe(0);
    spy.mockRestore();
    await w.k.contributions.confirmCharge(reference);
    expect(await w.paidCount(cycleId)).toBe(1);
    expect(await w.poolBalance(circleId)).toBe(1_000_000);
  });

  it("F17 a webhook that never comes: the sweep asks Paystack, and the member is paid", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "success";
    await w.db.query("update contributions set created_at=now()-interval '11 minutes' where reference=$1", [reference]);
    await w.k.contributions.sweepPending();
    expect(await w.paidCount(cycleId)).toBe(1);
  });

  it("F18 a checkout abandoned for a day stops blocking, and a late success still counts", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    await w.db.query("update contributions set created_at=now()-interval '2 days' where reference=$1", [reference]);
    await w.k.contributions.sweepPending();
    expect((await w.one("select status from contributions where reference=$1", [reference])).status).toBe("failed");
    w.paystack.charges.get(reference)!.status = "success";
    await w.k.contributions.confirmCharge(reference);
    expect(await w.paidCount(cycleId)).toBe(1);
  });

  it("F19 a failure report arriving after success can't undo the payment", async () => {
    const { owner, cycleId, circleId } = await w.runningCircle(2);
    const { reference } = await w.pay(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "failed";
    await w.k.contributions.confirmCharge(reference);
    expect(await w.paidCount(cycleId)).toBe(1);
    expect(await w.poolBalance(circleId)).toBe(1_000_000);
  });
});

describe("paying out", () => {
  it("F20 nothing pays while one member is unpaid", async () => {
    const { members, cycleId } = await w.runningCircle(3);
    await payEveryone(members.slice(0, 2), cycleId);
    expect(await w.k.payouts.payOut(cycleId)).toBe("not_ready");
    await w.k.payouts.sweep();
    expect(w.paystack.transferCalls.length).toBe(0);
    expect(await w.cycleStatus(cycleId)).toBe("open");
  });

  it("F21 ten workers at once: one claim, one transfer", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    w.queue.down = true; // keep the last payment from queueing its own payout
    for (const m of members) {
      const reference = await w.startPayment(m, cycleId);
      w.paystack.charges.get(reference)!.status = "success";
      await w.k.contributions.confirmCharge(reference);
    }
    w.queue.down = false;
    await w.warmPool();
    await Promise.all(Array.from({ length: 10 }, () => w.k.payouts.payOut(cycleId)));
    expect(w.paystack.transferCalls.length).toBe(1);
    expect(w.paystack.transferCalls[0]!.reference).toBe(cycleId);
    expect(await w.count("select count(*) as n from ledger_transactions where kind='payout'")).toBe(1);
  });

  it("F22 crash after the claim, before the transfer: the sweep asks, then sends under the same reference", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    w.paystack.transferDown = true;
    await payEveryone(members, cycleId);
    expect(await w.cycleStatus(cycleId)).toBe("paying");
    w.paystack.transferDown = false;
    await w.db.query("update cycles set claimed_at=now()-interval '11 minutes' where id=$1", [cycleId]);
    await w.k.payouts.sweep();
    expect(await w.cycleStatus(cycleId)).toBe("paid_out");
    expect(w.paystack.transferCalls.length).toBe(1);
    expect(w.paystack.movedMinor()).toBe(2_000_000);
  });

  it("F23 the transfer goes through but the answer is lost: asking finds it, no second transfer", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    w.paystack.needsRecipient = true;
    await w.one("update users set recipient_code='RCP_x' where id=$1 returning id", [members[0]!.id]);
    w.paystack.loseNextAnswer = true;
    await payEveryone(members, cycleId);
    expect(await w.cycleStatus(cycleId)).toBe("paying");
    await w.db.query("update cycles set claimed_at=now()-interval '11 minutes' where id=$1", [cycleId]);
    await w.k.payouts.sweep();
    expect(await w.cycleStatus(cycleId)).toBe("paid_out");
    expect(w.paystack.transferCalls.length).toBe(1);
  });

  it("F24 the provider can't be asked: nothing is sent on a guess", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    w.paystack.transferDown = true;
    await payEveryone(members, cycleId);
    w.paystack.transferDown = false;
    w.paystack.lookupDown = true;
    await w.db.query("update cycles set claimed_at=now()-interval '11 minutes' where id=$1", [cycleId]);
    await w.k.payouts.sweep();
    expect(await w.cycleStatus(cycleId)).toBe("paying");
    expect(w.paystack.transferCalls.length).toBe(0);
  });

  it("F25 transfer.failed: the money returns to the pool, the owner is told, and the retry pays once", async () => {
    const { members, owner, cycleId, circleId } = await w.runningCircle(2);
    w.paystack.needsRecipient = true;
    await w.db.query("update users set recipient_code='RCP_x' where id=$1", [members[0]!.id]);
    w.paystack.transferStatus = "failed";
    await payEveryone(members, cycleId);
    await w.webhook({ event: "transfer.failed", data: { id: 77, reference: cycleId } });
    await w.drain();
    expect(await w.cycleStatus(cycleId)).toBe("open");
    expect(await w.poolBalance(circleId)).toBe(2_000_000);
    expect(w.email.to(owner.email).some((m) => m.subject.includes("failed"))).toBe(true);

    w.paystack.transferStatus = "success";
    await w.db.query("update cycles set claimed_at=now()-interval '2 hours' where id=$1", [cycleId]);
    await w.k.payouts.sweep();
    await w.webhook({ event: "transfer.success", data: { id: 78, reference: cycleId, transfer_code: "TRF_ok" } });
    await w.drain();
    expect(await w.cycleStatus(cycleId)).toBe("paid_out");
    expect(await w.poolBalance(circleId)).toBe(0);
    expect(w.paystack.movedMinor()).toBe(2_000_000);
  });

  it("F26 events out of order: success twice, then a reversal, stays balanced and is flagged", async () => {
    const { members, cycleId, circleId } = await w.runningCircle(2);
    w.paystack.needsRecipient = true;
    await w.db.query("update users set recipient_code='RCP_x' where id=$1", [members[0]!.id]);
    await payEveryone(members, cycleId);
    for (const id of [80, 80, 81]) await w.webhook({ event: "transfer.success", data: { id, reference: cycleId } });
    await w.webhook({ event: "transfer.reversed", data: { id: 82, reference: cycleId } });
    await w.drain();
    expect(await w.cycleStatus(cycleId)).toBe("paid_out");
    expect(await w.poolBalance(circleId)).toBe(0);
    expect(await w.count("select count(*) as n from ledger_transactions where kind='payout_settled'")).toBe(1);
    expect(await w.auditCount("payout.failed")).toBe(1);
  });

  it("F27 the same failure twice reverses once", async () => {
    const { members, cycleId, circleId } = await w.runningCircle(2);
    w.paystack.needsRecipient = true;
    await w.db.query("update users set recipient_code='RCP_x' where id=$1", [members[0]!.id]);
    await payEveryone(members, cycleId);
    for (const id of [90, 91]) await w.webhook({ event: "transfer.failed", data: { id, reference: cycleId } });
    await w.drain();
    expect(await w.poolBalance(circleId)).toBe(2_000_000);
    expect(await w.count("select count(*) as n from ledger_transactions where kind='payout_reversal'")).toBe(1);
  });

  it("F28 a transfer reference that isn't ours is recorded and changes nothing", async () => {
    await w.webhook({ event: "transfer.success", data: { id: 95, reference: "not-a-cycle" } });
    await w.drain();
    expect(await w.auditCount("payout.unknown_reference")).toBe(1);
  });

  it("F29 the recipient has no bank account: held, they're asked once, and it pays when they add one", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    w.paystack.needsRecipient = true;
    await payEveryone(members, cycleId);
    await w.k.payouts.sweep();
    await w.drain();
    expect(await w.cycleStatus(cycleId)).toBe("open");
    expect(await w.auditCount("payout.held_no_account")).toBe(1);
    expect(w.email.to(members[0]!.email).filter((m) => m.subject.includes("bank account")).length).toBe(1);
    const saved = await members[0]!.req("PUT", "/api/v1/users/me/payout-account", {
      bankCode: "058",
      accountNumber: "0123456789",
    });
    expect(saved.status).toBe(200);
    await w.k.payouts.sweep();
    expect(w.paystack.transferCalls.length).toBe(1);
  });

  it("F30 after five failed attempts it stops retrying and asks a person", async () => {
    const { members, cycleId, circleId } = await w.runningCircle(2);
    await payEveryone(members, cycleId);
    await w.db.query(
      "update cycles set status='open',payout_attempt=5,claimed_at=now()-interval '2 hours',paid_out_at=null where id=$1",
      [cycleId],
    );
    const before = w.paystack.transferCalls.length;
    await w.k.payouts.sweep();
    expect(w.paystack.transferCalls.length).toBe(before);
    expect(await w.auditCount("payout.stopped_retrying")).toBe(1);
    expect(circleId).toBeTruthy();
  });

  it("F31 the queue is down when the last member pays: the scan still pays out", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    for (const m of members) {
      const reference = await w.startPayment(m, cycleId);
      w.paystack.charges.get(reference)!.status = "success";
      w.queue.down = true;
      await w.k.contributions.confirmCharge(reference);
      w.queue.down = false;
    }
    expect(await w.cycleStatus(cycleId)).toBe("open");
    await w.handlers.payouts("scan");
    expect(await w.cycleStatus(cycleId)).toBe("paid_out");
  });
});

describe("a worker acting on a stale read", () => {
  it("F52 only one claim can ever win, however late the second one arrives", async () => {
    const { PayoutRepository } = await import("../../src/modules/payouts/repository.js");
    const { members, cycleId } = await w.runningCircle(2);
    w.queue.down = true;
    for (const m of members) {
      const reference = await w.startPayment(m, cycleId);
      w.paystack.charges.get(reference)!.status = "success";
      await w.k.contributions.confirmCharge(reference);
    }
    w.queue.down = false;
    const repo = new PayoutRepository();
    expect(await repo.claim(w.db, cycleId)).toBe(true);
    expect(await repo.claim(w.db, cycleId)).toBe(false);
  });

  it("F53 a late event can't move a finished cycle backwards", async () => {
    const { PayoutRepository } = await import("../../src/modules/payouts/repository.js");
    const { members, cycleId } = await w.runningCircle(2);
    await payEveryone(members, cycleId);
    expect(await w.cycleStatus(cycleId)).toBe("paid_out");
    const repo = new PayoutRepository();
    expect(await repo.reopen(w.db, cycleId)).toBe(false);
    expect(await repo.claim(w.db, cycleId)).toBe(false);
    expect(await w.cycleStatus(cycleId)).toBe("paid_out");
  });
});

describe("autopay", () => {
  const onAutopay = async () => {
    const circle = await w.runningCircle(2);
    w.paystack.reusableCards = true;
    return circle;
  };

  it("F32 the card is saved only if the member opted in", async () => {
    const { members, cycleId } = await onAutopay();
    await w.pay(members[0]!, cycleId);
    expect((await w.one("select card_auth_enc from users where id=$1", [members[0]!.id])).card_auth_enc).toBeNull();
    await w.pay(members[1]!, cycleId, { autopay: true });
    const saved = await w.one("select card_auth_enc,card_label from users where id=$1", [members[1]!.id]);
    expect(saved.card_auth_enc).toBeTruthy();
    expect(saved.card_auth_enc).not.toContain("AUTH_secret_card_code");
    expect(saved.card_label).toContain("4081");
  });

  it("F33 run twice in a day: one charge", async () => {
    const { members, cycles, cycleId, circleId } = await onAutopay();
    await w.pay(members[0]!, cycleId, { autopay: true });
    await w.pay(members[1]!, cycleId);
    await w.drain();
    await w.db.query("update cycles set due_on=$2 where id=$1", [cycles[1]!.id, daysFromNow(1)]);
    await w.k.contributions.runAutopay();
    await w.k.contributions.runAutopay();
    expect(w.paystack.chargeCalls).toBe(1);
    expect(await w.paidCount(cycles[1]!.id)).toBe(1);
    expect(circleId).toBeTruthy();
  });

  it("F34 the card is declined: not paid, the member is told, and it isn't tried again", async () => {
    const { members, cycles, cycleId } = await onAutopay();
    await w.pay(members[0]!, cycleId, { autopay: true });
    await w.pay(members[1]!, cycleId);
    await w.drain();
    await w.db.query("update cycles set due_on=$2 where id=$1", [cycles[1]!.id, daysFromNow(1)]);
    w.paystack.chargeAnswer = "failed";
    await w.k.contributions.runAutopay();
    await w.k.contributions.runAutopay();
    await w.drain();
    expect(w.paystack.chargeCalls).toBe(1);
    expect(await w.paidCount(cycles[1]!.id)).toBe(0);
    expect(w.email.to(members[0]!.email).some((m) => m.subject.includes("Autopay"))).toBe(true);
  });

  it("F35 the charge goes unanswered: stays pending, no second charge, and the sweep finds the money", async () => {
    const { members, cycles, cycleId } = await onAutopay();
    await w.pay(members[0]!, cycleId, { autopay: true });
    await w.pay(members[1]!, cycleId);
    await w.drain();
    await w.db.query("update cycles set due_on=$2 where id=$1", [cycles[1]!.id, daysFromNow(1)]);
    w.paystack.chargeAnswer = "unanswered";
    await w.k.contributions.runAutopay();
    await w.k.contributions.runAutopay();
    expect(w.paystack.chargeCalls).toBe(1);
    await w.db.query("update contributions set created_at=now()-interval '11 minutes' where status='pending'");
    await w.k.contributions.sweepPending();
    expect(await w.paidCount(cycles[1]!.id)).toBe(1);
  });
});

describe("the books", () => {
  it("F36 the database refuses an unbalanced transaction", async () => {
    await w.db.query("begin");
    await expect(
      (async () => {
        const t = await w.db.query(
          "insert into ledger_transactions(kind,reference,memo) values ('x','bad-1','x') returning id",
        );
        const a = await w.db.query("select id from ledger_accounts where kind='provider_clearing'");
        await w.db.query("insert into ledger_entries(transaction_id,account_id,amount_minor) values ($1,$2,100)", [
          t.rows[0].id,
          a.rows[0].id,
        ]);
        await w.db.query("commit");
      })(),
    ).rejects.toThrow();
    await w.db.query("rollback").catch(() => {});
  });

  it("F37 the ledger and the audit log are append-only", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    await w.pay(owner, cycleId);
    await expect(w.db.query("update ledger_entries set amount_minor=1")).rejects.toThrow(/append-only/);
    await expect(w.db.query("delete from ledger_transactions")).rejects.toThrow(/append-only/);
    await expect(w.db.query("delete from audit_log")).rejects.toThrow(/append-only/);
  });

  it("F38 reconciliation finds a row marked paid with no ledger line", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    await w.db.query("update contributions set status='paid',paid_at=now() where reference=$1", [reference]);
    const problems = await w.k.ledger.reconcile();
    expect(problems.map((p) => p.problem)).toContain("paid_without_ledger");
    expect((await w.k.ledger.books()).balanced).toBe(false);
  });

  it("F39 reconciliation finds money Paystack took that we never counted", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "success";
    const problems = await w.k.ledger.reconcile();
    expect(problems).toContainEqual({ problem: "provider_success_not_paid", target: reference });
  });

  it("F40 reconciliation finds a payment we counted that Paystack doesn't have", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const { reference } = await w.pay(owner, cycleId);
    w.paystack.charges.delete(reference);
    const problems = await w.k.ledger.reconcile();
    expect(problems).toContainEqual({ problem: "paid_not_at_provider", target: reference });
  });

  it("F41 Paystack's list unavailable: recorded as a problem, not as all clear", async () => {
    vi.spyOn(w.paystack, "listSuccessful").mockRejectedValueOnce(new Error("timeout"));
    const problems = await w.k.ledger.reconcile();
    expect(problems.map((p) => p.problem)).toContain("provider_list_unavailable");
  });

  it("F42 sound books report sound, with a fee line that still balances", async () => {
    const { members, cycleId, circleId } = await w.runningCircle(2);
    w.paystack.feeMinor = 15_000;
    await payEveryone(members, cycleId);
    expect(await w.k.ledger.reconcile()).toEqual([]);
    const fees = await w.one(
      "select coalesce(sum(e.amount_minor),0)::bigint as f from ledger_entries e join ledger_accounts a on a.id=e.account_id where a.kind='provider_fees'",
    );
    expect(fees.f).toBe(30_000);
    expect(await w.poolBalance(circleId)).toBe(0);
  });
});

describe("refunds", () => {
  const flagged = async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const first = await w.startPayment(owner, cycleId);
    await w.db.query("update contributions set status='failed' where reference=$1", [first]);
    await w.pay(owner, cycleId);
    w.paystack.charges.get(first)!.status = "success";
    await w.k.contributions.confirmCharge(first);
    const admin = await w.admin();
    const item = await w.one("select id from audit_log where action='payment.duplicate_refund_due'");
    return { admin, reviewId: item.id as number, first };
  };

  it("F43 two clicks on refund: one refund", async () => {
    const { admin, reviewId, first } = await flagged();
    await w.warmPool();
    const [a, b] = await Promise.all([1, 2].map(() => admin.req("POST", `/api/v1/admin/review/${reviewId}/refund`)));
    expect([a!.status, b!.status].sort()).toEqual([200, 409]);
    expect(w.paystack.refunds).toEqual([first]);
  });

  it("F44 a refund Paystack can't do stays on the list", async () => {
    const { admin, reviewId } = await flagged();
    w.paystack.paymentsDown = true;
    expect((await admin.req("POST", `/api/v1/admin/review/${reviewId}/refund`)).status).toBe(503);
    expect(
      (await admin.req("GET", "/api/v1/admin/overview")).json.review.some((r: { id: number }) => r.id === reviewId),
    ).toBe(true);
  });

  it("F45 a payment counted in the ledger can't be refunded", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    const { reference } = await w.pay(owner, cycleId);
    const paid = await w.one("select id from contributions where reference=$1", [reference]);
    await w.db.query("insert into audit_log(action,target,detail) values ('payment.mismatch',$1,$2)", [
      reference,
      JSON.stringify({ reference, contributionId: paid.id }),
    ]);
    const item = await w.one("select id from audit_log where action='payment.mismatch'");
    const admin = await w.admin();
    const r = await admin.req("POST", `/api/v1/admin/review/${item.id}/refund`);
    expect(r.status).toBe(422);
    expect(r.json.code).toBe("NOT_REFUNDABLE");
    expect(w.paystack.refunds).toEqual([]);
  });
});

describe("the rest of the world", () => {
  it("F46 Redis down: sign-in answers 503 rather than running unguarded", async () => {
    const m = await new w.Client().signUp("Ada");
    w.kv.down = true;
    const r = await new w.Client().req("POST", "/api/v1/auth/signin", {
      email: m.email,
      password: "correct-horse-battery-staple",
    });
    expect(r.status).toBe(503);
    expect(r.json.code).toBe("UNAVAILABLE");
  });

  it("F47 Redis down: people already signed in can still read their circles", async () => {
    const m = await new w.Client().signUp("Ada");
    w.kv.down = true;
    expect((await m.req("GET", "/api/v1/circles")).status).toBe(200);
  });

  it("F48 the email provider is down: the message waits, then goes once", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    w.email.down = true;
    const reference = await w.startPayment(owner, cycleId);
    w.paystack.charges.get(reference)!.status = "success";
    await w.k.contributions.confirmCharge(reference);
    await expect(w.drain()).rejects.toThrow();
    w.email.down = false;
    const row = await w.one("select id from outbox where type='receipt'");
    await w.k.notifications.deliver(row.id);
    await w.k.notifications.deliver(row.id);
    expect(w.email.to(owner.email).filter((m) => m.subject.startsWith("Receipt")).length).toBe(1);
  });

  it("F49 two relays at once: each message published once", async () => {
    const { owner, cycleId } = await w.runningCircle(2);
    await w.pay(owner, cycleId);
    await w.db.query("update outbox set published_at=null");
    await w.warmPool();
    const counts = await Promise.all([1, 2, 3].map(() => w.k.notifications.publishOutbox()));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(await w.count("select count(*) as n from outbox"));
  });

  it("F50 readiness tells the truth when a dependency is down", async () => {
    expect((await new w.Client().req("GET", "/health/ready")).status).toBe(200);
    w.queue.down = true;
    const r = await new w.Client().req("GET", "/health/ready");
    expect(r.status).toBe(503);
    expect(r.json).toMatchObject({ db: "ok", redis: "down" });
    expect((await new w.Client().req("GET", "/health/live")).status).toBe(200);
  });

  it("F51 an unexpected error answers a plain 500 with a request id, is reported, and leaks nothing", async () => {
    const m = await new w.Client().signUp("Ada");
    vi.spyOn(w.k.circles, "list").mockRejectedValueOnce(new Error("secret connection string postgres://x"));
    const r = await m.req("GET", "/api/v1/circles", undefined, { "x-request-id": "trace-me-12345" });
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.json)).not.toContain("postgres");
    expect(r.json.requestId).toBe("trace-me-12345");
    expect(w.reported.length).toBe(1);
  });
});
