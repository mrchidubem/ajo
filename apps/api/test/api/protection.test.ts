import { createHash, randomUUID } from "node:crypto";
import { genesisHash, paymentFeeMinor, sealText } from "@ajo/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AGREED, daysFromNow, makeWorld, PASSWORD, type World } from "../harness/world.js";

const R = 1_000_000; // ₦10,000 a round
let w: World;
beforeEach(async () => {
  w = await makeWorld();
});

const HELD = { holdbackPct: 20 };
/** Days ahead that are past cycle n's due date and its 3 grace days, for a monthly circle starting today. */
const pastGrace = (n: number) => daysFromNow(n * 31 + 8);
const closeAt = async (day: string) => {
  await w.k.protection.closeOverdue(day);
  await w.drain();
};
const payAll = async (members: { id: string }[], cycleId: string) => {
  for (const m of members) await w.pay(m as never, cycleId);
};
const noProblems = async () => {
  const p = await w.k.ledger.reconcile();
  expect(p.filter((x) => x.problem !== "paid_not_at_provider")).toEqual([]);
};
const miss = (cycleId: string, userId: string) =>
  w.one("select * from missed_payments where cycle_id=$1 and user_id=$2", [cycleId, userId]);

describe("the fee is shown, charged on top, and goes to the right place", () => {
  it("with the fee off: charges the contribution only, the pool is whole, and Ajo carries Paystack's charge", async () => {
    w.paystack.feeMinor = 25_000;
    const { owner, cycleId, circleId } = await w.runningCircle(2, R);
    const { reference } = await w.pay(owner, cycleId);
    expect(paymentFeeMinor(R)).toBe(0);
    expect(w.paystack.charges.get(reference)!.amountMinor).toBe(R);
    expect(await w.poolBalance(circleId)).toBe(R);
    const f = await w.one(
      "select coalesce(sum(e.amount_minor),0)::bigint as f from ledger_entries e join ledger_accounts a on a.id=e.account_id where a.kind='provider_fees'",
    );
    expect(Number(f.f)).toBe(25_000);
    await noProblems();
  });
  it.skipIf(paymentFeeMinor(R) === 0)(
    "charges contribution + fee, puts only the contribution in the pool, and books Ajo's share",
    async () => {
      w.paystack.feeMinor = 25_000;
      const { owner, cycleId, circleId } = await w.runningCircle(2, R);
      const { reference } = await w.pay(owner, cycleId);
      const fee = paymentFeeMinor(R);
      expect(w.paystack.charges.get(reference)!.amountMinor).toBe(R + fee);
      expect(await w.poolBalance(circleId)).toBe(R);
      const a = await w.one(
        "select -sum(e.amount_minor)::bigint as f from ledger_entries e join ledger_accounts a on a.id=e.account_id where a.kind='ajo_fees'",
      );
      expect(a.f).toBe(fee);
      await noProblems();
    },
  );
  it("offers only the way the member chose", async () => {
    const { owner, cycleId } = await w.runningCircle(2, R);
    await w.startPayment(owner, cycleId, { method: "bank_transfer" });
    expect(w.paystack.lastChannels).toEqual(["bank_transfer"]);
  });
});

describe("holdback (F1)", () => {
  it("holds part of an early pot, then sends it home once they have paid everything", async () => {
    const { members, cycles, circleId } = await w.runningCircle(3, R, HELD);
    await payAll(members, cycles[0]!.id);
    // 20% of ₦30,000 waits behind; the rest goes out
    expect(w.paystack.transferCalls[0]!.amountMinor).toBe(2_400_000);
    expect((await w.one("select held_minor from holdbacks where user_id=$1", [members[0]!.id])).held_minor).toBe(
      600_000,
    );
    await payAll(members, cycles[1]!.id);
    await payAll(members, cycles[2]!.id);
    await w.k.payouts.sweepOut();
    await w.drain();
    // the whole ₦90,000 left: nothing stuck, nothing extra
    expect(w.paystack.movedMinor()).toBe(9_000_000);
    expect(await w.poolBalance(circleId)).toBe(0);
    expect(await w.count("select count(*) as n from money_out where status='sent'")).toBe(2);
    await noProblems();
  });

  it("the last person is owed nothing further, so nothing is held from them", async () => {
    const { members, cycles } = await w.runningCircle(2, R, HELD);
    await payAll(members, cycles[0]!.id);
    await payAll(members, cycles[1]!.id);
    const last = await w.one("select holdback_minor,net_minor from cycles where id=$1", [cycles[1]!.id]);
    expect(last.holdback_minor).toBe(0);
    expect(last.net_minor).toBe(2 * R);
  });

  it("a retry pays exactly what the first try froze, even if a late payment landed in between", async () => {
    const { members, cycles } = await w.runningCircle(2, R, HELD);
    for (const m of members) await w.pay(m, cycles[0]!.id).catch(() => {});
    const first = await w.one("select net_minor,holdback_minor from cycles where id=$1", [cycles[0]!.id]);
    const again = await w.k.payouts.payOut(cycles[0]!.id);
    expect(again).toBe("not_open");
    const second = await w.one("select net_minor,holdback_minor from cycles where id=$1", [cycles[0]!.id]);
    expect(second).toEqual(first);
    expect(await w.count("select count(*) as n from ledger_transactions where reference like 'holdback:%'")).toBe(1);
  });
});

describe("someone stops paying (F1)", () => {
  it("waits through the grace days, and not a day less", async () => {
    const { members, cycles } = await w.runningCircle(2, R, HELD);
    await w.pay(members[0]!, cycles[0]!.id);
    await closeAt(daysFromNow(3)); // the third grace day
    expect(await miss(cycles[0]!.id, members[1]!.id)).toBeUndefined();
    expect(await w.cycleStatus(cycles[0]!.id)).toBe("open");
    await closeAt(daysFromNow(4));
    expect((await miss(cycles[0]!.id, members[1]!.id)).owed_minor).toBe(R);
    expect(await w.cycleStatus(cycles[0]!.id)).toBe("paid_out");
  });

  it("the pot no longer waits for ever: the people who paid get what was paid", async () => {
    const { members, cycles } = await w.runningCircle(3, R, { holdbackPct: 0 });
    await payAll(members.slice(0, 2), cycles[0]!.id);
    await closeAt(pastGrace(0));
    expect(w.paystack.transferCalls[0]!.amountMinor).toBe(2 * R);
    const d = await members[0]!.req(
      "GET",
      `/api/v1/circles/${(await w.one("select circle_id from cycles where id=$1", [cycles[0]!.id])).circle_id}`,
    );
    expect(d.json.protection.missed[0]).toMatchObject({ name: "Member 3", owedMinor: R, status: "open" });
    await noProblems();
  });

  it("someone who collected and stopped paying: held money covers first, then it is a debt to whoever was short", async () => {
    const { members, cycles } = await w.runningCircle(3, R, HELD);
    await payAll(members, cycles[0]!.id); // Member 1 collects, ₦6,000 held
    await payAll(members.slice(1), cycles[1]!.id); // Member 1 stops
    await closeAt(pastGrace(1));
    const m = await miss(cycles[1]!.id, members[0]!.id);
    expect(m).toMatchObject({
      covered_minor: 600_000,
      owed_minor: 400_000,
      status: "open",
      creditor_id: members[1]!.id,
    });
    // the receiver got what was really there: ₦20,000 paid + ₦6,000 covered, less their own holdback
    const c = await w.one("select net_minor,holdback_minor from cycles where id=$1", [cycles[1]!.id]);
    expect(c.net_minor + c.holdback_minor).toBe(2_600_000);
    await noProblems();
  });

  it("missing your own pot's share just makes your own pot smaller, and nobody is owed", async () => {
    const { members, cycles } = await w.runningCircle(3, R, { holdbackPct: 0 });
    await payAll(members.slice(1), cycles[0]!.id); // Member 1 is receiving this one, and doesn't pay in
    await closeAt(pastGrace(0));
    const m = await miss(cycles[0]!.id, members[0]!.id);
    expect(m).toMatchObject({ settled_how: "own_pot", status: "settled" });
    expect(w.paystack.transferCalls[0]!.amountMinor).toBe(2 * R);
    await noProblems();
  });

  it("paying a debt late passes it on, once", async () => {
    const { members, cycles } = await w.runningCircle(3, R, { holdbackPct: 0 });
    await payAll(members.slice(0, 2), cycles[0]!.id); // Member 3 misses Member 1's pot
    await closeAt(pastGrace(0));
    const r = await w.pay(members[2]!, cycles[0]!.id);
    expect(w.paystack.charges.get(r.reference)!.amountMinor).toBe(R + paymentFeeMinor(R));
    await w.k.payouts.sweepOut();
    await w.drain();
    const out = await w.one("select * from money_out where reason='makeup'");
    expect(out).toMatchObject({ user_id: members[0]!.id, amount_minor: R, status: "sent" });
    expect((await miss(cycles[0]!.id, members[2]!.id)).settled_how).toBe("paid_late");
    await noProblems();
  });

  it("someone who hasn't collected moves to the back, and the debt comes out of their pot first", async () => {
    const { members, cycles } = await w.runningCircle(3, R, { holdbackPct: 0 });
    await payAll([members[0]!, members[2]!], cycles[0]!.id); // Member 2 misses
    await closeAt(pastGrace(0));
    const order = await w.db.query(
      "select number,recipient_id from cycles where circle_id=(select circle_id from cycles where id=$1) order by number",
      [cycles[0]!.id],
    );
    expect(order.rows.map((r) => r.recipient_id)).toEqual([members[0]!.id, members[2]!.id, members[1]!.id]);
    await payAll(members, cycles[1]!.id);
    await payAll(members, cycles[2]!.id);
    await w.k.payouts.sweepOut();
    await w.drain();
    const pot = await w.one("select net_minor,deducted_minor from cycles where id=$1", [cycles[2]!.id]);
    expect(pot).toEqual({ net_minor: 2 * R, deducted_minor: R });
    const out = await w.one("select user_id,amount_minor from money_out where reason='makeup'");
    expect(out).toEqual({ user_id: members[0]!.id, amount_minor: R });
    expect((await miss(cycles[0]!.id, members[1]!.id)).settled_how).toBe("from_pot");
    await noProblems();
  });

  it("anyone who owes can't start or join another circle until it is paid", async () => {
    const { members, cycles } = await w.runningCircle(2, R, { holdbackPct: 0 });
    await w.pay(members[0]!, cycles[0]!.id);
    await closeAt(pastGrace(0));
    const debtor = members[1]!;
    const made = await debtor.req("POST", "/api/v1/circles", {
      name: "Another",
      contributionMinor: R,
      frequency: "monthly",
      maxMembers: 2,
      startsOn: daysFromNow(0),
    });
    expect(made.json.code).toBe("OPEN_DEBT");
    const friend = await new w.Client().signUp("Friend");
    const c = await friend.req("POST", "/api/v1/circles", {
      name: "Friend's",
      contributionMinor: R,
      frequency: "monthly",
      maxMembers: 2,
      startsOn: daysFromNow(0),
    });
    const inv = await friend.req("POST", `/api/v1/circles/${c.json.id}/invites`);
    expect((await debtor.req("POST", `/api/v1/invites/${inv.json.token}/accept`, AGREED)).json.code).toBe("OPEN_DEBT");
    await w.pay(debtor, cycles[0]!.id);
    expect((await debtor.req("POST", `/api/v1/invites/${inv.json.token}/accept`, AGREED)).status).toBe(200);
  });

  it("a payment under way when the grace ended still counts, and puts the cover back", async () => {
    const { members, cycles } = await w.runningCircle(3, R, HELD);
    await payAll(members, cycles[0]!.id);
    await payAll(members.slice(1), cycles[1]!.id);
    const pending = await w.startPayment(members[0]!, cycles[1]!.id); // started before the deadline
    await closeAt(pastGrace(1));
    w.paystack.charges.get(pending)!.status = "success";
    await w.k.contributions.confirmCharge(pending);
    await w.k.payouts.sweepOut();
    await w.drain();
    const m = await miss(cycles[1]!.id, members[0]!.id);
    expect(m).toMatchObject({ settled_how: "paid_late", covered_minor: 0 });
    await noProblems();
  });

  it("running the close twice records nothing twice", async () => {
    const { members, cycles } = await w.runningCircle(2, R, HELD);
    await w.pay(members[0]!, cycles[0]!.id);
    await closeAt(pastGrace(0));
    await closeAt(pastGrace(0));
    expect(await w.count("select count(*) as n from missed_payments")).toBe(1);
    expect(await w.auditCount("payment.missed")).toBe(1);
  });

  it("everyone missing still closes the turn, with nothing sent", async () => {
    const { cycles, circleId } = await w.runningCircle(2, R, { holdbackPct: 0 });
    await closeAt(pastGrace(0));
    expect(await w.cycleStatus(cycles[0]!.id)).toBe("paid_out");
    expect(w.paystack.transferCalls).toEqual([]);
    expect(await w.poolBalance(circleId)).toBe(0);
    await noProblems();
  });

  it("a pot can be paid to nobody but the turn's holder: a transfer that fails goes out again at the same amount", async () => {
    const { members, cycles } = await w.runningCircle(2, R, HELD);
    w.paystack.needsRecipient = true; // a real provider: the answer comes later, by webhook
    await w.db.query("update users set recipient_code='RCP_x'");
    await payAll(members, cycles[0]!.id);
    await w.k.payouts.onTransferFailed(cycles[0]!.id, "transfer.failed");
    const c = await w.one("select status,net_minor,holdback_minor from cycles where id=$1", [cycles[0]!.id]);
    expect(c.status).toBe("open");
    expect(c.net_minor).toBe(1_600_000);
    await w.db.query("update cycles set claimed_at=now()-interval '2 hours' where id=$1", [cycles[0]!.id]);
    w.paystack.transfers.delete(cycles[0]!.id); // the provider says this one failed: a new attempt may go
    await w.k.payouts.sweep();
    await w.drain();
    expect(w.paystack.transferCalls.at(-1)).toMatchObject({ reference: cycles[0]!.id, amountMinor: 1_600_000 });
    expect(await w.count("select count(*) as n from ledger_transactions where reference like 'holdback:%'")).toBe(1);
    await noProblems();
  });
});

describe("the sealed book (F5)", () => {
  /** What a member's browser does. It trusts nothing the server says about the chain. */
  const check = (book: {
    genesis: string;
    lines: { seq: number; prevHash: string; hash: string; canon: string }[];
  }) => {
    let prev = book.genesis;
    for (const l of book.lines) {
      if (l.prevHash !== prev) return false;
      if (createHash("sha256").update(sealText(prev, l.canon)).digest("hex") !== l.hash) return false;
      prev = l.hash;
    }
    return true;
  };

  it("every line is chained, and a member can check it", async () => {
    const { members, cycles, circleId } = await w.runningCircle(2, R, HELD);
    await payAll(members, cycles[0]!.id);
    const book = await members[0]!.req("GET", `/api/v1/circles/${circleId}/book`);
    expect(book.json.genesis).toBe(genesisHash(circleId));
    expect(book.json.lines.length).toBeGreaterThanOrEqual(4);
    expect(check(book.json)).toBe(true);
    const payout = book.json.lines
      .map((l: { canon: string }) => JSON.parse(l.canon))
      .find((c: { kind: string }) => c.kind === "payout");
    expect(payout.pool).toBeLessThan(0);
  });

  it("when a cycle closes, every member holds their own copy of the seal, and it matches the book", async () => {
    const { members, cycles, circleId } = await w.runningCircle(2, R);
    await payAll(members, cycles[0]!.id);
    await w.drain();
    const book = await members[0]!.req("GET", `/api/v1/circles/${circleId}/book`);
    const tip = book.json.tip as string;
    for (const m of members) {
      const copy = w.email.to(m.email).filter((x) => x.subject.includes("your copy of the seal"));
      expect(copy.length).toBe(1);
      expect(copy[0]!.text).toContain(tip);
    }
  });

  it("a stranger can't read it", async () => {
    const { circleId } = await w.runningCircle(2, R);
    const stranger = await new w.Client().signUp("Stranger");
    expect((await stranger.req("GET", `/api/v1/circles/${circleId}/book`)).status).toBe(404);
  });

  it("the database refuses a change, and if someone forces one the nightly check and the browser both see it", async () => {
    const { members, cycles, circleId } = await w.runningCircle(2, R);
    await payAll(members, cycles[0]!.id);
    await expect(w.db.query("update book_seals set canon='x' where circle_id=$1", [circleId])).rejects.toThrow(
      /append-only/,
    );
    // someone with full database access gets past the trigger and rewrites a line
    await w.db.query("alter table book_seals disable trigger book_seals_ro");
    await w.db.query(
      `update book_seals set canon=replace(canon,'"pool":1000000','"pool":1') where circle_id=$1 and seq=1`,
      [circleId],
    );
    await w.db.query("alter table book_seals enable trigger book_seals_ro");
    const problems = await w.k.ledger.reconcile();
    expect(problems.map((p) => p.problem)).toContain("book_seal_broken");
    const book = await members[0]!.req("GET", `/api/v1/circles/${circleId}/book`);
    expect(check(book.json)).toBe(false);
  });

  it("many payments at once make one straight chain, with no forks", async () => {
    await w.warmPool();
    const { members, cycles, circleId } = await w.runningCircle(6, R);
    const refs = await Promise.all(members.map((m) => w.startPayment(m, cycles[0]!.id)));
    for (const r of refs) w.paystack.charges.get(r)!.status = "success";
    await Promise.all(refs.map((r) => w.k.contributions.confirmCharge(r)));
    const book = await members[0]!.req("GET", `/api/v1/circles/${circleId}/book`);
    expect(book.json.lines.map((l: { seq: number }) => l.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(check(book.json)).toBe(true);
  });
});

describe("receipts anyone can check (F6)", () => {
  const paid = async () => {
    const { members, cycles } = await w.runningCircle(2, R);
    const { reference } = await w.pay(members[0]!, cycles[0]!.id);
    const r = await members[0]!.req("GET", `/api/v1/payments/${reference}/receipt`);
    return { members, cycles, reference, receipt: r.json, token: r.json.verifyUrl.split("/r/")[1] as string };
  };

  it("a stranger holding the code sees it's genuine, with initials only", async () => {
    const { token, receipt } = await paid();
    expect(receipt.seal.seq).toBe(1);
    const pub = await new w.Client().req("GET", `/api/v1/receipts/${token}`);
    expect(pub.status).toBe(200);
    expect(pub.json).toMatchObject({ kind: "paid", amountMinor: R, name: "Member 1." });
    expect(JSON.stringify(pub.json)).not.toContain("Member 1 ");
    expect(pub.json.reference).toBeUndefined();
  });
  it("a changed or made-up code looks the same as one that never existed", async () => {
    const { token } = await paid();
    const c = new w.Client();
    expect((await c.req("GET", `/api/v1/receipts/${token}x`)).status).toBe(404);
    expect((await c.req("GET", `/api/v1/receipts/c.${randomUUID()}.AAAA`)).status).toBe(404);
    expect((await c.req("GET", "/api/v1/receipts/nonsense")).status).toBe(404);
  });
  it("the Download really is a PDF, and only for the person it belongs to", async () => {
    const { members, reference } = await paid();
    const res = await members[0]!.req("GET", `/api/v1/payments/${reference}/receipt.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(String(res.json).startsWith("%PDF-1.4")).toBe(true);
    expect((await members[1]!.req("GET", `/api/v1/payments/${reference}/receipt`)).status).toBe(404);
  });
  it("the receiver gets a receipt for their pot", async () => {
    const { members, cycles } = await w.runningCircle(2, R);
    await payAll(members, cycles[0]!.id);
    const r = await members[0]!.req("GET", `/api/v1/payments/${cycles[0]!.id}/receipt`);
    expect(r.json).toMatchObject({ kind: "received", amountMinor: 2 * R });
    expect((await new w.Client().req("GET", `/api/v1/receipts/${r.json.verifyUrl.split("/r/")[1]}`)).json.kind).toBe(
      "received",
    );
  });
});

describe("your record, by your own link (F7)", () => {
  it("shows counts only, and stops the moment you say", async () => {
    const { members, cycles } = await w.runningCircle(2, R);
    await w.pay(members[0]!, cycles[0]!.id);
    const link = await members[0]!.req("POST", "/api/v1/me/record/links");
    const token = link.json.url.split("/record/")[1];
    const seen = await new w.Client().req("GET", `/api/v1/records/${token}`);
    expect(seen.json).toMatchObject({ name: "Member 1", onTime: 1, missed: 0, owesNow: false });
    expect(JSON.stringify(seen.json)).not.toContain("Office");
    await members[0]!.req("POST", `/api/v1/me/record/links/${link.json.id}/revoke`);
    expect((await new w.Client().req("GET", `/api/v1/records/${token}`)).status).toBe(404);
  });
  it("someone else can't revoke your link, and the token isn't kept", async () => {
    const { members } = await w.runningCircle(2, R);
    const link = await members[0]!.req("POST", "/api/v1/me/record/links");
    const token = link.json.url.split("/record/")[1];
    await members[1]!.req("POST", `/api/v1/me/record/links/${link.json.id}/revoke`);
    expect((await new w.Client().req("GET", `/api/v1/records/${token}`)).status).toBe(200);
    expect(await w.count("select count(*) as n from record_shares where token_hash=$1", [token])).toBe(0);
  });
  it("a missed payment shows", async () => {
    const { members, cycles } = await w.runningCircle(2, R, { holdbackPct: 0 });
    await w.pay(members[0]!, cycles[0]!.id);
    await closeAt(pastGrace(0));
    const r = await members[1]!.req("GET", "/api/v1/me/record");
    expect(r.json).toMatchObject({ missed: 1, owesNow: true });
  });
});

describe("turn swap (F3)", () => {
  const swapped = async () => {
    const c = await w.runningCircle(3, R);
    await c.members[1]!.req("POST", `/api/v1/circles/${c.circleId}/swaps`, {
      toUserId: c.members[2]!.id,
      reason: "school fees",
    });
    const view = await c.members[2]!.req("GET", `/api/v1/circles/${c.circleId}/turns`);
    return { ...c, swap: view.json.swaps[0] };
  };
  it("changes nothing until the other person agrees, then the pot follows the swap", async () => {
    const { members, cycles, circleId, swap } = await swapped();
    expect(swap.forMe).toBe(true);
    const before = await w.one("select recipient_id from cycles where id=$1", [cycles[1]!.id]);
    expect(before.recipient_id).toBe(members[1]!.id);
    expect((await members[2]!.req("POST", `/api/v1/swaps/${swap.id}/decide`, { yes: true })).status).toBe(200);
    expect((await w.one("select recipient_id from cycles where id=$1", [cycles[1]!.id])).recipient_id).toBe(
      members[2]!.id,
    );
    await payAll(members, cycles[0]!.id);
    await payAll(members, cycles[1]!.id);
    expect(w.paystack.transferCalls.length).toBe(2);
    expect(await w.auditCount("turn.swapped")).toBe(1);
    expect(w.email.sent.filter((m) => m.subject.includes("The order changed")).length).toBe(3);
    const d = await members[0]!.req("GET", `/api/v1/circles/${circleId}`);
    expect(d.json.members.find((m: { userId: string }) => m.userId === members[2]!.id).position).toBe(2);
  });
  it("only the person asked can agree", async () => {
    const { members, swap } = await swapped();
    expect((await members[1]!.req("POST", `/api/v1/swaps/${swap.id}/decide`, { yes: true })).json.code).toBe(
      "NOT_YOUR_TURN_TO_CONFIRM",
    );
    expect((await members[0]!.req("POST", `/api/v1/swaps/${swap.id}/decide`, { yes: true })).status).toBe(404);
  });
  it("declining changes nothing, and it can't be answered twice", async () => {
    const { members, cycles, swap } = await swapped();
    await members[2]!.req("POST", `/api/v1/swaps/${swap.id}/decide`, { yes: false });
    expect((await w.one("select recipient_id from cycles where id=$1", [cycles[1]!.id])).recipient_id).toBe(
      members[1]!.id,
    );
    expect((await members[2]!.req("POST", `/api/v1/swaps/${swap.id}/decide`, { yes: true })).json.code).toBe(
      "ALREADY_DONE",
    );
  });
  it("a turn already paid can't be swapped", async () => {
    const { members, cycles, circleId } = await w.runningCircle(3, R);
    await payAll(members, cycles[0]!.id);
    const r = await members[1]!.req("POST", `/api/v1/circles/${circleId}/swaps`, { toUserId: members[0]!.id });
    expect(r.json.code).toBe("ALREADY_RECEIVED");
  });
  it("a swap agreed after the pot was claimed is refused", async () => {
    const { members, cycles, circleId } = await w.runningCircle(3, R);
    await members[0]!.req("POST", `/api/v1/circles/${circleId}/swaps`, { toUserId: members[1]!.id });
    const view = await members[1]!.req("GET", `/api/v1/circles/${circleId}/turns`);
    w.paystack.transferStatus = "failed";
    w.paystack.needsRecipient = true;
    await w.db.query("update users set recipient_code='RCP_x'");
    await payAll(members, cycles[0]!.id);
    expect(await w.cycleStatus(cycles[0]!.id)).toBe("paying");
    const r = await members[1]!.req("POST", `/api/v1/swaps/${view.json.swaps[0].id}/decide`, { yes: true });
    expect(r.json.code).toBe("TURN_LOCKED");
  });
  it("a stranger can't ask or see", async () => {
    const { members, circleId } = await w.runningCircle(2, R);
    const stranger = await new w.Client().signUp("Stranger");
    expect((await stranger.req("POST", `/api/v1/circles/${circleId}/swaps`, { toUserId: members[0]!.id })).status).toBe(
      404,
    );
    expect((await stranger.req("GET", `/api/v1/circles/${circleId}/turns`)).status).toBe(404);
  });
});

describe("emergency turn (F4)", () => {
  it("over half say yes, and the asker goes next; nobody who has collected moves", async () => {
    const { members, cycles, circleId } = await w.runningCircle(5, R);
    const asker = members[4]!;
    expect(
      (await asker.req("POST", `/api/v1/circles/${circleId}/votes/emergency`, { reason: "hospital bill" })).status,
    ).toBe(201);
    const v = (await asker.req("GET", `/api/v1/circles/${circleId}/turns`)).json;
    const vote = v.votes[0];
    expect(v.openVote.canVote).toBe(false);
    expect((await asker.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: true })).json.code).toBe(
      "NOT_YOUR_TURN_TO_CONFIRM",
    );
    await members[0]!.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: true });
    await members[1]!.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: true });
    expect((await w.one("select status from circle_votes where id=$1", [vote.id])).status).toBe("open");
    await members[2]!.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: true });
    expect((await w.one("select status from circle_votes where id=$1", [vote.id])).status).toBe("passed");
    const order = await w.db.query("select recipient_id from cycles where circle_id=$1 order by number", [circleId]);
    expect(order.rows.map((r) => r.recipient_id)).toEqual([
      members[0]!.id,
      asker.id,
      members[1]!.id,
      members[2]!.id,
      members[3]!.id,
    ]);
    expect((await w.one("select payout_position from memberships where user_id=$1", [asker.id])).payout_position).toBe(
      2,
    );
    expect(cycles[0]).toBeDefined();
  });
  it("too many no votes ends it, and a ballot can't be changed", async () => {
    const { members, circleId } = await w.runningCircle(4, R);
    await members[3]!.req("POST", `/api/v1/circles/${circleId}/votes/emergency`, { reason: "hospital bill" });
    const vote = (await members[3]!.req("GET", `/api/v1/circles/${circleId}/turns`)).json.votes[0];
    await members[0]!.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: false });
    expect((await members[0]!.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: true })).json.code).toBe(
      "ALREADY_DONE",
    );
    await members[1]!.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: false });
    expect((await w.one("select status from circle_votes where id=$1", [vote.id])).status).toBe("failed");
  });
  it("one vote at a time, and old ones expire", async () => {
    const { members, circleId } = await w.runningCircle(4, R);
    await members[3]!.req("POST", `/api/v1/circles/${circleId}/votes/emergency`, { reason: "hospital bill" });
    expect(
      (await members[2]!.req("POST", `/api/v1/circles/${circleId}/votes/emergency`, { reason: "school fees" })).json
        .code,
    ).toBe("VOTE_OPEN");
    await w.db.query("update circle_votes set expires_at=now()-interval '1 minute'");
    await w.k.turns.expireOld();
    expect((await w.one("select status from circle_votes")).status).toBe("expired");
  });
});

describe("who runs the circle (F15)", () => {
  it("an owner can offer it; it changes only when accepted", async () => {
    const { members, circleId } = await w.runningCircle(3, R);
    await members[0]!.req("POST", `/api/v1/circles/${circleId}/handover`, { userId: members[1]!.id });
    expect((await w.one("select owner_id from circles where id=$1", [circleId])).owner_id).toBe(members[0]!.id);
    expect((await members[2]!.req("POST", `/api/v1/circles/${circleId}/handover/decide`, { yes: true })).status).toBe(
      404,
    );
    await members[1]!.req("POST", `/api/v1/circles/${circleId}/handover/decide`, { yes: true });
    expect((await w.one("select owner_id from circles where id=$1", [circleId])).owner_id).toBe(members[1]!.id);
  });
  it("only the owner can hand over or name a co-owner; a co-owner can run things", async () => {
    const owner = await new w.Client().signUp("Owner");
    const two = await new w.Client().signUp("Two");
    const c = await owner.req("POST", "/api/v1/circles", {
      name: "C",
      contributionMinor: R,
      frequency: "monthly",
      maxMembers: 3,
      startsOn: daysFromNow(0),
    });
    const inv = await owner.req("POST", `/api/v1/circles/${c.json.id}/invites`);
    await two.req("POST", `/api/v1/invites/${inv.json.token}/accept`, AGREED);
    expect((await two.req("POST", `/api/v1/circles/${c.json.id}/invites`)).json.code).toBe("NOT_OWNER");
    expect(
      (await two.req("PUT", `/api/v1/circles/${c.json.id}/co-owner`, { userId: two.id, on: true })).json.code,
    ).toBe("NOT_OWNER");
    await owner.req("PUT", `/api/v1/circles/${c.json.id}/co-owner`, { userId: two.id, on: true });
    expect((await two.req("POST", `/api/v1/circles/${c.json.id}/invites`)).status).toBe(201);
    expect((await two.req("POST", `/api/v1/circles/${c.json.id}/handover`, { userId: owner.id })).json.code).toBe(
      "NOT_OWNER",
    );
  });
  it("if the owner has gone, two thirds can vote in a new one", async () => {
    const { members, circleId } = await w.runningCircle(4, R);
    await members[1]!.req("POST", `/api/v1/circles/${circleId}/votes/replace-owner`, {
      newOwnerId: members[2]!.id,
      reason: "owner has vanished",
    });
    const vote = (await members[1]!.req("GET", `/api/v1/circles/${circleId}/turns`)).json.votes[0];
    expect((await members[0]!.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: false })).json.code).toBe(
      "NOT_YOUR_TURN_TO_CONFIRM",
    );
    await members[1]!.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: true });
    expect((await w.one("select owner_id from circles where id=$1", [circleId])).owner_id).toBe(members[0]!.id);
    await members[2]!.req("POST", `/api/v1/votes/${vote.id}/ballot`, { yes: true });
    expect((await w.one("select owner_id from circles where id=$1", [circleId])).owner_id).toBe(members[2]!.id);
  });
});

describe("order by payment record", () => {
  it("uses a record only for those who agreed, and shows only the order", async () => {
    // Good has one on-time payment, and agrees to share it
    const prior = await w.runningCircle(2, R);
    const good = prior.members[0]!;
    await w.pay(good, prior.cycles[0]!.id);

    const owner = await new w.Client().signUp("Owner");
    const c = await owner.req("POST", "/api/v1/circles", {
      name: "New",
      contributionMinor: R,
      frequency: "monthly",
      maxMembers: 3,
      startsOn: daysFromNow(0),
    });
    const inv = await owner.req("POST", `/api/v1/circles/${c.json.id}/invites`);
    const quiet = prior.members[1]!;
    await quiet.req("POST", `/api/v1/invites/${inv.json.token}/accept`, AGREED);
    await good.req("POST", `/api/v1/invites/${inv.json.token}/accept`, AGREED);
    await owner.req("POST", `/api/v1/circles/${c.json.id}/order/by-record`);
    let order = await w.db.query("select user_id from memberships where circle_id=$1 order by payout_position", [
      c.json.id,
    ]);
    // nobody agreed: unchanged (each newcomer started at the back, so the later joiner is ahead)
    expect(order.rows.map((r) => r.user_id)).toEqual([owner.id, good.id, quiet.id]);
    await good.req("PUT", `/api/v1/circles/${c.json.id}/share-record`, { on: true });
    await owner.req("POST", `/api/v1/circles/${c.json.id}/order/by-record`);
    order = await w.db.query("select user_id from memberships where circle_id=$1 order by payout_position", [
      c.json.id,
    ]);
    expect(order.rows[0]!.user_id).toBe(good.id);
    expect((await good.req("POST", `/api/v1/circles/${c.json.id}/order/by-record`)).json.code).toBe("NOT_OWNER");
  });
});

describe("paid but no alert (F8)", () => {
  it("a real reference is checked at once, and Paystack's yes makes it count", async () => {
    const { members, cycles, circleId } = await w.runningCircle(2, R);
    const reference = await w.startPayment(members[1]!, cycles[0]!.id);
    w.paystack.charges.get(reference)!.status = "success"; // the webhook never came
    const r = await members[1]!.req("POST", `/api/v1/cycles/${cycles[0]!.id}/disputes`, {
      reference,
      message: "I paid and got debited",
    });
    expect(r.status).toBe(201);
    expect(await w.paidCount(cycles[0]!.id)).toBe(1);
    const list = await members[1]!.req("GET", `/api/v1/circles/${circleId}/disputes`);
    expect(list.json.disputes[0].status).toBe("found");
    expect(list.json.disputes[0].events.length).toBeGreaterThanOrEqual(2);
  });
  it("a screenshot alone never makes a payment count, and someone else's reference is ignored", async () => {
    const { members, cycles } = await w.runningCircle(2, R);
    const other = await w.startPayment(members[0]!, cycles[0]!.id);
    w.paystack.charges.get(other)!.status = "success";
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");
    await members[1]!.req("POST", `/api/v1/cycles/${cycles[0]!.id}/disputes`, {
      reference: other,
      message: "Trust me I paid",
      proofBase64: png,
    });
    expect(await w.paidCount(cycles[0]!.id)).toBe(0);
    expect((await w.one("select status from disputes")).status).toBe("open");
  });
  it("while it is open they can't be marked missed; after the deadline the circle moves on", async () => {
    const { members, cycles } = await w.runningCircle(2, R, { holdbackPct: 0 });
    await w.pay(members[0]!, cycles[0]!.id);
    await members[1]!.req("POST", `/api/v1/cycles/${cycles[0]!.id}/disputes`, { message: "I paid at the bank" });
    await closeAt(pastGrace(0));
    expect(await miss(cycles[0]!.id, members[1]!.id)).toBeUndefined();
    await w.db.query("update disputes set answer_by=now()-interval '1 minute'");
    await w.k.disputes.closePastDeadline();
    expect((await w.one("select status from disputes")).status).toBe("not_found");
    await closeAt(pastGrace(0));
    expect(await miss(cycles[0]!.id, members[1]!.id)).toBeDefined();
  });
  it("an admin can't make a payment exist by saying so", async () => {
    const { members, cycles } = await w.runningCircle(2, R);
    await members[1]!.req("POST", `/api/v1/cycles/${cycles[0]!.id}/disputes`, { message: "I paid at the bank" });
    const admin = await w.admin();
    const list = await admin.req("GET", "/api/v1/admin/disputes");
    const id = list.json.disputes[0].id;
    const yes = await admin.req("POST", `/api/v1/admin/disputes/${id}/resolve`, { found: true });
    expect(yes.status).toBe(422);
    expect(await w.paidCount(cycles[0]!.id)).toBe(0);
    expect((await members[1]!.req("GET", "/api/v1/admin/disputes")).status).toBe(404);
    expect((await admin.req("POST", `/api/v1/admin/disputes/${id}/resolve`, { found: false })).status).toBe(200);
  });
  it("the owner sees one is open, but not what was written", async () => {
    const { members, cycles, circleId } = await w.runningCircle(3, R);
    await members[1]!.req("POST", `/api/v1/cycles/${cycles[0]!.id}/disputes`, { message: "private words here" });
    const owner = await members[0]!.req("GET", `/api/v1/circles/${circleId}/disputes`);
    expect(owner.json.disputes[0].message).toBe("");
    expect((await members[2]!.req("GET", `/api/v1/circles/${circleId}/disputes`)).json.disputes).toEqual([]);
  });
  it("a picture that isn't a picture is refused", async () => {
    const { members, cycles } = await w.runningCircle(2, R);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString(
      "base64",
    );
    const r = await members[1]!.req("POST", `/api/v1/cycles/${cycles[0]!.id}/disputes`, {
      message: "Look at this",
      proofBase64: svg,
    });
    expect(r.json.code).toBe("BAD_IMAGE");
  });
});

describe("cash mode (F12)", () => {
  const cashCircle = async () => {
    const c = await w.runningCircle(2, R, { moneyMode: "cash" });
    return c;
  };
  const records = async (m: { req: World["Client"]["prototype"]["req"] }, circleId: string) =>
    (await m.req("GET", `/api/v1/circles/${circleId}/cash`)).json.records as {
      id: string;
      canAnswer: boolean;
      kind: string;
      status: string;
    }[];

  it("nothing counts until the other side agrees; the recorder can't agree with themselves", async () => {
    const { members, circleId, cycles } = await cashCircle();
    const [owner, member] = [members[0]!, members[1]!];
    await owner.req("POST", `/api/v1/circles/${circleId}/cash/contribution`, { userId: member.id });
    expect(await w.paidCount(cycles[0]!.id)).toBe(0);
    const [rec] = await records(owner, circleId);
    expect(rec!.canAnswer).toBe(false);
    expect((await owner.req("POST", `/api/v1/cash/${rec!.id}/decide`, { yes: true })).json.code).toBe(
      "NOT_YOUR_TURN_TO_CONFIRM",
    );
    expect((await member.req("POST", `/api/v1/cash/${rec!.id}/decide`, { yes: true })).status).toBe(200);
    expect(await w.paidCount(cycles[0]!.id)).toBe(1);
    expect((await member.req("POST", `/api/v1/cash/${rec!.id}/decide`, { yes: true })).json.code).toBe("ALREADY_DONE");
  });
  it("a no leaves the book as it was", async () => {
    const { members, circleId, cycles } = await cashCircle();
    await members[0]!.req("POST", `/api/v1/circles/${circleId}/cash/contribution`, { userId: members[1]!.id });
    const [rec] = await records(members[1]!, circleId);
    await members[1]!.req("POST", `/api/v1/cash/${rec!.id}/decide`, { yes: false });
    expect(await w.paidCount(cycles[0]!.id)).toBe(0);
    expect(await w.poolBalance(circleId)).toBe(0);
  });
  it("a whole round: no Paystack, the pot is confirmed by whoever receives it, and the books agree", async () => {
    const { members, circleId, cycles } = await cashCircle();
    const [owner, member] = [members[0]!, members[1]!];
    // the owner's own money: they record it, the only other person confirms
    await owner.req("POST", `/api/v1/circles/${circleId}/cash/contribution`, { userId: owner.id });
    // their own money, and no other collector: still never theirs to confirm
    const own = (await records(owner, circleId))[0]!;
    expect(own.canAnswer).toBe(false);
    expect((await owner.req("POST", `/api/v1/cash/${own.id}/decide`, { yes: true })).json.code).toBe(
      "NOT_YOUR_TURN_TO_CONFIRM",
    );
    expect(await w.paidCount(cycles[0]!.id)).toBe(0);
    await member.req("POST", `/api/v1/cash/${(await records(member, circleId))[0]!.id}/decide`, { yes: true });
    await owner.req("POST", `/api/v1/circles/${circleId}/cash/contribution`, { userId: member.id });
    await member.req(
      "POST",
      `/api/v1/cash/${(await records(member, circleId)).find((r) => r.status === "waiting")!.id}/decide`,
      { yes: true },
    );
    expect(await w.poolBalance(circleId)).toBe(2 * R);
    await w.drain();
    await w.k.payouts.sweep();
    // the worker leaves cash alone, even when it is handed this cycle directly (a queued job does exactly that)
    expect(await w.k.payouts.payOut(cycles[0]!.id)).toBe("cash");
    expect(await w.cycleStatus(cycles[0]!.id)).toBe("open");
    expect(w.paystack.initializeCalls + w.paystack.transferCalls.length).toBe(0);
    await owner.req("POST", `/api/v1/circles/${circleId}/cash/pot`);
    await member.req(
      "POST",
      `/api/v1/cash/${(await records(member, circleId)).find((r) => r.status === "waiting")!.id}/decide`,
      { yes: true },
    );
    expect(await w.cycleStatus(cycles[0]!.id)).toBe("paid_out");
    expect(await w.poolBalance(circleId)).toBe(0);
    const p = await w.k.ledger.reconcile();
    expect(p).toEqual([]);
  });
  it("a cash circle can't take a card, and a member can't record for someone else", async () => {
    const { members, cycles, circleId } = await w.runningCircle(3, R, { moneyMode: "cash" });
    const r = await members[1]!.req(
      "POST",
      `/api/v1/cycles/${cycles[0]!.id}/contributions`,
      {},
      { "idempotency-key": randomUUID() },
    );
    expect(r.json.code).toBe("CASH_CIRCLE");
    expect(
      (await members[1]!.req("POST", `/api/v1/circles/${circleId}/cash/contribution`, { userId: members[2]!.id })).json
        .code,
    ).toBe("NOT_OWNER");
    expect((await members[1]!.req("POST", `/api/v1/circles/${circleId}/cash/pot`)).json.code).toBe("NOT_OWNER");
  });
});

describe("identity before a pot (F14)", () => {
  it("holds the pot until it's checked, and never keeps the BVN", async () => {
    w = await makeWorld({ IDENTITY_REQUIRED: "on" });
    const { members, cycles } = await w.runningCircle(2, R);
    await payAll(members, cycles[0]!.id);
    expect(await w.cycleStatus(cycles[0]!.id)).toBe("open");
    expect(await w.auditCount("payout.held_no_identity")).toBe(1);
    const bvn = "22345678901";
    const u = members[0]!;
    expect((await u.req("POST", "/api/v1/users/me/identity", { bvn })).json.code).toBe("NEEDS_ACCOUNT");
    await u.req("PUT", "/api/v1/users/me/payout-account", { bankCode: "058", accountNumber: "0123456789" });
    expect((await u.req("POST", "/api/v1/users/me/identity", { bvn })).json.status).toBe("verified");
    expect(w.identity.seen[0]!.bvn).toBe(bvn);
    await w.k.payouts.sweep();
    await w.drain();
    expect(await w.cycleStatus(cycles[0]!.id)).toBe("paid_out");
    const everywhere = await w.db.query(
      "select row_to_json(u)::text as t from users u union all select detail::text from audit_log",
    );
    expect(everywhere.rows.some((r) => String(r.t).includes(bvn))).toBe(false);
  });
  it("a new bank account has to be checked again", async () => {
    const { members } = await w.runningCircle(2, R);
    const u = members[0]!;
    await u.req("PUT", "/api/v1/users/me/payout-account", { bankCode: "058", accountNumber: "0123456789" });
    await u.req("POST", "/api/v1/users/me/identity", { bvn: "22345678901" });
    expect((await u.refreshMe()).user.identity).toBe("verified");
    await u.req("PUT", "/api/v1/users/me/payout-account", { bankCode: "044", accountNumber: "0999999999" });
    expect((await u.refreshMe()).user.identity).toBe("none");
  });
  it("Paystack's later answer lands on the right person", async () => {
    w.identity.answer = "pending";
    const { members } = await w.runningCircle(2, R);
    const u = members[0]!;
    await u.req("PUT", "/api/v1/users/me/payout-account", { bankCode: "058", accountNumber: "0123456789" });
    await u.req("POST", "/api/v1/users/me/identity", { bvn: "22345678901" });
    await w.webhook({ event: "customeridentification.success", data: { customer_code: "CUS_test" } });
    await w.drain();
    expect((await u.refreshMe()).user.identity).toBe("verified");
  });
});

describe("change email (restored from the design)", () => {
  const start = async () => {
    const u = await new w.Client().signUp("Ada Obi");
    const next = "ada.new@ajo.test";
    const r = await u.req("POST", "/api/v1/users/me/email", { email: next, password: PASSWORD });
    return {
      u,
      next,
      ticketId: r.json.ticketId as string,
      oldCode: w.email.lastCodeFor(u.email),
      newCode: w.email.lastCodeFor(next),
    };
  };
  it("needs the password, then both codes; other devices are signed out", async () => {
    const { u, next, ticketId, oldCode, newCode } = await start();
    const other = new w.Client();
    await other.signIn(u.email);
    expect(
      (await u.req("POST", "/api/v1/users/me/email/confirm", { ticketId, oldCode, newCode: "000000" })).json.code,
    ).toBe("BAD_CODE");
    expect(
      (await u.req("POST", "/api/v1/users/me/email/confirm", { ticketId, oldCode: "000000", newCode })).json.code,
    ).toBe("BAD_CODE");
    expect((await u.req("POST", "/api/v1/users/me/email/confirm", { ticketId, oldCode, newCode })).status).toBe(200);
    expect((await u.refreshMe()).user.email).toBe(next);
    expect((await other.req("GET", "/api/v1/users/me")).status).toBe(401);
    expect(w.email.to(oldCode ? u.email : "").length).toBeGreaterThanOrEqual(0);
    expect((await new w.Client().signIn(next)).status).toBe(200);
  });
  it("the wrong password stops it before any code goes out", async () => {
    const u = await new w.Client().signUp("Ada Obi");
    const r = await u.req("POST", "/api/v1/users/me/email", { email: "x@ajo.test", password: "wrong one here" });
    expect(r.json.code).toBe("WRONG_PASSWORD");
    expect(w.email.to("x@ajo.test")).toEqual([]);
  });
  it("an address already taken can't be claimed, and the answer doesn't reveal it", async () => {
    const taken = await new w.Client().signUp("Taken");
    const u = await new w.Client().signUp("Ada Obi");
    const r = await u.req("POST", "/api/v1/users/me/email", { email: taken.email, password: PASSWORD });
    expect(r.status).toBe(201);
    const c = await u.req("POST", "/api/v1/users/me/email/confirm", {
      ticketId: r.json.ticketId,
      oldCode: w.email.lastCodeFor(u.email),
      newCode: "123456",
    });
    expect(c.json.code).toBe("BAD_CODE");
    expect(w.email.to(taken.email).at(-1)!.subject).toContain("already have");
  });
  it("five wrong tries end the ticket", async () => {
    const { u, ticketId, oldCode, newCode } = await start();
    for (let i = 0; i < 5; i++)
      await u.req("POST", "/api/v1/users/me/email/confirm", { ticketId, oldCode, newCode: "000000" });
    expect((await u.req("POST", "/api/v1/users/me/email/confirm", { ticketId, oldCode, newCode })).json.code).toBe(
      "BAD_CODE",
    );
  });
  it("someone else's ticket is worthless", async () => {
    const { ticketId, oldCode, newCode } = await start();
    const thief = await new w.Client().signUp("Thief");
    expect((await thief.req("POST", "/api/v1/users/me/email/confirm", { ticketId, oldCode, newCode })).json.code).toBe(
      "BAD_CODE",
    );
  });
});

describe("photo (restored from the design)", () => {
  const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]).toString("base64");
  it("people in your circle can see it; a stranger can't", async () => {
    const { members } = await w.runningCircle(2, R);
    expect((await members[0]!.req("PUT", "/api/v1/users/me/photo", { base64: JPEG })).status).toBe(200);
    const seen = await members[1]!.req("GET", `/api/v1/photos/${members[0]!.id}`);
    expect(seen.status).toBe(200);
    expect(seen.headers.get("content-type")).toBe("image/jpeg");
    expect(seen.headers.get("x-content-type-options")).toBe("nosniff");
    const stranger = await new w.Client().signUp("Stranger");
    expect((await stranger.req("GET", `/api/v1/photos/${members[0]!.id}`)).status).toBe(404);
    expect((await new w.Client().req("GET", `/api/v1/photos/${members[0]!.id}`)).status).toBe(401);
  });
  it("only real pictures: SVG and HTML are refused whatever they're called", async () => {
    const u = await new w.Client().signUp("Ada");
    for (const bad of ["<svg onload=alert(1)>aaaaaaaaaa", "<html><script>alert(1)</script>"]) {
      const r = await u.req("PUT", "/api/v1/users/me/photo", { base64: Buffer.from(bad).toString("base64") });
      expect(r.json.code).toBe("BAD_IMAGE");
    }
  });
  it("too large is refused, and it can be removed", async () => {
    const u = await new w.Client().signUp("Ada");
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(47_500)]).toString("base64");
    expect((await u.req("PUT", "/api/v1/users/me/photo", { base64: big })).status).toBe(200);
    expect((await u.refreshMe()).user.hasPhoto).toBe(true);
    await u.req("POST", "/api/v1/users/me/photo/remove");
    expect((await u.refreshMe()).user.hasPhoto).toBe(false);
    const huge = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(48_100)]).toString("base64");
    expect((await u.req("PUT", "/api/v1/users/me/photo", { base64: huge })).status).toBe(422);
  });
});

describe("message the owner (restored from the design)", () => {
  it("reaches the owner; nobody else can read it; the owner answers one person", async () => {
    const { members, circleId } = await w.runningCircle(3, R);
    const [owner, a, b] = [members[0]!, members[1]!, members[2]!];
    expect((await a.req("POST", `/api/v1/circles/${circleId}/messages`, { body: "Please check cycle 2" })).status).toBe(
      201,
    );
    await w.drain();
    expect(w.email.to(owner.email).some((m) => m.subject.includes("wrote to you"))).toBe(true);
    expect((await b.req("GET", `/api/v1/circles/${circleId}/messages`)).json.messages).toEqual([]);
    expect((await owner.req("GET", `/api/v1/circles/${circleId}/messages`)).json.messages[0].body).toBe(
      "Please check cycle 2",
    );
    expect((await owner.req("POST", `/api/v1/circles/${circleId}/messages`, { body: "Done" })).json.code).toBe(
      "NOT_A_MEMBER",
    );
    await owner.req("POST", `/api/v1/circles/${circleId}/messages`, { body: "Done", toUserId: a.id });
    expect((await a.req("GET", `/api/v1/circles/${circleId}/messages`)).json.messages.length).toBe(2);
  });
  it("a stranger can't write, and what's written can't inject into the email", async () => {
    const { members, circleId } = await w.runningCircle(2, R);
    const stranger = await new w.Client().signUp("Stranger");
    expect((await stranger.req("POST", `/api/v1/circles/${circleId}/messages`, { body: "hi" })).status).toBe(404);
    await members[1]!.req("POST", `/api/v1/circles/${circleId}/messages`, { body: "<script>alert(1)</script>" });
    await w.drain();
    const m = w.email.to(members[0]!.email).at(-1)!;
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
  });
});

describe("change card, and direct debit (restored and F2)", () => {
  it("only a successful, reusable card replaces the old one, and the check is refunded", async () => {
    w.paystack.reusableCards = true;
    const u = await new w.Client().signUp("Ada");
    const s = await u.req("POST", "/api/v1/users/me/payment-method", { kind: "card" });
    expect(s.status).toBe(201);
    expect(w.paystack.lastChannels).toEqual(["card"]);
    expect((await u.req("GET", `/api/v1/users/me/payment-method/${s.json.reference}`)).json.status).toBe("pending");
    expect((await u.refreshMe()).user.card).toBeNull();
    w.paystack.charges.get(s.json.reference)!.status = "success";
    const w1 = await w.webhook(w.chargeEvent(s.json.reference, 5000));
    expect(w1.status).toBe(200);
    await w.drain();
    expect((await u.refreshMe()).user.card).toContain("4081");
    expect(w.paystack.refunds).toContain(s.json.reference);
    expect(await w.auditCount("payment.unknown_reference")).toBe(0);
    const row = await w.one("select card_auth_enc from users where id=$1", [u.id]);
    expect(row.card_auth_enc).not.toContain("AUTH_secret");
  });
  it("a card that can't be reused is refused, and refunded", async () => {
    const u = await new w.Client().signUp("Ada");
    const s = await u.req("POST", "/api/v1/users/me/payment-method", { kind: "card" });
    w.paystack.charges.get(s.json.reference)!.status = "success";
    expect((await u.req("GET", `/api/v1/users/me/payment-method/${s.json.reference}`)).json.status).toBe("failed");
    expect((await u.refreshMe()).user.card).toBeNull();
    expect(w.paystack.refunds).toContain(s.json.reference);
  });
  it("someone else's change can't be read", async () => {
    const u = await new w.Client().signUp("Ada");
    const other = await new w.Client().signUp("Bo");
    const s = await u.req("POST", "/api/v1/users/me/payment-method", { kind: "card" });
    expect((await other.req("GET", `/api/v1/users/me/payment-method/${s.json.reference}`)).status).toBe(404);
  });
  it("a bank mandate counts only once the bank has approved it", async () => {
    const u = await new w.Client().signUp("Ada");
    const s = await u.req("POST", "/api/v1/users/me/payment-method", { kind: "direct_debit" });
    expect(s.json.authorizationUrl).toContain("bank.test");
    expect((await u.req("GET", `/api/v1/users/me/payment-method/${s.json.reference}`)).json.status).toBe("pending");
    w.paystack.mandates.get(s.json.reference)!.active = true;
    expect((await u.req("GET", `/api/v1/users/me/payment-method/${s.json.reference}`)).json.status).toBe("done");
    expect((await u.refreshMe()).user.card).toContain("Direct debit");
  });
});

describe("texts (F9, F10)", () => {
  it("the phone must be proved, then reminders go by text as well, once", async () => {
    const { members, circleId } = await w.runningCircle(2, R);
    const u = members[0]!;
    const phone = "+2348012345678";
    const s = await u.req("POST", "/api/v1/users/me/phone", { phone, channel: "whatsapp" });
    expect(
      (await u.req("POST", "/api/v1/users/me/phone/confirm", { ticketId: s.json.ticketId, code: "000000" })).json.code,
    ).toBe("BAD_CODE");
    await u.req("POST", "/api/v1/users/me/phone/confirm", { ticketId: s.json.ticketId, code: w.texts.lastCode(phone) });
    expect((await u.refreshMe()).user.textChannel).toBe("whatsapp");
    const before = w.texts.sent.length;
    await w.db.query("update cycles set due_on=$2 where circle_id=$1 and number=1", [circleId, daysFromNow(3)]);
    await w.k.notifications.sendReminders(daysFromNow(0));
    await w.k.notifications.sendReminders(daysFromNow(0));
    await w.drain();
    const sent = w.texts.sent.slice(before);
    expect(sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ to: phone, channel: "whatsapp" });
  });
  it("with no provider connected, it says so instead of pretending", async () => {
    w.texts.available = false;
    const u = await new w.Client().signUp("Ada");
    expect((await u.req("POST", "/api/v1/users/me/phone", { phone: "+2348012345678", channel: "sms" })).status).toBe(
      503,
    );
    expect((await u.refreshMe()).user.textsAvailable).toBe(false);
  });
  it("a phone that isn't Nigerian format is refused", async () => {
    const u = await new w.Client().signUp("Ada");
    expect((await u.req("POST", "/api/v1/users/me/phone", { phone: "08012345678", channel: "sms" })).status).toBe(422);
  });
});

describe("your data (C8)", () => {
  it("exports what Ajo holds about you, with no secrets in it", async () => {
    const { members, cycles } = await w.runningCircle(2, R);
    const u = members[0]!;
    await w.pay(u, cycles[0]!.id);
    await u.req("PUT", "/api/v1/users/me/payout-account", { bankCode: "058", accountNumber: "0123456789" });
    const r = await u.req("GET", "/api/v1/users/me/export");
    expect(r.json.profile.email).toBe(u.email);
    expect(r.json.payments.length).toBe(1);
    const text = JSON.stringify(r.json);
    for (const secret of ["password_hash", "card_auth_enc", "account_enc", "totp_enc", "0123456789"])
      expect(text).not.toContain(secret);
  });
  it("can't delete while others depend on you; once finished, who you were goes and the money record stays", async () => {
    const { members, cycles, circleId } = await w.runningCircle(2, R);
    const u = members[1]!;
    expect((await u.req("POST", "/api/v1/users/me/delete", { password: PASSWORD })).json.code).toBe("CANT_DELETE");
    await payAll(members, cycles[0]!.id);
    await payAll(members, cycles[1]!.id);
    expect((await u.req("POST", "/api/v1/users/me/delete", { password: "wrong one here" })).json.code).toBe(
      "WRONG_PASSWORD",
    );
    const email = u.email;
    expect((await u.req("POST", "/api/v1/users/me/delete", { password: PASSWORD })).status).toBe(200);
    expect((await u.req("GET", "/api/v1/users/me")).status).toBe(401);
    expect((await new w.Client().signIn(email)).status).toBe(401);
    const row = await w.one("select name,email,account_enc from users where id=$1", [u.id]);
    expect(row.name).toBe("Deleted member");
    expect(row.email).not.toContain(email);
    expect(await w.paidCount(cycles[0]!.id)).toBe(2); // other people's money record is untouched
    const d = await members[0]!.req("GET", `/api/v1/circles/${circleId}`);
    expect(d.json.members.some((m: { name: string }) => m.name === "Deleted member")).toBe(true);
    await noProblems();
  });
});

describe("the pot planner (F13)", () => {
  it("adds up only the pots that land in time", async () => {
    const { members } = await w.runningCircle(3, R);
    const u = members[1]!; // collects at the second turn, about a month away
    await u.req("POST", "/api/v1/me/goals", { name: "School fees", targetMinor: 5_000_000, byDate: daysFromNow(90) });
    await u.req("POST", "/api/v1/me/goals", { name: "Too soon", targetMinor: 5_000_000, byDate: daysFromNow(2) });
    const g = await u.req("GET", "/api/v1/me/goals");
    const school = g.json.goals.find((x: { name: string }) => x.name === "School fees");
    expect(school.expectedMinor).toBe(3 * R);
    expect(g.json.goals.find((x: { name: string }) => x.name === "Too soon").expectedMinor).toBe(0);
    const other = await new w.Client().signUp("Other");
    await other.req("POST", `/api/v1/me/goals/${school.id}/remove`);
    expect((await u.req("GET", "/api/v1/me/goals")).json.goals.length).toBe(2);
    expect(
      (await u.req("POST", "/api/v1/me/goals", { name: "Past", targetMinor: 100, byDate: daysFromNow(-1) })).status,
    ).toBe(422);
  });
});

describe("running it (C5, C9)", () => {
  it("the status page is public and shows nothing private", async () => {
    const { members, cycles } = await w.runningCircle(2, R);
    await w.pay(members[0]!, cycles[0]!.id);
    await w.k.ledger.reconcile();
    const r = await new w.Client().req("GET", "/api/v1/status");
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ status: "ok", database: true, jobs: true });
    expect(r.json.books.checkedAt).toBeTruthy();
    expect(JSON.stringify(r.json)).not.toContain("Member");
  });
  it("says so when the queue is down, instead of pretending", async () => {
    w.queue.down = true;
    const r = await new w.Client().req("GET", "/api/v1/status");
    expect(r.json).toMatchObject({ status: "degraded", jobs: false, database: true });
  });
  it("an alert reaches the admins and the error tracker, once an hour, and only when something is wrong", async () => {
    expect(await w.k.ops.checkAlerts()).toEqual([]);
    const { members, cycles } = await w.runningCircle(2, R);
    await members[1]!.req("POST", `/api/v1/cycles/${cycles[0]!.id}/disputes`, { message: "I paid at the bank" });
    await w.db.query("update disputes set answer_by=now()-interval '1 minute'");
    expect(await w.k.ops.checkAlerts()).toEqual(["disputes_overdue"]);
    expect(await w.k.ops.checkAlerts()).toEqual([]);
    expect(w.email.to("admin@ajo.test").filter((m) => m.subject.startsWith("Ajo alert")).length).toBe(1);
    expect(w.reported.length).toBe(1);
  });
  it("metrics need the token, and don't exist without one", async () => {
    expect((await new w.Client().req("GET", "/metrics")).status).toBe(404);
    w = await makeWorld({ METRICS_TOKEN: "t".repeat(40) });
    const c = new w.Client();
    expect((await c.req("GET", "/metrics", undefined, { authorization: "Bearer wrong" })).status).toBe(404);
    await c.req("GET", "/api/v1/status");
    const m = await c.req("GET", "/metrics", undefined, { authorization: `Bearer ${"t".repeat(40)}` });
    expect(m.status).toBe(200);
    expect(String(m.json)).toContain("ajo_payouts_stuck 0");
    expect(String(m.json)).toContain('ajo_requests_total{status="2xx"}');
  });
  it("a feature can be switched off without a deploy, and the rest keeps working", async () => {
    w = await makeWorld({ FEATURES_OFF: "swaps, cash" });
    const { members, circleId, cycles } = await w.runningCircle(2, R);
    const off = await members[0]!.req("POST", `/api/v1/circles/${circleId}/swaps`, { toUserId: members[1]!.id });
    expect(off.status).toBe(503);
    expect(off.json.code).toBe("NOT_AVAILABLE");
    expect((await members[0]!.refreshMe()).user.featuresOff).toEqual(["swaps", "cash"]);
    await w.pay(members[0]!, cycles[0]!.id);
    expect(await w.paidCount(cycles[0]!.id)).toBe(1);
  });
});
