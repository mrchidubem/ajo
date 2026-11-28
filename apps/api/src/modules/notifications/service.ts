import type { Config } from "../../config.js";
import { type Db, type Q, tx } from "../../kernel/db.js";
import { todayInLagos } from "../../kernel/dates.js";
import { AppError } from "../../kernel/errors.js";
import type { EmailSender, JobQueue, PushAddress, PushMessage, PushSender, TextSender } from "../../kernel/ports.js";
import { naira } from "../../kernel/money.js";
import type { NotificationRepository } from "./repository.js";
import { type Mail, mail } from "./templates.js";

export const wants = (notify: Record<string, boolean> | null | undefined, key: string) => notify?.[key] !== false;

/** Emails with no matching phone alert: you just did it yourself, or it is for the people who run Ajo. */
const NOT_FOR_PHONES = new Set(["security", "receipt", "youre-in", "seal", "alert"]);

/** Only the phone makers' push services. The address comes from a browser, so it must never point anywhere else. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /\.push\.apple\.com$/,
  /\.push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
];
export const isPushAddress = (endpoint: string) => {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
};

export class NotificationService {
  constructor(
    private readonly db: Db,
    private readonly repo: NotificationRepository,
    private readonly sender: EmailSender,
    private readonly texts: TextSender,
    private readonly queue: JobQueue,
    private readonly cfg: Config,
    private readonly push: PushSender,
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
    if (p.users) {
      await this.tellPhones(await this.repo.phonesOf(this.db, p.users), p.push!);
    } else if (p.channel) {
      await this.texts.send({ to: p.to, channel: p.channel, text: p.text, idempotencyKey: outboxId });
    } else {
      await this.sender.send({ ...p, idempotencyKey: outboxId });
      if (p.push && !NOT_FOR_PHONES.has(message.type)) {
        await this.tellPhones(await this.repo.phonesByEmail(this.db, p.to), p.push);
      }
    }
    await this.repo.markSent(this.db, outboxId);
    return true;
  }

  // ---- phones ----

  pushKey() {
    return this.push.publicKey;
  }
  async subscribePush(userId: string, p: PushAddress) {
    if (!this.push.available) throw new AppError("NOT_AVAILABLE");
    if (!isPushAddress(p.endpoint)) {
      throw new AppError("VALIDATION", undefined, [{ path: "endpoint", message: "That isn't a phone's push address" }]);
    }
    await this.repo.savePush(this.db, userId, p);
  }
  unsubscribePush(userId: string, endpoint: string) {
    return this.repo.removePush(this.db, userId, endpoint);
  }
  /** News with no email: written in the same transaction as the change, sent once, like everything else. */
  pushOnly(q: Q, type: string, dedupeKey: string, userIds: string[], push: PushMessage) {
    return this.repo.writePush(q, type, dedupeKey, userIds, push);
  }
  /** A phone that can't be reached never holds up the email. One that has gone for good is forgotten. */
  private async tellPhones(phones: PushAddress[], message: PushMessage) {
    await Promise.all(
      phones.map(async (phone) => {
        try {
          if (!(await this.push.send(phone, message))) await this.repo.forgetPush(this.db, phone.endpoint);
        } catch {
          // the bell and the email still carry the news
        }
      }),
    );
  }

  /** Every unpaid member, 3 days and 1 day before the due date, and on the day, each reminder once. */
  async sendReminders(today = todayInLagos()) {
    let queued = 0;
    for (const x of await this.repo.dueReminders(this.db, today)) {
      if (!wants(x.notify, "reminders")) continue;
      const days = x.three ? 3 : x.one ? 1 : 0;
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
          `Ajo: ${naira(x.contribution_minor)} for ${x.name} is due ${days ? `in ${days} day${days === 1 ? "" : "s"}` : "today"}. ${this.cfg.APP_URL}/circles/${x.circle_id}`,
        );
      }
    }
    for (const x of await this.repo.potsNeedingAccount(this.db, today)) {
      if (!wants(x.notify, "reminders")) continue;
      const days = x.seven ? 7 : x.three ? 3 : 1;
      await this.repo.write(
        this.db,
        "pot-account",
        `pot-account:${x.cycle_id}:${days}`,
        x.email,
        mail.potAccount({
          amount: Number(x.pot),
          circle: x.name,
          due: x.due_on,
          url: `${this.cfg.APP_URL}/settings?tab=${encodeURIComponent("Payout account")}`,
        }),
      );
    }
    return queued;
  }
}
