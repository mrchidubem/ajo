import type { AdminOverviewDto } from "@ajo/shared";
import { audit } from "../../kernel/audit.js";
import { todayInLagos } from "../../kernel/dates.js";
import { type Db, tx } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import type { PaymentProvider } from "../../kernel/ports.js";
import type { LedgerRepository } from "../ledger/repository.js";
import type { LedgerService } from "../ledger/service.js";
import { type AdminRepository, REFUNDABLE_ACTIONS } from "./repository.js";

const iso = (v: string) => new Date(v).toISOString();

export class AdminService {
  constructor(
    private readonly db: Db,
    private readonly repo: AdminRepository,
    private readonly ledgerRepo: LedgerRepository,
    private readonly ledger: LedgerService,
    private readonly payments: PaymentProvider,
  ) {}

  async overview(): Promise<AdminOverviewDto> {
    const [totals, fees, ajoFees, overdue, review, tail, lastRun] = await Promise.all([
      this.repo.totals(this.db),
      this.ledgerRepo.feesMinor(this.db),
      this.ledgerRepo.ajoFeesMinor(this.db),
      this.repo.overdue(this.db, todayInLagos()),
      this.repo.reviewItems(this.db),
      this.repo.auditTail(this.db),
      this.ledgerRepo.lastRun(this.db),
    ]);
    return {
      circles: totals.circles,
      members: totals.members,
      poolsMinor: totals.pools,
      feesMinor: fees,
      ajoFeesMinor: ajoFees,
      overdue: overdue.map((o) => ({
        id: o.id,
        name: o.name,
        number: o.number,
        dueOn: o.due_on,
        daysLate: o.days_late,
        members: o.members,
        paid: o.paid,
      })),
      review: review.map((r) => ({
        id: r.id,
        at: iso(r.at),
        action: r.action,
        target: r.target,
        detail: r.detail,
        refundable: REFUNDABLE_ACTIONS.includes(r.action),
      })),
      audit: tail.map((a) => ({
        id: a.id,
        at: iso(a.at),
        actor: a.actor,
        action: a.action,
        target: a.target,
        detail: a.detail,
      })),
      lastRun,
    };
  }

  async resolve(id: number, adminId: string, note: string | undefined) {
    const item = await this.repo.reviewItem(this.db, id);
    if (!item) throw new AppError("NOT_FOUND");
    await tx(this.db, async (q) => {
      if (!(await this.repo.resolve(q, id, adminId, note ?? null))) throw new AppError("ALREADY_DONE");
      await audit(q, "review.resolved", String(id), { action: item.action, note: note ?? null }, adminId);
    });
  }

  /**
   * Only money the ledger never counted can go back: refunding a counted payment would empty the pool
   * under the other members. The resolution row is taken first, so two clicks can't refund twice.
   */
  async refund(id: number, adminId: string) {
    const item = await this.repo.reviewItem(this.db, id);
    if (!item) throw new AppError("NOT_FOUND");
    const contributionId = String(item.detail?.contributionId ?? "");
    if (!REFUNDABLE_ACTIONS.includes(item.action) || !contributionId) throw new AppError("NOT_REFUNDABLE");
    if (await this.ledgerRepo.hasTransaction(this.db, `contribution:${contributionId}`))
      throw new AppError("NOT_REFUNDABLE");
    if (!(await this.repo.resolve(this.db, id, adminId, "refunded"))) throw new AppError("ALREADY_DONE");
    try {
      await this.payments.refund(item.target);
    } catch (e) {
      await this.repo.unresolve(this.db, id);
      throw e;
    }
    await audit(this.db, "payment.refunded", item.target, { reviewId: id, contributionId }, adminId);
  }

  /** Run the books check now, instead of waiting for the nightly job. */
  reconcile() {
    return this.ledger.reconcile();
  }
}
