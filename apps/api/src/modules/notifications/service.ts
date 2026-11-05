import type { Config } from "../../config.js";
import { type Db, type Q, tx } from "../../kernel/db.js";
import { todayInLagos } from "../../kernel/dates.js";
import type { EmailSender, JobQueue, TextSender } from "../../kernel/ports.js";
import { naira } from "../../kernel/money.js";
import type { NotificationRepository } from "./repository.js";
import { type Mail, mail } from "./templates.js";

export const wants = (notify: Record<string, boolean> | null | undefined, key: string) => notify?.[key] !== false;

export class NotificationService {
  constructor(
    private readonly db: Db,
    private readonly repo: NotificationRepository,
    private readonly sender: EmailSender,
    private readonly texts: TextSender,
    private readonly queue: JobQueue,
    private readonly cfg: Config,
  ) {}

  enqueue(q: Q, type: string, dedupeKey: string, to: string, m: Mail) {
    return this.repo.write(q, type, dedupeKey, to, m);
  }

  /** Time-critical mail that must not sit in a queue, such as a sign-up code. */
  sendNow(to: string, m: Mail, idempotencyKey: string) {
    return this.sender.send({ to, ...m, idempotencyKey });
  }

  /** The relay: moves outbox rows to the email queue. SKIP LOCKED lets several workers run it safely. */
  publishOutbox() {
    return tx(this.db, async (c) => {
      const ids = await this.repo.lockUnpublished(c);
      for (const id of ids) {
        await this.queue.enqueue("email", id, { v: 1, id });
        await this.repo.markPublished(c, id);
      }
      return ids.length;
    });
  }

  /** Sends one message once. The provider's idempotency key covers a crash between sending and marking. */
  async deliver(outboxId: string) {
    const message = await this.repo.message(this.db, outboxId);
    if (!message) return false;
    if (!(await this.repo.beginDelivery(this.db, outboxId))) return false;
    const p = message.payload;
    if (p.channel) await this.texts.send({ to: p.to, channel: p.channel, text: p.text, idempotencyKey: outboxId });
    else await this.sender.send({ ...p, idempotencyKey: outboxId });
    await this.repo.markSent(this.db, outboxId);
    return true;
  }

  /** Every unpaid member, 3 days and 1 day before the due date, each reminder once. */
  async sendReminders(today = todayInLagos()) {
    let queued = 0;
    for (const x of await this.repo.dueReminders(this.db, today)) {
      if (!wants(x.notify, "reminders")) continue;
      const days = x.three ? 3 : 1;
      await this.repo.write(
        this.db,
        "reminder",
        `reminder:${x.cycle_id}:${x.user_id}:${days}`,
        x.email,
        mail.reminder({
          amount: x.contribution_minor,
          circle: x.name,
          cycle: x.number,
          due: x.due_on,
          days,
          url: `${this.cfg.APP_URL}/circles/${x.circle_id}`,
        }),
      );
      queued++;
      if (this.texts.available && x.phone && x.text_channel !== "off") {
        await this.repo.writeText(
          this.db,
          "reminder-text",
          `reminder-text:${x.cycle_id}:${x.user_id}:${days}`,
          x.phone,
          x.text_channel,
          `Ajo: ${naira(x.contribution_minor)} for ${x.name} is due in ${days} day${days === 1 ? "" : "s"}. ${this.cfg.APP_URL}/circles/${x.circle_id}`,
        );
      }
    }
    return queued;
  }
}
