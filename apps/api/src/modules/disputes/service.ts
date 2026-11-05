import type { DisputeDto } from "@ajo/shared";
import type { Config } from "../../config.js";
import { audit } from "../../kernel/audit.js";
import { type Db, tx } from "../../kernel/db.js";
import { AppError, ProviderError } from "../../kernel/errors.js";
import { readImage } from "../../kernel/images.js";
import type { ContributionService } from "../contributions/service.js";
import type { NotificationService } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { DisputeRepository } from "./repository.js";

const PROOF_MAX_BYTES = 290_000;
const iso = (v: string) => new Date(v).toISOString();

/**
 * "I paid but it doesn't show." While a dispute is open the member can't be marked as missing that payment.
 * Only Paystack can make it count: a screenshot starts the check, and never settles it.
 */
export class DisputeService {
  constructor(
    private readonly db: Db,
    private readonly repo: DisputeRepository,
    private readonly contributions: ContributionService,
    private readonly notifications: NotificationService,
    private readonly cfg: Config,
  ) {}

  private url(circleId: string) {
    return `${this.cfg.APP_URL}/circles/${circleId}/disputes`;
  }

  /** Asks Paystack straight away if we were given one of this member's own references. */
  private async check(reference: string | null, cycleId: string, userId: string) {
    if (!reference || !(await this.repo.ownReference(this.db, reference, cycleId, userId)))
      return "no_reference" as const;
    try {
      return await this.contributions.confirmCharge(reference);
    } catch (e) {
      if (e instanceof ProviderError) return "unreachable" as const;
      throw e;
    }
  }

  async file(cycleId: string, userId: string, b: { reference?: string; message: string; proofBase64?: string }) {
    const cycle = await this.repo.payableCycle(this.db, cycleId, userId);
    if (!cycle) throw new AppError("NOT_FOUND");
    if (await this.repo.hasPaid(this.db, cycleId, userId)) throw new AppError("ALREADY_PAID");
    const proof = b.proofBase64 ? readImage(b.proofBase64, PROOF_MAX_BYTES) : null;
    const reference = b.reference?.trim() || null;
    const id = await tx(this.db, async (q) => {
      const made = await this.repo.insert(q, {
        circleId: cycle.circle_id,
        cycleId,
        userId,
        reference,
        message: b.message,
        proof: proof?.bytes ?? null,
        proofType: proof?.type ?? null,
      });
      if (!made) throw new AppError("ALREADY_DONE", "You already have this open. We'll answer by the time shown.");
      await this.repo.addEvent(q, made, "You told us. Nobody can mark this payment as missed while we check.");
      await audit(q, "dispute.filed", made, { cycleId, reference, proof: !!proof }, userId);
      return made;
    });

    const outcome = await this.check(reference, cycleId, userId);
    if (outcome === "paid" || outcome === "already_paid") {
      await this.finish(id, "found", null, "Paystack confirms it. Your payment now counts.");
    } else if (outcome === "unreachable") {
      await this.repo.addEvent(this.db, id, "We couldn't reach Paystack just now. We'll keep asking.");
    } else if (outcome === "no_reference") {
      await this.repo.addEvent(this.db, id, "A person at Ajo will look for it, and answer within 48 hours.");
    } else {
      await this.repo.addEvent(
        this.db,
        id,
        "Paystack has no finished payment under that reference yet. A person at Ajo will look.",
      );
    }
    return id;
  }

  private async finish(id: string, status: "found" | "not_found", by: string | null, what: string) {
    await tx(this.db, async (q) => {
      const d = await this.repo.find(q, id, true);
      if (!d) throw new AppError("NOT_FOUND");
      if (d.status !== "open") throw new AppError("ALREADY_DONE");
      await this.repo.close(q, id, status, by);
      await this.repo.addEvent(q, id, what);
      await audit(q, `dispute.${status}`, id, null, by);
      const who = await this.repo.contact(q, d.user_id);
      await this.notifications.enqueue(
        q,
        "dispute",
        `dispute:${id}`,
        who.email,
        mail.disputeAnswered({ found: status === "found", what, url: this.url(d.circle_id) }),
      );
    });
  }

  async forCircle(circleId: string, userId: string): Promise<DisputeDto[]> {
    if (!(await this.repo.isMember(this.db, circleId, userId))) throw new AppError("NOT_FOUND");
    const rows = await this.repo.forCircle(this.db, circleId, userId);
    return rows.map((d) => ({
      id: d.id,
      cycleId: d.cycle_id,
      number: d.number,
      name: d.name,
      isMine: d.user_id === userId,
      reference: d.user_id === userId ? d.reference : null,
      message: d.user_id === userId ? d.message : "",
      status: d.status,
      answerBy: iso(d.answer_by),
      at: iso(d.created_at),
      hasProof: d.has_proof,
      events: (d.events as { what: string; at: string }[]).map((e) => ({ what: e.what, at: iso(e.at) })),
    }));
  }

  // ---- for the admin console ----

  async openForAdmin() {
    return (await this.repo.openForAdmin(this.db)).map((d) => ({
      id: d.id as string,
      circle: d.circle as string,
      number: d.number as number,
      name: d.name as string,
      reference: d.reference as string | null,
      message: d.message as string,
      answerBy: iso(d.answer_by),
      at: iso(d.created_at),
      hasProof: d.has_proof as boolean,
    }));
  }
  async proof(id: string) {
    const p = await this.repo.proof(this.db, id);
    if (!p?.proof || !p.proof_type) throw new AppError("NOT_FOUND");
    return { bytes: p.proof, type: p.proof_type };
  }

  /** "Found" still has to get past Paystack: an admin can't make a payment exist by saying so. */
  async resolve(id: string, adminId: string, found: boolean, note?: string) {
    const d = await this.repo.find(this.db, id);
    if (!d) throw new AppError("NOT_FOUND");
    if (d.status !== "open") throw new AppError("ALREADY_DONE");
    if (found) {
      const outcome = await this.check(d.reference, d.cycle_id, d.user_id);
      if (outcome !== "paid" && outcome !== "already_paid")
        throw new AppError("NOT_REFUNDABLE", "Paystack doesn't confirm this payment, so it can't be marked as found");
      await this.finish(id, "found", adminId, note || "We found it. Your payment now counts.");
      return;
    }
    await this.finish(
      id,
      "not_found",
      adminId,
      note || "We couldn't find this payment at Paystack. Please pay, or send us more detail.",
    );
  }

  /** Daily. A last check with Paystack, then the circle moves on: nobody's dispute can hold a pot for ever. */
  async closePastDeadline() {
    for (const id of await this.repo.pastDeadline(this.db)) {
      const d = await this.repo.find(this.db, id);
      if (!d) continue;
      const outcome = await this.check(d.reference, d.cycle_id, d.user_id);
      if (outcome === "paid" || outcome === "already_paid")
        await this.finish(id, "found", null, "Paystack confirms it. Your payment now counts.");
      else
        await this.finish(id, "not_found", null, "48 hours passed with no payment found. Please pay, or tell us more.");
    }
  }
}
