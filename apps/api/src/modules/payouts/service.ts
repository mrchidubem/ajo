import { z } from "zod";
import type { Config } from "../../config.js";
import { audit, auditOnce } from "../../kernel/audit.js";
import { type Db, tx } from "../../kernel/db.js";
import { ProviderError } from "../../kernel/errors.js";
import type { Logger } from "../../kernel/logger.js";
import type { PayoutProvider } from "../../kernel/ports.js";
import type { LedgerRepository } from "../ledger/repository.js";
import { type NotificationService, wants } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { ProtectionRepository } from "../protection/repository.js";
import type { ProtectionService } from "../protection/service.js";
import type { PayoutCycle, PayoutRepository } from "./repository.js";

const MAX_ATTEMPTS = 5;
const STUCK_MINUTES = 10;

/**
 * A small saga. Claim (open → paying, ledger moves the pool to clearing), then transfer with no lock held,
 * then paid_out. A confirmed failure compensates: the lines reverse and the cycle reopens.
 * The transfer reference is always the cycle id, so the provider itself can refuse a second payment.
 */
export class PayoutService {
  constructor(
    private readonly db: Db,
    private readonly repo: PayoutRepository,
    private readonly ledger: LedgerRepository,
    private readonly notifications: NotificationService,
    private readonly provider: PayoutProvider,
    private readonly protection: ProtectionService,
    private readonly protectionRepo: ProtectionRepository,
    private readonly log: Logger,
    private readonly cfg: Config,
  ) {}

  private circleUrl(c: PayoutCycle, tab = "") {
    return `${this.cfg.APP_URL}/circles/${c.circle_id}${tab}`;
  }

  async payOut(cycleId: string) {
    const cycle = await this.repo.find(this.db, cycleId);
    if (!cycle || cycle.status !== "open") return "not_open" as const;
    if (cycle.money_mode === "cash") return "cash" as const;
    if (!(await this.repo.isFullyPaid(this.db, cycleId))) return "not_ready" as const;

    if (this.provider.needsRecipient && !cycle.recipient_code) {
      await tx(this.db, async (q) => {
        await auditOnce(q, "payout.held_no_account", cycleId, {
          recipientId: cycle.recipient_id,
          potMinor: cycle.pot_minor,
        });
        await this.notifications.enqueue(
          q,
          "payout-held",
          `payout-held:${cycleId}`,
          cycle.recipient_email,
          mail.payoutHeld({ amount: cycle.pot_minor, circle: cycle.circle_name, url: `${this.cfg.APP_URL}/settings` }),
        );
      });
      return "held" as const;
    }

    if (this.cfg.IDENTITY_REQUIRED === "on" && cycle.recipient_identity !== "verified") {
      await tx(this.db, async (q) => {
        await auditOnce(q, "payout.held_no_identity", cycleId, { recipientId: cycle.recipient_id });
        await this.notifications.enqueue(
          q,
          "payout-held",
          `payout-held-identity:${cycleId}`,
          cycle.recipient_email,
          mail.payoutHeldIdentity({ circle: cycle.circle_name, url: `${this.cfg.APP_URL}/settings?tab=Security` }),
        );
      });
      return "held" as const;
    }

    const claimed = await tx(this.db, async (q) => {
      if (!(await this.repo.claim(q, cycleId))) return null;
      // read again now the row is ours: a turn swap or a late payment may have landed since the first look
      const fresh = (await this.repo.find(q, cycleId))!;
      const attempt = fresh.payout_attempt;
      let net = fresh.net_minor;
      if (net === null) {
        const frozen = await this.protection.settlePot(q, fresh);
        await this.repo.freezePot(q, cycleId, frozen);
        net = frozen.netMinor;
      }
      await this.ledger.post(q, {
        kind: "payout",
        reference: `payout:${cycleId}:${attempt}`,
        memo: `Pot to ${fresh.recipient_name}, cycle ${fresh.number}`,
        legs: [
          { kind: "circle_pool", circleId: fresh.circle_id, amountMinor: net },
          { kind: "payout_clearing", amountMinor: -net },
        ],
      });
      await audit(q, "payout.claimed", cycleId, { attempt, potMinor: fresh.pot_minor, netMinor: net });
      return { ...fresh, net_minor: net };
    });
    if (!claimed) return "claimed_elsewhere" as const;
    await this.protection.kickSends();
    return this.send(claimed);
  }

  /** Called with no lock held. An error means the outcome is unknown: stay in paying and ask later. */
  private async send(cycle: PayoutCycle) {
    // nothing to send: everyone missed, or debts took it all. The turn still closes, in plain view.
    if ((cycle.net_minor ?? 0) === 0) {
      await this.settle(cycle.id, null);
      return "sent" as const;
    }
    try {
      const { transferCode } = await this.provider.transfer({
        amountMinor: cycle.net_minor ?? 0,
        recipientCode: cycle.recipient_code,
        reference: cycle.id,
        reason: `${cycle.circle_name} cycle ${cycle.number}`,
      });
      await this.repo.setTransferCode(this.db, cycle.id, transferCode);
      // a simulated provider sends no webhook, so its answer is final
      if (!this.provider.needsRecipient) await this.settle(cycle.id, transferCode);
      return "sent" as const;
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      this.log.warn({ cycleId: cycle.id, err: e.message }, "transfer unanswered, staying in paying");
      return "unanswered" as const;
    }
  }

  private async settle(cycleId: string, transferCode: string | null) {
    const cycle = await this.repo.find(this.db, cycleId);
    if (!cycle) return false;
    return tx(this.db, async (q) => {
      if (!(await this.repo.markPaidOut(q, cycleId, transferCode))) return false;
      await this.ledger.post(q, {
        kind: "payout_settled",
        reference: `payout-settled:${cycleId}:${cycle.payout_attempt}`,
        memo: `Transfer confirmed, cycle ${cycle.number}`,
        legs: [
          { kind: "payout_clearing", amountMinor: cycle.net_minor ?? 0 },
          { kind: "provider_clearing", amountMinor: -(cycle.net_minor ?? 0) },
        ],
      });
      await this.repo.finishCircleIfDone(q, cycle.circle_id);
      await this.protection.releaseAllIfFinished(q, cycle.circle_id);
      await this.protection.sendSeal(q, cycle.circle_id, cycleId, cycle.number);
      await audit(q, "payout.sent", cycleId, {
        potMinor: cycle.net_minor ?? 0,
        recipientId: cycle.recipient_id,
        transferCode,
      });
      if (wants(cycle.recipient_notify, "payouts")) {
        await this.notifications.enqueue(
          q,
          "payout",
          `payout:${cycleId}`,
          cycle.recipient_email,
          mail.payout({
            amount: cycle.net_minor ?? 0,
            circle: cycle.circle_name,
            cycle: cycle.number,
            first: cycle.recipient_name.split(" ")[0] ?? cycle.recipient_name,
            url: this.circleUrl(cycle, "/statement"),
          }),
        );
      }
      return true;
    });
  }

  /** Compensates a confirmed failure. A failure arriving after paid_out is real money, so a person looks. */
  private async reverse(cycleId: string, reason: string) {
    const cycle = await this.repo.find(this.db, cycleId);
    if (!cycle) return false;
    return tx(this.db, async (q) => {
      if (!(await this.repo.reopen(q, cycleId))) {
        if (cycle.status === "paid_out") await auditOnce(q, "payout.failed", cycleId, { late: true, reason });
        return false;
      }
      await this.ledger.post(q, {
        kind: "payout_reversal",
        reference: `payout-reversal:${cycleId}:${cycle.payout_attempt}`,
        memo: `Transfer failed, money back in the pool, cycle ${cycle.number}`,
        legs: [
          { kind: "payout_clearing", amountMinor: cycle.net_minor ?? 0 },
          { kind: "circle_pool", circleId: cycle.circle_id, amountMinor: -(cycle.net_minor ?? 0) },
        ],
      });
      await audit(q, "payout.failed", cycleId, { attempt: cycle.payout_attempt, reason });
      await this.notifications.enqueue(
        q,
        "payout-failed",
        `payout-failed:${cycleId}:${cycle.payout_attempt}`,
        cycle.owner_email,
        mail.payoutFailed({ circle: cycle.circle_name, cycle: cycle.number, url: this.circleUrl(cycle) }),
      );
      return true;
    });
  }

  /** A transfer webhook names a reference. Anything that isn't one of our cycles is recorded and ignored. */
  private async forReference(reference: string) {
    const id = z.string().uuid().safeParse(reference);
    const cycle = id.success ? await this.repo.find(this.db, id.data) : undefined;
    const out = id.success && !cycle ? await this.protectionRepo.findOut(this.db, id.data) : undefined;
    if (!cycle && !out) await auditOnce(this.db, "payout.unknown_reference", reference);
    return { cycle, out };
  }
  async onTransferSuccess(reference: string, transferCode: string | null) {
    const { cycle, out } = await this.forReference(reference);
    if (cycle) await this.settle(cycle.id, transferCode);
    if (out) await this.settleOut(out.id, transferCode);
  }
  async onTransferFailed(reference: string, reason: string) {
    const { cycle, out } = await this.forReference(reference);
    if (cycle) await this.reverse(cycle.id, reason);
    if (out) await this.outFailed(out.id, reason);
  }

  // ---- money going out that isn't a pot: held-back money coming home, and debts passed on ----

  /** The ledger already moved it to clearing when the row was made. Here it only has to leave, once. */
  async sendOut(id: string) {
    const out = await this.protectionRepo.findOut(this.db, id);
    if (!out || out.status === "sent") return "done" as const;
    if (this.provider.needsRecipient && !out.recipient_code) {
      await auditOnce(this.db, "money_out.held_no_account", id, { userId: out.user_id, amountMinor: out.amount_minor });
      return "held" as const;
    }
    if (!(await this.protectionRepo.claimOut(this.db, id))) return "claimed_elsewhere" as const;
    try {
      const { transferCode } = await this.provider.transfer({
        amountMinor: out.amount_minor,
        recipientCode: out.recipient_code,
        reference: id,
        reason: `${out.circle_name}: ${out.reason === "makeup" ? "money you were short" : "your held-back money"}`,
      });
      if (!this.provider.needsRecipient) await this.settleOut(id, transferCode);
      return "sent" as const;
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      this.log.warn({ id, err: e.message }, "money out unanswered, will ask before trying again");
      return "unanswered" as const;
    }
  }

  private async settleOut(id: string, transferCode: string | null) {
    const out = await this.protectionRepo.findOut(this.db, id);
    if (!out) return false;
    return tx(this.db, async (q) => {
      if (!(await this.protectionRepo.markOutSent(q, id, transferCode))) return false;
      await this.ledger.post(q, {
        kind: "money_out_settled",
        reference: `out-settled:${id}`,
        memo: `Transfer confirmed: ${out.recipient_name}`,
        legs: [
          { kind: "payout_clearing", amountMinor: out.amount_minor },
          { kind: "provider_clearing", amountMinor: -out.amount_minor },
        ],
      });
      await audit(q, "money_out.sent", id, { amountMinor: out.amount_minor, userId: out.user_id, transferCode });
      await this.notifications.enqueue(
        q,
        "money-out",
        `money-out:${id}`,
        out.recipient_email,
        mail.moneyOut({
          amount: out.amount_minor,
          circle: out.circle_name,
          makeup: out.reason === "makeup",
          url: `${this.cfg.APP_URL}/circles/${out.circle_id}`,
        }),
      );
      return true;
    });
  }

  /** Stays in clearing: it can't be spent on anyone else, and the sweep tries again later. */
  private async outFailed(id: string, reason: string) {
    await tx(this.db, async (q) => {
      await this.protectionRepo.markOutRetry(q, id);
      await audit(q, "money_out.failed", id, { reason });
    });
  }

  async sweepOut() {
    for (const id of await this.protectionRepo.outReady(this.db, MAX_ATTEMPTS)) {
      const known = await this.provider.lookup(id).catch(() => null);
      if (known?.status === "success") {
        await this.settleOut(id, known.transferCode);
        continue;
      }
      if (known && !["failed", "reversed"].includes(known.status)) continue;
      await this.sendOut(id).catch((e) => this.log.error({ id, err: (e as Error).message }, "money out failed"));
    }
    for (const id of await this.protectionRepo.outGivenUp(this.db, MAX_ATTEMPTS)) {
      await auditOnce(this.db, "money_out.stopped_retrying", id);
    }
  }

  /**
   * The safety net. Pays what is ready and retries what failed. A cycle stuck in paying is never retried
   * on a guess: ask the provider first, and only send again if it has never heard of the reference.
   */
  async sweep() {
    await this.protection.closeOverdue();
    await this.sweepOut();
    for (const { id, payout_attempt } of await this.repo.readyToPay(this.db, MAX_ATTEMPTS)) {
      if (payout_attempt >= MAX_ATTEMPTS) {
        await auditOnce(this.db, "payout.stopped_retrying", id, { attempts: payout_attempt });
        continue;
      }
      await this.payOut(id).catch((e) => this.log.error({ cycleId: id, err: (e as Error).message }, "payout failed"));
    }
    for (const id of await this.repo.stuck(this.db, STUCK_MINUTES)) {
      try {
        await this.resolveStuck(id);
      } catch (e) {
        this.log.warn({ cycleId: id, err: (e as Error).message }, "could not resolve a stuck payout");
      }
    }
  }

  private async resolveStuck(id: string) {
    const known = await this.provider.lookup(id);
    if (known?.status === "success") return this.settle(id, known.transferCode);
    if (known && ["failed", "reversed"].includes(known.status))
      return this.reverse(id, `provider says ${known.status}`);
    if (known) return false; // still moving: wait
    const cycle = await this.repo.find(this.db, id);
    return cycle ? this.send(cycle) : false;
  }
}
