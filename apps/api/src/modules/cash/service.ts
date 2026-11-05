import type { CashRecordDto } from "@ajo/shared";
import type { Config } from "../../config.js";
import { audit } from "../../kernel/audit.js";
import { type Db, type Q, tx } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import type { LedgerRepository } from "../ledger/repository.js";
import { mail } from "../notifications/templates.js";
import type { NotificationService } from "../notifications/service.js";
import type { ProtectionService } from "../protection/service.js";
import type { ProtectionRepository } from "../protection/repository.js";
import type { CashRepository, CashRow } from "./repository.js";

/**
 * For the market esusu: real money in real hands, with the collector still in charge. Ajo never holds this
 * money. It holds the record, and nothing goes on the record until the other person says it happened.
 * "cash_in_hand" in the books is what the collector should be holding right now.
 */
export class CashService {
  constructor(
    private readonly db: Db,
    private readonly repo: CashRepository,
    private readonly ledger: LedgerRepository,
    private readonly protection: ProtectionService,
    private readonly protectionRepo: ProtectionRepository,
    private readonly notifications: NotificationService,
    private readonly cfg: Config,
  ) {}

  private url(circleId: string) {
    return `${this.cfg.APP_URL}/circles/${circleId}/cash`;
  }
  private async cashCircle(q: Q, circleId: string, userId: string) {
    const c = await this.repo.circleFor(q, circleId, userId);
    if (!c) throw new AppError("NOT_FOUND");
    if (c.money_mode !== "cash") throw new AppError("VALIDATION", "This circle doesn't run on cash");
    return c;
  }
  private isCollector(c: { owner_id: string; role: string }, userId: string) {
    return c.owner_id === userId || c.role === "co_owner";
  }

  /** The collector records a member's money, or the member records handing it over. Either way the other must agree. */
  async recordContribution(circleId: string, byId: string, memberId: string) {
    await tx(this.db, async (q) => {
      const c = await this.cashCircle(q, circleId, byId);
      if (c.status !== "running") throw new AppError("CYCLE_CLOSED");
      if (byId !== memberId && !this.isCollector(c, byId)) throw new AppError("NOT_OWNER");
      const people = await this.repo.people(q, circleId);
      const member = people.find((p) => p.id === memberId);
      if (!member) throw new AppError("NOT_A_MEMBER");
      const debt = await this.repo.oldestDebt(q, circleId, memberId);
      const current = await this.repo.currentCycle(q, circleId);
      const cycleId = debt?.cycle_id ?? current?.id;
      if (!cycleId) throw new AppError("CYCLE_CLOSED");
      if (await this.repo.hasPaid(q, cycleId, memberId)) throw new AppError("ALREADY_PAID");
      const id = await this.repo.insert(q, {
        circleId,
        cycleId,
        kind: "contribution",
        userId: memberId,
        amountMinor: debt?.owed_minor ?? c.contribution_minor,
        missedId: debt?.id ?? null,
        recordedBy: byId,
      });
      if (!id) throw new AppError("ALREADY_DONE", "This is already waiting for an answer");
      await audit(q, "cash.recorded", id, { memberId, kind: "contribution" }, byId);
      await this.askOtherSide(q, c.name, circleId, id, memberId, byId, people);
    });
  }

  /** The collector hands the pot over, when everyone in the round is settled. Anything the receiver owes comes off first. */
  async recordPot(circleId: string, byId: string) {
    await tx(this.db, async (q) => {
      const c = await this.cashCircle(q, circleId, byId);
      if (!this.isCollector(c, byId)) throw new AppError("NOT_OWNER");
      const y = await this.repo.currentCycle(q, circleId);
      if (!y || y.status !== "open") throw new AppError("CYCLE_CLOSED");
      if (!(await this.repo.allSettled(q, y.id)))
        throw new AppError("VALIDATION", "Someone in this round hasn't been recorded yet");
      const pot = await this.repo.potOf(q, y.id);
      if (pot <= 0) throw new AppError("VALIDATION", "Nothing was paid this round");
      const id = await this.repo.insert(q, {
        circleId,
        cycleId: y.id,
        kind: "pot",
        userId: y.recipient_id,
        amountMinor: pot,
        missedId: null,
        recordedBy: byId,
      });
      if (!id) throw new AppError("ALREADY_DONE", "This is already waiting for an answer");
      await audit(q, "cash.recorded", id, { kind: "pot", amountMinor: pot }, byId);
      await this.askOtherSide(q, c.name, circleId, id, y.recipient_id, byId, await this.repo.people(q, circleId));
    });
  }

  private async askOtherSide(
    q: Q,
    circle: string,
    circleId: string,
    recordId: string,
    memberId: string,
    byId: string,
    people: { id: string; email: string; role: string }[],
  ) {
    const who = byId === memberId ? people.filter((p) => p.id !== byId) : people.filter((p) => p.id === memberId);
    for (const p of who) {
      await this.notifications.enqueue(
        q,
        "cash",
        `cash:${recordId}:${p.id}`,
        (p as { email: string }).email,
        mail.cashToConfirm({ circle, url: this.url(circleId) }),
      );
    }
  }

  /**
   * Who may confirm: never the person who recorded it. If a member recorded their own money, it has to be someone
   * who could have received it: a collector, or failing that anyone else in the circle.
   */
  private mayConfirm(
    r: CashRow,
    userId: string,
    c: { owner_id: string; role: string },
    people: { id: string; role: string }[],
  ) {
    if (userId === r.recorded_by) return false;
    if (r.recorded_by !== r.user_id) return userId === r.user_id;
    const collectors = people.filter((p) => (p.id === c.owner_id || p.role === "co_owner") && p.id !== r.recorded_by);
    return collectors.length ? collectors.some((p) => p.id === userId) : true;
  }

  async decide(recordId: string, userId: string, yes: boolean) {
    await tx(this.db, async (q) => {
      const r = await this.repo.find(q, recordId, true);
      if (!r) throw new AppError("NOT_FOUND");
      const c = await this.repo.circleFor(q, r.circle_id, userId);
      if (!c) throw new AppError("NOT_FOUND");
      const people = await this.repo.people(q, r.circle_id);
      if (r.status !== "waiting") throw new AppError("ALREADY_DONE");
      if (!this.mayConfirm(r, userId, c, people)) throw new AppError("NOT_YOUR_TURN_TO_CONFIRM");
      await this.repo.decide(q, recordId, yes ? "confirmed" : "denied", userId);
      await audit(q, yes ? "cash.confirmed" : "cash.denied", recordId, { kind: r.kind }, userId);
      if (!yes) return;
      if (r.kind === "contribution") await this.applyContribution(q, r);
      else if (r.kind === "pot") await this.applyPot(q, r, c.owner_id);
      else await this.applyMakeup(q, r);
    });
  }

  private async applyContribution(q: Q, r: CashRow) {
    const y = await this.repo.cycle(q, r.cycle_id);
    const payer = await this.repo.payerName(q, r.user_id);
    const id = await this.repo.insertPaidContribution(q, {
      id: r.id,
      cycleId: r.cycle_id,
      userId: r.user_id,
      amountMinor: r.amount_minor,
    });
    await this.ledger.post(q, {
      kind: "contribution",
      reference: `contribution:${id}`,
      memo: `${payer} paid in cash, cycle ${y.number}`,
      legs: [
        { kind: "cash_in_hand", circleId: r.circle_id, amountMinor: r.amount_minor },
        { kind: "circle_pool", circleId: r.circle_id, amountMinor: -r.amount_minor },
      ],
    });
    await audit(
      q,
      "contribution.paid",
      id,
      { reference: `cash_${r.id}`, amountMinor: r.amount_minor, cash: true },
      r.user_id,
    );
    const miss = await this.protectionRepo.missFor(q, r.cycle_id, r.user_id, true);
    if (!miss) return;
    const owe = await this.protection.latePayment(q, miss, r.amount_minor, y.status === "paid_out", {
      payer,
      number: y.number,
      mode: "cash",
    });
    if (owe) {
      // the money is with the collector: the person who was short has to agree they got it
      const owner = (await this.repo.circleFor(q, r.circle_id, r.user_id))!.owner_id;
      await this.repo.insert(q, {
        circleId: r.circle_id,
        cycleId: r.cycle_id,
        kind: "makeup",
        userId: owe.creditorId,
        amountMinor: owe.amount,
        missedId: owe.missedId,
        recordedBy: owner,
      });
    }
  }

  private async applyPot(q: Q, r: CashRow, ownerId: string) {
    const y = await this.repo.cycle(q, r.cycle_id);
    const name = await this.repo.payerName(q, r.user_id);
    // whatever the receiver owes in this circle comes out, and the person owed has to confirm getting it
    let left = r.amount_minor;
    for (const debt of await this.protectionRepo.openDebts(q, r.circle_id, r.user_id)) {
      const take = Math.min(debt.owed_minor, left);
      if (take <= 0) break;
      await this.repo.insert(q, {
        circleId: r.circle_id,
        cycleId: debt.cycle_id,
        kind: "makeup",
        userId: debt.creditor_id,
        amountMinor: take,
        missedId: debt.id,
        recordedBy: ownerId,
      });
      await this.protectionRepo.reduceOwed(q, debt.id, take, "from_pot");
      left -= take;
    }
    if (!(await this.repo.closePot(q, r.cycle_id, left, r.amount_minor - left))) throw new AppError("CYCLE_CLOSED");
    await this.ledger.post(q, {
      kind: "payout",
      reference: `payout:${r.cycle_id}:1`,
      memo: `Pot handed to ${name} in cash, cycle ${y.number}`,
      legs: [
        { kind: "circle_pool", circleId: r.circle_id, amountMinor: left },
        { kind: "cash_in_hand", circleId: r.circle_id, amountMinor: -left },
      ],
    });
    await audit(q, "payout.sent", r.cycle_id, { potMinor: left, recipientId: r.user_id, cash: true });
    await this.repo.finishIfDone(q, r.circle_id);
    await this.protection.sendSeal(q, r.circle_id, r.cycle_id, y.number);
  }

  private async applyMakeup(q: Q, r: CashRow) {
    const name = await this.repo.payerName(q, r.user_id);
    await this.ledger.post(q, {
      kind: "makeup",
      reference: `cash-makeup:${r.id}`,
      memo: `Money owed handed to ${name} in cash`,
      legs: [
        { kind: "circle_pool", circleId: r.circle_id, amountMinor: r.amount_minor },
        { kind: "cash_in_hand", circleId: r.circle_id, amountMinor: -r.amount_minor },
      ],
    });
  }

  async list(circleId: string, userId: string): Promise<CashRecordDto[]> {
    const c = await this.cashCircle(this.db, circleId, userId);
    const people = await this.repo.people(this.db, circleId);
    const rows = await this.repo.list(this.db, circleId);
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      number: r.number,
      userName: r.user_name,
      recordedByName: r.recorded_by_name,
      amountMinor: r.amount_minor,
      status: r.status,
      at: new Date(r.created_at).toISOString(),
      canAnswer: r.status === "waiting" && this.mayConfirm(r, userId, c, people),
    }));
  }
}
