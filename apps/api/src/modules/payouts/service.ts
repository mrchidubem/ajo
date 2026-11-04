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
    private readonly log: Logger,
    private readonly cfg: Config,
  ) {}

  private circleUrl(c: PayoutCycle, tab = "") {
    return `${this.cfg.APP_URL}/circles/${c.circle_id}${tab}`;
  }

  async payOut(cycleId: string) {
    const cycle = await this.repo.find(this.db, cycleId);
    if (!cycle || cycle.status !== "open") return "not_open" as const;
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

    const claimed = await tx(this.db, async (q) => {
      if (!(await this.repo.claim(q, cycleId))) return null;
      const attempt = cycle.payout_attempt + 1;
      await this.ledger.post(q, {
        kind: "payout",
        reference: `payout:${cycleId}:${attempt}`,
        memo: `Pot to ${cycle.recipient_name}, cycle ${cycle.number}`,
        legs: [
          { kind: "circle_pool", circleId: cycle.circle_id, amountMinor: cycle.pot_minor },
          { kind: "payout_clearing", amountMinor: -cycle.pot_minor },
        ],
      });
      await audit(q, "payout.claimed", cycleId, { attempt, potMinor: cycle.pot_minor });
      return { ...cycle, payout_attempt: attempt, status: "paying" as const };
    });
    if (!claimed) return "claimed_elsewhere" as const;
    return this.send(claimed);
  }

  /** Called with no lock held. An error means the outcome is unknown: stay in paying and ask later. */
  private async send(cycle: PayoutCycle) {
    try {
      const { transferCode } = await this.provider.transfer({
        amountMinor: cycle.pot_minor,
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
          { kind: "payout_clearing", amountMinor: cycle.pot_minor },
          { kind: "provider_clearing", amountMinor: -cycle.pot_minor },
        ],
      });
      await this.repo.finishCircleIfDone(q, cycle.circle_id);
      await audit(q, "payout.sent", cycleId, {
        potMinor: cycle.pot_minor,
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
            amount: cycle.pot_minor,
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
          { kind: "payout_clearing", amountMinor: cycle.pot_minor },
          { kind: "circle_pool", circleId: cycle.circle_id, amountMinor: -cycle.pot_minor },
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
  private async cycleForReference(reference: string) {
    const id = z.string().uuid().safeParse(reference);
    const cycle = id.success ? await this.repo.find(this.db, id.data) : undefined;
    if (!cycle) await auditOnce(this.db, "payout.unknown_reference", reference);
    return cycle;
  }
  async onTransferSuccess(reference: string, transferCode: string | null) {
    const cycle = await this.cycleForReference(reference);
    if (cycle) await this.settle(cycle.id, transferCode);
  }
  async onTransferFailed(reference: string, reason: string) {
    const cycle = await this.cycleForReference(reference);
    if (cycle) await this.reverse(cycle.id, reason);
  }

  /**
   * The safety net. Pays what is ready and retries what failed. A cycle stuck in paying is never retried
   * on a guess: ask the provider first, and only send again if it has never heard of the reference.
   */
  async sweep() {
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
