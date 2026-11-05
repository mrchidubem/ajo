import { createHmac } from "node:crypto";
import { sameText } from "../../kernel/crypto.js";
import type { Db } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import type { Logger } from "../../kernel/logger.js";
import type { JobQueue } from "../../kernel/ports.js";
import type { AccountService } from "../account/service.js";
import type { ContributionService } from "../contributions/service.js";
import type { PayoutService } from "../payouts/service.js";
import type { WebhookRepository } from "./repository.js";

export class WebhookService {
  constructor(
    private readonly db: Db,
    private readonly repo: WebhookRepository,
    private readonly contributions: ContributionService,
    private readonly payouts: PayoutService,
    private readonly account: AccountService,
    private readonly queue: JobQueue,
    private readonly secret: string,
    private readonly log: Logger,
  ) {}

  /** Proof, store, queue, answer. Nothing else happens in the request: Paystack only needs a fast 200. */
  async receive(raw: string, signature: string | undefined, requestId: string) {
    const expected = createHmac("sha512", this.secret).update(raw).digest("hex");
    if (!signature || !sameText(signature, expected)) throw new AppError("BAD_SIGNATURE");

    let event: { event?: string; data?: { id?: unknown; reference?: unknown; customer_code?: unknown } };
    try {
      event = JSON.parse(raw);
    } catch {
      throw new AppError("VALIDATION", "The body is not JSON");
    }
    const type = String(event.event ?? "unknown");
    const eventId = `${type}:${String(event.data?.id ?? event.data?.reference ?? event.data?.customer_code ?? "none")}`;
    const id = await this.repo.insert(this.db, eventId, type, event);
    if (!id) return;
    // already stored: if the queue is down, the sweep picks this up later
    await this.queue
      .enqueue("paystack-events", id, { v: 1, id, requestId })
      .catch((e) => this.log.warn({ err: e }, "could not queue event"));
  }

  /** Throws if Paystack can't be reached: the event stays unprocessed and the job retries. */
  async process(id: string) {
    const row = await this.repo.find(this.db, id);
    if (!row || row.processed_at) return;
    const data = row.payload.data ?? {};
    const reference = String(data.reference ?? "");
    // a card being saved is its own small charge; everything else with a reference is a contribution
    if (row.type === "charge.success" && reference.startsWith("card_"))
      await this.account.confirmMethodChange(reference);
    else if (row.type === "charge.success" && reference) await this.contributions.confirmCharge(reference);
    if (row.type.startsWith("direct_debit.authorization") && reference)
      await this.account.confirmMethodChange(reference);
    if (row.type === "customeridentification.success" || row.type === "customeridentification.failed") {
      const code = String(data.customer_code ?? "");
      if (code) await this.account.onIdentityResult(code, row.type === "customeridentification.success");
    }
    // Paystack is asked, as always: the event alone never changes a payment
    if (row.type === "charge.failed" && reference && !reference.startsWith("card_")) {
      await this.contributions.confirmCharge(reference);
    }
    if (row.type === "transfer.success" && reference) {
      await this.payouts.onTransferSuccess(reference, data.transfer_code ? String(data.transfer_code) : null);
    }
    if ((row.type === "transfer.failed" || row.type === "transfer.reversed") && reference) {
      await this.payouts.onTransferFailed(reference, row.type);
    }
    await this.repo.markProcessed(this.db, id);
  }

  async requeueUnprocessed() {
    for (const id of await this.repo.unprocessed(this.db)) {
      await this.process(id).catch((e) =>
        this.log.warn({ id, err: (e as Error).message }, "event still can't be processed"),
      );
    }
  }
}
