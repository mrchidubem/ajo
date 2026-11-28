import { randomUUID } from "node:crypto";
import { type PaymentStatusDto, type StartPaymentDto, paymentFeeMinor } from "@ajo/shared";
import type { Config } from "../../config.js";
import { audit, auditOnce } from "../../kernel/audit.js";
import type { Sealer } from "../../kernel/crypto.js";
import { todayInLagos } from "../../kernel/dates.js";
import { type Db, tx } from "../../kernel/db.js";
import { AppError, ProviderError } from "../../kernel/errors.js";
import type { SessionUser } from "../../kernel/http.js";
import type { Logger } from "../../kernel/logger.js";
import type { JobQueue, PaymentProvider } from "../../kernel/ports.js";
import type { LedgerRepository } from "../ledger/repository.js";
import { type NotificationService, wants } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { ProtectionService } from "../protection/service.js";
import type { UserRepository } from "../users/repository.js";
import type { ContributionRepository, ContributionRow } from "./repository.js";

const newReference = () => `ajo_${randomUUID().replaceAll("-", "")}`;

/** Which ways to pay Paystack's checkout offers. "any" leaves the choice to the member there. */
/** Paystack's checkout page is checkout.paystack.com/<access code>; the pop-up opens the same checkout from that code. */
export function accessCodeOf(url: string): string | null {
  try {
    const u = new URL(url);
    const code = u.pathname.slice(1);
    return u.hostname === "checkout.paystack.com" && /^[\w-]{4,64}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

const CHANNELS: Record<string, string[]> = {
  any: [],
  card: ["card"],
  bank_transfer: ["bank_transfer"],
  ussd: ["ussd"],
};

export class ContributionService {
  constructor(
    private readonly db: Db,
    private readonly repo: ContributionRepository,
    private readonly ledger: LedgerRepository,
    private readonly users: UserRepository,
    private readonly notifications: NotificationService,
    private readonly protection: ProtectionService,
    private readonly payments: PaymentProvider,
    private readonly queue: JobQueue,
    private readonly sealer: Sealer,
    private readonly log: Logger,
    private readonly cfg: Config,
  ) {}

  /** The same key gives the same answer, on any tab, however many times it is sent. */
  async start(
    u: SessionUser,
    cycleId: string,
    key: string,
    saveCard: boolean,
    method = "any",
  ): Promise<StartPaymentDto> {
    const prior = await this.repo.byKey(this.db, u.id, key);
    if (prior && prior.cycle_id !== cycleId)
      throw new AppError("IDEMPOTENCY_KEY", "This key was already used for another cycle");

    const cycle = await this.repo.payableCycle(this.db, cycleId, u.id);
    if (!cycle) throw new AppError("NOT_FOUND");
    if (cycle.money_mode === "cash") throw new AppError("CASH_CIRCLE");
    // a debt from a cycle that has moved on can still be paid, and only what is owed
    const miss = await this.protection.openMiss(this.db, cycleId, u.id);
    const debt = miss?.status === "open" ? miss : undefined;
    if (!debt && (cycle.status !== "open" || !cycle.is_current)) throw new AppError("CYCLE_CLOSED");
    const amountMinor = debt ? debt.owed_minor : cycle.contribution_minor; // from the circle, never the client
    const feeMinor = paymentFeeMinor(amountMinor);

    const active = await this.repo.activeFor(this.db, cycleId, u.id);
    if (active) return this.answerFor(active);

    // committed before Paystack is called: a crash can never leave a charge we have no record of
    const reference = newReference();
    const row = prior
      ? await this.repo
          .reopenFailed(this.db, prior.id, reference, saveCard, amountMinor, feeMinor)
          .catch(() => undefined)
      : await this.repo.insertPending(this.db, {
          cycleId,
          userId: u.id,
          amountMinor,
          feeMinor,
          reference,
          key,
          saveCard,
        });
    if (!row) {
      // another tab won the race
      const winner = await this.repo.activeFor(this.db, cycleId, u.id);
      if (winner) return this.answerFor(winner);
      throw new AppError("PAYMENT_IN_PROGRESS");
    }

    try {
      const { authorizationUrl } = await this.payments.initialize({
        email: u.email,
        amountMinor: row.amount_minor + row.fee_minor,
        channels: CHANNELS[method] ?? [],
        reference,
        callbackUrl: `${this.cfg.APP_URL}/circles/${cycle.circle_id}/paid?reference=${reference}`,
        metadata: { contributionId: row.id, cycleId, circleId: cycle.circle_id },
      });
      await this.repo.setAuthorizationUrl(this.db, row.id, authorizationUrl);
      await audit(this.db, "payment.started", reference, { cycleId, amountMinor: row.amount_minor }, u.id);
      return { reference, authorizationUrl, accessCode: accessCodeOf(authorizationUrl) };
    } catch (e) {
      await this.repo.markFailed(this.db, row.id);
      if (e instanceof ProviderError) throw new AppError("PROVIDER_UNAVAILABLE");
      throw e;
    }
  }

  private answerFor(row: ContributionRow): StartPaymentDto {
    if (row.status === "paid") throw new AppError("ALREADY_PAID");
    if (!row.authorization_url) throw new AppError("PAYMENT_IN_PROGRESS");
    return {
      reference: row.reference,
      authorizationUrl: row.authorization_url,
      accessCode: accessCodeOf(row.authorization_url),
    };
  }

  /**
   * The member's checkout says it went through: ask Paystack now instead of waiting for its webhook.
   * Only Paystack's own answer marks it paid (confirmCharge), and only the payer can ask.
   */
  async check(reference: string, userId: string): Promise<PaymentStatusDto> {
    const now = await this.status(reference, userId);
    if (now.status !== "pending") return now;
    try {
      await this.confirmCharge(reference);
    } catch (e) {
      // Paystack unreachable: the webhook and the sweep still confirm it later
      this.log.warn({ reference, err: e }, "payment check could not reach Paystack");
    }
    return this.status(reference, userId);
  }

  async status(reference: string, userId: string): Promise<PaymentStatusDto> {
    const v = await this.repo.statusView(this.db, reference, userId);
    if (!v) throw new AppError("NOT_FOUND");
    return {
      reference: v.reference,
      status: v.status,
      circleId: v.circle_id,
      amountMinor: v.amount_minor,
      number: v.number,
    };
  }

  /**
   * The only way a payment becomes paid. A webhook only tells us to look: Paystack must confirm,
   * then the row is locked, and ledger, status, outbox and audit commit together.
   * Throws if Paystack can't be reached, so the job retries.
   */
  async confirmCharge(reference: string) {
    const known = await this.repo.byReference(this.db, reference);
    if (!known) {
      await auditOnce(this.db, "payment.unknown_reference", reference);
      return "unknown" as const;
    }
    if (known.status === "paid") return "already_paid" as const;

    const charge = await this.payments.verify(reference);
    if (charge.status !== "success") {
      if (["failed", "reversed"].includes(charge.status)) await this.repo.markFailed(this.db, known.id);
      return "not_paid" as const;
    }

    const outcome = await tx(this.db, async (q) => {
      const row = await this.repo.byReference(q, reference, true);
      if (!row || row.status === "paid") return "already_paid" as const;

      const detail = {
        reference,
        contributionId: row.id,
        expectedMinor: row.amount_minor + row.fee_minor,
        gotMinor: charge.amountMinor,
        currency: charge.currency,
      };
      if (charge.amountMinor !== row.amount_minor + row.fee_minor || charge.currency !== "NGN") {
        await this.repo.markFailed(q, row.id);
        await auditOnce(q, "payment.mismatch", reference, detail);
        return "mismatch" as const;
      }
      // the member was charged twice: only one can count, and the other is owed back
      if (await this.repo.otherPaid(q, row.cycle_id, row.user_id, row.id)) {
        await this.repo.markFailed(q, row.id);
        await auditOnce(q, "payment.duplicate_refund_due", reference, detail);
        return "duplicate" as const;
      }

      // a debt already recovered from their pot or held-back money: this second payment isn't owed
      const miss = await this.protection.openMiss(q, row.cycle_id, row.user_id, true);
      if (miss && this.protection.alreadyRecovered(miss)) {
        await this.repo.markFailed(q, row.id);
        await auditOnce(q, "payment.duplicate_refund_due", reference, detail);
        return "duplicate" as const;
      }

      const ctx = await this.repo.settleContext(q, row.cycle_id, row.user_id);
      await this.repo.markPaid(q, row.id);
      await this.ledger.post(q, {
        kind: "contribution",
        reference: `contribution:${row.id}`,
        memo: `${ctx.payer_name} paid, cycle ${ctx.number}`,
        legs: [
          { kind: "provider_clearing", amountMinor: charge.amountMinor - charge.feesMinor },
          { kind: "provider_fees", amountMinor: charge.feesMinor },
          { kind: "ajo_fees", amountMinor: -row.fee_minor },
          { kind: "circle_pool", circleId: ctx.circle_id, amountMinor: -row.amount_minor },
        ],
      });
      if (miss) {
        await this.protection.latePayment(q, miss, row.amount_minor, ctx.net_minor !== null, {
          payer: ctx.payer_name,
          number: ctx.number,
          mode: ctx.money_mode,
        });
      }
      await this.protection.releaseExcess(q, ctx.circle_id, row.user_id);
      await audit(
        q,
        "contribution.paid",
        row.id,
        { reference, amountMinor: row.amount_minor, feesMinor: charge.feesMinor },
        row.user_id,
      );
      if (wants(ctx.notify, "receipts")) {
        await this.notifications.enqueue(
          q,
          "receipt",
          `receipt:${row.id}`,
          ctx.email,
          mail.receipt({
            amount: row.amount_minor,
            circle: ctx.name,
            cycle: ctx.number,
            reference,
            url: `${this.cfg.APP_URL}/circles/${ctx.circle_id}/statement`,
          }),
        );
      }
      // the member opted in at checkout, and Paystack says this card can be charged again
      if (row.save_card && charge.authorization?.reusable) {
        await this.users.setCard(
          q,
          row.user_id,
          this.sealer.seal(charge.authorization.code),
          charge.authorization.label,
        );
        await this.repo.setCircleAutopay(q, ctx.circle_id, row.user_id);
      }
      return "paid" as const;
    });

    if (outcome === "paid") await this.protection.kickSends();
    if (outcome === "paid" && (await this.repo.everyonePaid(this.db, known.cycle_id))) {
      // if this fails the daily scan still finds it, so a queue hiccup can't lose a payout
      await this.queue
        .enqueue("payouts", known.cycle_id, { v: 1, id: known.cycle_id })
        .catch((e) => this.log.warn({ err: e }, "could not queue payout"));
    }
    return outcome;
  }

  /** One attempt per member per cycle, by the unique key. A failed card gets an email, not a retry. */
  async runAutopay(today = todayInLagos()) {
    let attempted = 0;
    for (const m of await this.repo.autopayDue(this.db, today)) {
      const reference = newReference();
      const row = await this.repo.insertPending(this.db, {
        cycleId: m.cycle_id,
        userId: m.user_id,
        amountMinor: m.contribution_minor,
        feeMinor: paymentFeeMinor(m.contribution_minor),
        reference,
        key: `autopay-${m.cycle_id}`,
        saveCard: false,
      });
      if (!row) continue;
      attempted++;
      try {
        const r = await this.payments.chargeAuthorization({
          email: m.email,
          amountMinor: row.amount_minor + row.fee_minor,
          reference,
          authorizationCode: this.sealer.unseal(m.card_auth_enc),
          metadata: { contributionId: row.id, cycleId: m.cycle_id, circleId: m.circle_id, autopay: "true" },
        });
        if (r.status === "success") await this.confirmCharge(reference);
        else await this.autopayFailed(row, m);
      } catch (e) {
        if (!(e instanceof ProviderError)) throw e;
        // outcome unknown: leave it pending for the sweep to ask Paystack, never charge again on a guess
        this.log.warn({ reference }, "autopay charge unanswered");
      }
    }
    return attempted;
  }

  private autopayFailed(
    row: ContributionRow,
    m: { circle_id: string; name: string; contribution_minor: number; email: string; notify: Record<string, boolean> },
  ) {
    return tx(this.db, async (q) => {
      await this.repo.markFailed(q, row.id);
      await auditOnce(q, "autopay.failed", row.reference, { circleId: m.circle_id }, row.user_id);
      await this.notifications.enqueue(
        q,
        "autopay-failed",
        `autopay-failed:${row.id}`,
        m.email,
        mail.autopayFailed({
          amount: m.contribution_minor,
          circle: m.name,
          url: `${this.cfg.APP_URL}/circles/${m.circle_id}`,
        }),
      );
    });
  }

  /**
   * For payments whose webhook never came: ask Paystack. A checkout that never got a link can't have been
   * paid, so it stops blocking the member now. After a day with no success it's over either way; a success
   * arriving later still counts, because a failed row can still become paid.
   */
  async sweepPending() {
    for (const row of await this.repo.stalePending(this.db)) {
      if (!row.authorization_url && !row.idempotency_key.startsWith("autopay-")) {
        await this.repo.markFailed(this.db, row.id);
        continue;
      }
      try {
        const outcome = await this.confirmCharge(row.reference);
        if (outcome === "not_paid" && row.old) await this.repo.markFailed(this.db, row.id);
      } catch (e) {
        this.log.warn({ reference: row.reference, err: (e as Error).message }, "could not check a pending payment");
        if (row.old) await this.repo.markFailed(this.db, row.id);
      }
    }
  }
}
