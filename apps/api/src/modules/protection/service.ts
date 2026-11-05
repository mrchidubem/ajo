import { holdbackMinor } from "@ajo/shared";
import type { Config } from "../../config.js";
import { audit } from "../../kernel/audit.js";
import { todayInLagos } from "../../kernel/dates.js";
import { type Db, type Q, tx } from "../../kernel/db.js";
import type { Logger } from "../../kernel/logger.js";
import type { JobQueue } from "../../kernel/ports.js";
import type { CircleRepository } from "../circles/repository.js";
import type { LedgerRepository } from "../ledger/repository.js";
import { type NotificationService, wants } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { MissRow, OverdueMember, ProtectionRepository } from "./repository.js";

/**
 * The answer to "what if someone stops paying?".
 *
 * After the grace days a cycle stops waiting. Each unpaid member's money is taken from what was held back from
 * their own pot; whatever that can't cover is recorded as a debt to the person who was short, and the pot goes out.
 * A debtor who hasn't received yet moves to the back, and the debt comes out of their pot first. A debtor can't
 * join or start another circle until it is paid. Nothing here spends money anyone else put in.
 */
export class ProtectionService {
  constructor(
    private readonly db: Db,
    private readonly repo: ProtectionRepository,
    private readonly ledger: LedgerRepository,
    private readonly circles: CircleRepository,
    private readonly notifications: NotificationService,
    private readonly queue: JobQueue,
    private readonly log: Logger,
    private readonly cfg: Config,
  ) {}

  private url(circleId: string) {
    return `${this.cfg.APP_URL}/circles/${circleId}`;
  }

  /** Runs daily and with the payout sweep. Safe to run any number of times: one row per member per cycle. */
  async closeOverdue(today = todayInLagos()) {
    const rows = await this.repo.overdueUnpaid(this.db, today);
    const cycles = new Set<string>();
    for (const row of rows) {
      await this.recordMiss(row);
      cycles.add(row.cycle_id);
    }
    for (const id of cycles) {
      await this.queue.enqueue("payouts", id, { v: 1, id }).catch((e) => this.log.warn({ err: e }, "could not queue"));
    }
    await this.kickSends();
    return rows.length;
  }

  private recordMiss(r: OverdueMember) {
    return tx(this.db, async (q) => {
      await this.repo.lockCircle(q, r.circle_id);
      if (await this.repo.hasPaid(q, r.cycle_id, r.user_id)) return;
      const own = r.user_id === r.recipient_id;
      const amount = r.contribution_minor;
      const covered = own ? 0 : Math.min(await this.repo.holdback(q, r.circle_id, r.user_id, true), amount);
      const owed = amount - covered;
      const settled = own || owed === 0;
      const id = await this.repo.insertMiss(q, {
        circleId: r.circle_id,
        cycleId: r.cycle_id,
        userId: r.user_id,
        creditorId: r.recipient_id,
        amountMinor: amount,
        coveredMinor: covered,
        // missing your own pot's share just makes your own pot smaller, so nobody is owed
        owedMinor: own ? amount : owed,
        status: settled ? "settled" : "open",
        how: own ? "own_pot" : owed === 0 ? "holdback" : null,
      });
      if (!id) return;
      if (covered > 0) {
        await this.ledger.post(q, {
          kind: "default_cover",
          reference: `cover:${id}`,
          memo: `${r.user_name} missed cycle ${r.number}, covered from what was held back`,
          legs: [
            { kind: "circle_holdback", circleId: r.circle_id, amountMinor: covered },
            { kind: "circle_pool", circleId: r.circle_id, amountMinor: -covered },
          ],
        });
        await this.repo.addCovered(q, r.circle_id, r.user_id, covered);
      }
      await audit(q, "payment.missed", id, { cycleId: r.cycle_id, userId: r.user_id, covered, owed: own ? 0 : owed });

      const moved = own ? false : await this.moveToBack(q, r.circle_id, r.number, r.user_id);
      if (wants(r.notify, "reminders")) {
        await this.notifications.enqueue(
          q,
          "missed",
          `missed:${id}`,
          r.email,
          mail.missed({
            circle: r.name,
            cycle: r.number,
            covered,
            owed: own ? 0 : owed,
            moved,
            own,
            url: this.url(r.circle_id),
          }),
        );
      }
      if (!own && owed > 0 && wants(r.recipient_notify, "payouts")) {
        await this.notifications.enqueue(
          q,
          "pot-short",
          `pot-short:${id}`,
          r.recipient_email,
          mail.potShort({ circle: r.name, cycle: r.number, owed, url: this.url(r.circle_id) }),
        );
      }
      if (!own) await this.releaseExcess(q, r.circle_id, r.user_id);
    });
  }

  /** Later turns only. A turn already paid out, or the current one, never changes. */
  private async moveToBack(q: Q, circleId: string, currentNumber: number, userId: string) {
    const future = await this.circles.futureTurns(q, circleId, currentNumber);
    const mine = future.findIndex((t) => t.recipient_id === userId);
    if (mine < 0 || mine === future.length - 1) return false;
    const order = future.map((t) => t.recipient_id);
    order.splice(mine, 1);
    order.push(userId);
    await this.circles.applyFutureOrder(q, circleId, future, order);
    await audit(q, "circle.moved_to_back", circleId, { userId, reason: "missed payment" });
    return true;
  }

  /**
   * A payment landed for a cycle already marked missed. Anything above what was owed puts cover back.
   * If the pot has gone, the rest goes to whoever was short; if not, it simply joins the pot.
   */
  async latePayment(
    q: Q,
    m: MissRow,
    amountMinor: number,
    potFrozen: boolean,
    names: { payer: string; number: number; mode: "online" | "cash" },
  ) {
    const restore = Math.min(Math.max(0, amountMinor - m.owed_minor), m.covered_minor);
    if (restore > 0) {
      await this.ledger.post(q, {
        kind: "default_uncover",
        reference: `uncover:${m.id}`,
        memo: `${names.payer} paid cycle ${names.number} late, cover put back`,
        legs: [
          { kind: "circle_pool", circleId: m.circle_id, amountMinor: restore },
          { kind: "circle_holdback", circleId: m.circle_id, amountMinor: -restore },
        ],
      });
      await this.repo.addCovered(q, m.circle_id, m.user_id, -restore);
    }
    const rest = amountMinor - restore;
    await this.repo.settleLate(q, m.id, m.covered_minor - restore);
    await audit(q, "payment.paid_late", m.id, { amountMinor, restore });
    if (!potFrozen || rest <= 0) return null;
    if (names.mode === "cash") return { creditorId: m.creditor_id, amount: rest, missedId: m.id };
    await this.pay(q, {
      circleId: m.circle_id,
      userId: m.creditor_id,
      amount: rest,
      reason: "makeup",
      missedId: m.id,
      source: "circle_pool",
      memo: `${names.payer}'s late payment for cycle ${names.number} passed on`,
    });
    return null;
  }

  /** Whether a late success can still count, or the debt was already paid some other way. */
  alreadyRecovered(m: MissRow) {
    return m.status === "settled" && (m.settled_how === "from_pot" || m.settled_how === "holdback_end");
  }

  /**
   * Freezes what a pot pays, once, on its first claim. Holdback first, then whatever the receiver owes in this
   * circle. A retry reuses these numbers, so a member can never be paid a different amount the second time.
   */
  async settlePot(
    q: Q,
    c: {
      id: string;
      circle_id: string;
      number: number;
      recipient_id: string;
      recipient_name: string;
      pot_minor: number;
    },
  ) {
    const rules = await this.repo.circleRules(q, c.circle_id);
    const later = await this.repo.cyclesAfter(q, c.circle_id, c.number);
    const hold = holdbackMinor(c.pot_minor, rules.holdback_pct, later * rules.contribution_minor);
    let left = c.pot_minor - hold;
    for (const debt of await this.repo.openDebts(q, c.circle_id, c.recipient_id)) {
      const take = Math.min(debt.owed_minor, left);
      if (take <= 0) break;
      if (debt.creditor_id !== c.recipient_id) {
        await this.pay(q, {
          circleId: c.circle_id,
          userId: debt.creditor_id,
          amount: take,
          reason: "makeup",
          missedId: debt.id,
          source: "circle_pool",
          memo: `${c.recipient_name}'s debt paid from their pot, cycle ${c.number}`,
        });
      }
      await this.repo.reduceOwed(q, debt.id, take, "from_pot");
      left -= take;
    }
    if (hold > 0) {
      await this.ledger.post(q, {
        kind: "holdback",
        reference: `holdback:${c.id}`,
        memo: `Held back from ${c.recipient_name}'s pot until they finish paying`,
        legs: [
          { kind: "circle_pool", circleId: c.circle_id, amountMinor: hold },
          { kind: "circle_holdback", circleId: c.circle_id, amountMinor: -hold },
        ],
      });
      await this.repo.addHeld(q, c.circle_id, c.recipient_id, hold);
    }
    return { netMinor: left, holdbackMinor: hold, deductedMinor: c.pot_minor - hold - left };
  }

  /**
   * Keeps only what the member can still fail to pay. Anything above that pays their debts first, then goes home.
   * Called after every payment, every missed payment, and when a circle ends.
   */
  async releaseExcess(q: Q, circleId: string, userId: string) {
    const available = await this.repo.holdback(q, circleId, userId, true);
    if (available <= 0) return;
    const rules = await this.repo.circleRules(q, circleId);
    const stillToPay = (await this.repo.cyclesStillToPay(q, circleId, userId)) * rules.contribution_minor;
    let free = available - Math.min(available, stillToPay);
    if (free <= 0) return;
    const name = await this.repo.nameOf(q, userId);
    for (const debt of await this.repo.openDebts(q, circleId, userId)) {
      const take = Math.min(debt.owed_minor, free);
      if (take <= 0) break;
      await this.pay(q, {
        circleId,
        userId: debt.creditor_id,
        amount: take,
        reason: "makeup",
        missedId: debt.id,
        source: "circle_holdback",
        memo: `${name}'s debt paid from what was held back`,
      });
      await this.repo.reduceOwed(q, debt.id, take, "holdback_end");
      await this.repo.addReleased(q, circleId, userId, take);
      free -= take;
    }
    if (free <= 0) return;
    await this.pay(q, {
      circleId,
      userId,
      amount: free,
      reason: "holdback_release",
      missedId: null,
      source: "circle_holdback",
      memo: `Held-back money going home to ${name}`,
    });
    await this.repo.addReleased(q, circleId, userId, free);
  }

  /** When the last cycle closes, everyone's held money is settled. */
  async releaseAllIfFinished(q: Q, circleId: string) {
    if ((await this.repo.cyclesOpen(q, circleId)) > 0) return;
    for (const userId of await this.repo.memberIds(q, circleId)) await this.releaseExcess(q, circleId, userId);
  }

  /** The ledger moves now, in this transaction; the payout worker sends the transfer afterwards. */
  private async pay(
    q: Q,
    o: {
      circleId: string;
      userId: string;
      amount: number;
      reason: "makeup" | "holdback_release";
      missedId: string | null;
      source: "circle_pool" | "circle_holdback";
      memo: string;
    },
  ) {
    const id = await this.repo.insertOut(q, {
      circleId: o.circleId,
      userId: o.userId,
      amountMinor: o.amount,
      reason: o.reason,
      missedId: o.missedId,
    });
    await this.ledger.post(q, {
      kind: o.reason,
      reference: `out:${id}`,
      memo: o.memo,
      legs: [
        { kind: o.source, circleId: o.circleId, amountMinor: o.amount },
        { kind: "payout_clearing", amountMinor: -o.amount },
      ],
    });
    await audit(q, `money_out.${o.reason}`, id, { amountMinor: o.amount, userId: o.userId });
    return id;
  }

  /**
   * When a cycle closes, every member gets the book's latest seal in their own inbox. Ajo can't reach that copy,
   * so even someone able to rebuild the whole chain couldn't make it match what members already hold.
   */
  async sendSeal(q: Q, circleId: string, cycleId: string, number: number) {
    const seal = await this.ledger.latestSeal(q, circleId);
    if (!seal) return;
    for (const m of await this.repo.contacts(q, circleId)) {
      if (!wants(m.notify, "receipts")) continue;
      await this.notifications.enqueue(
        q,
        "seal",
        `seal:${cycleId}:${m.id}`,
        m.email,
        mail.sealed({
          circle: m.circle,
          cycle: number,
          line: seal.seq,
          hash: seal.hash,
          url: `${this.url(circleId)}/book`,
        }),
      );
    }
  }

  /** Asks the worker to send what's queued, now rather than at the next sweep. */
  kickSends() {
    const id = `send-${Date.now()}`;
    return this.queue
      .enqueue("payouts", id, { v: 1, id })
      .catch((e) => this.log.warn({ err: e }, "could not queue sends"));
  }

  hasOpenDebt(userId: string) {
    return this.repo.hasOpenDebt(this.db, userId);
  }
  openMiss(q: Q, cycleId: string, userId: string, lock = false) {
    return this.repo.missFor(q, cycleId, userId, lock);
  }
}
