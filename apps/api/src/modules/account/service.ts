import { randomInt, randomUUID } from "node:crypto";
import type { LiveRooms } from "../../kernel/live.js";
import { type GoalDto, type MessageDto, roundsBetween } from "@ajo/shared";
import type { Config } from "../../config.js";
import { audit } from "../../kernel/audit.js";
import { hmacBase64, type Sealer, sameText } from "../../kernel/crypto.js";
import { todayInLagos } from "../../kernel/dates.js";
import { type Db, tx } from "../../kernel/db.js";
import { AppError, ProviderError } from "../../kernel/errors.js";
import type { SessionUser } from "../../kernel/http.js";
import { readImage } from "../../kernel/images.js";
import type { IdentityProvider, KeyValue, PaymentProvider, TextSender } from "../../kernel/ports.js";
import type { SessionRepository } from "../auth/repository.js";
import { type NotificationService, wants } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { UserRepository } from "../users/repository.js";
import type { AccountRepository } from "./repository.js";
import type { Reauth } from "../auth/reauth.js";

const PHOTO_MAX_BYTES = 48_000;
const CODE_SECONDS = 600;
const MAX_TRIES = 5;
/** The card is proved with a small charge, refunded straight away. Paystack's own advice for saving a card. */
const CARD_CHECK_MINOR = 5_000;

const sixDigits = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

type EmailTicket = { userId: string; email: string; oldCode: string; newCode: string; tries: number };
type PhoneTicket = { userId: string; phone: string; channel: string; code: string; tries: number };

/** A person's own things: their email, picture, ways to pay, phone, identity, messages, goals and data. */
export class AccountService {
  constructor(
    private readonly db: Db,
    private readonly repo: AccountRepository,
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly kv: KeyValue,
    private readonly notifications: NotificationService,
    private readonly payments: PaymentProvider,
    private readonly texts: TextSender,
    private readonly identity: IdentityProvider,
    private readonly sealer: Sealer,
    private readonly cfg: Config,
    private readonly reauth: Reauth,
    private readonly live: LiveRooms,
  ) {}

  private code(scope: string, ticketId: string, code: string) {
    return hmacBase64(this.cfg.CSRF_SECRET, `${scope}:${ticketId}:${code}`);
  }
  private requirePassword(id: string, password: string) {
    return this.reauth.check(id, password);
  }

  // ---- change email: a code to the old address and a code to the new one ----

  /** If the new address is taken, its owner gets a notice and this simply never completes: it doesn't reveal who has an account. */
  async startEmailChange(u: SessionUser, email: string, password: string) {
    await this.requirePassword(u.id, password);
    const ticketId = randomUUID();
    const oldCode = sixDigits();
    const newCode = sixDigits();
    const taken = email === u.email || (await this.repo.emailTaken(this.db, email));
    const ticket: EmailTicket = {
      userId: u.id,
      email,
      oldCode: this.code("email-old", ticketId, oldCode),
      newCode: taken ? "" : this.code("email-new", ticketId, newCode),
      tries: 0,
    };
    await this.kv.set(`email-change:${ticketId}`, JSON.stringify(ticket), CODE_SECONDS);
    await this.notifications.sendNow(u.email, mail.emailCodeOld(oldCode, email), `email-old-${ticketId}`);
    if (taken) {
      await this.notifications.sendNow(
        email,
        mail.accountExists(`${this.cfg.APP_URL}/signin`),
        `email-new-${ticketId}`,
      );
    } else {
      await this.notifications.sendNow(email, mail.emailCodeNew(newCode), `email-new-${ticketId}`);
    }
    return ticketId;
  }

  async confirmEmailChange(u: SessionUser, keep: Buffer, ticketId: string, oldCode: string, newCode: string) {
    const key = `email-change:${ticketId}`;
    const raw = await this.kv.get(key);
    if (!raw) throw new AppError("BAD_CODE");
    const t = JSON.parse(raw) as EmailTicket;
    if (t.userId !== u.id) throw new AppError("BAD_CODE");
    const good =
      sameText(t.oldCode, this.code("email-old", ticketId, oldCode)) &&
      !!t.newCode &&
      sameText(t.newCode, this.code("email-new", ticketId, newCode));
    if (!good) {
      t.tries += 1;
      if (t.tries >= MAX_TRIES) await this.kv.del(key);
      else await this.kv.set(key, JSON.stringify(t), CODE_SECONDS);
      throw new AppError("BAD_CODE");
    }
    await tx(this.db, async (q) => {
      if (!(await this.repo.setEmail(q, u.id, t.email))) throw new AppError("BAD_CODE");
      await this.sessions.revokeOthers(q, u.id, keep);
      await audit(q, "email.changed", u.id, null, u.id);
      await this.notifications.enqueue(q, "security", `email-changed:${ticketId}`, u.email, mail.emailChanged());
    });
    await this.kv.del(key);
  }

  // ---- photo ----

  async setPhoto(id: string, base64: string) {
    const { bytes, type } = readImage(base64, PHOTO_MAX_BYTES);
    await this.repo.setPhoto(this.db, id, bytes, type);
    await audit(this.db, "photo.changed", id, null, id);
  }
  removePhoto(id: string) {
    return this.repo.setPhoto(this.db, id, null, null);
  }
  async photo(viewerId: string, userId: string) {
    const p = await this.repo.photoFor(this.db, viewerId, userId);
    if (!p) throw new AppError("NOT_FOUND");
    return { bytes: p.photo, type: p.photo_type };
  }

  // ---- change card, or set up a bank mandate ----

  async startMethodChange(u: SessionUser, kind: "card" | "direct_debit") {
    const callback = (reference: string) => `${this.cfg.APP_URL}/settings?tab=Payment+methods&method=${reference}`;
    if (kind === "card") {
      const reference = `card_${randomUUID().replaceAll("-", "")}`;
      await this.repo.insertMethodChange(this.db, reference, u.id, "card");
      const { authorizationUrl } = await this.payments.initialize({
        email: u.email,
        amountMinor: CARD_CHECK_MINOR,
        reference,
        callbackUrl: callback(reference),
        channels: ["card"],
        metadata: { purpose: "save_card", userId: u.id },
      });
      return { reference, authorizationUrl };
    }
    const m = await this.payments.initializeMandate({ email: u.email, callbackUrl: callback("mandate") });
    await this.repo.insertMethodChange(this.db, m.reference, u.id, "direct_debit");
    return { reference: m.reference, authorizationUrl: m.redirectUrl };
  }

  /** Only Paystack's answer changes the saved method. The webhook and the return page both end up here. */
  async confirmMethodChange(reference: string) {
    const c = await this.repo.methodChange(this.db, reference);
    if (!c) return "unknown" as const;
    if (c.status !== "pending") return c.status as "done" | "failed";
    if (c.kind === "direct_debit") {
      const m = await this.payments.verifyMandate(reference);
      if (!m.active || !m.code) return "pending" as const;
      await tx(this.db, async (q) => {
        await this.users.setCard(q, c.user_id, this.sealer.seal(m.code!), m.label);
        await this.repo.finishMethodChange(q, reference, "done");
        await audit(q, "direct_debit.saved", c.user_id, null, c.user_id);
      });
      return "done" as const;
    }
    const v = await this.payments.verify(reference);
    if (v.status !== "success") {
      if (["failed", "reversed", "abandoned"].includes(v.status) && v.status !== "abandoned") {
        await this.repo.finishMethodChange(this.db, reference, "failed");
        return "failed" as const;
      }
      return "pending" as const;
    }
    if (!v.authorization?.reusable) {
      await this.repo.finishMethodChange(this.db, reference, "failed");
      await this.refundCheck(reference);
      return "failed" as const;
    }
    await tx(this.db, async (q) => {
      await this.users.setCard(q, c.user_id, this.sealer.seal(v.authorization!.code), v.authorization!.label);
      await this.repo.finishMethodChange(q, reference, "done");
      await audit(q, "card.changed", c.user_id, null, c.user_id);
    });
    await this.refundCheck(reference);
    return "done" as const;
  }
  private async refundCheck(reference: string) {
    await this.payments.refund(reference).catch(async (e) => {
      if (!(e instanceof ProviderError)) throw e;
      // the check charge is owed back, and a person will see that it is
      await audit(this.db, "payment.duplicate_refund_due", reference, { reference, kind: "card_check" });
    });
  }
  async methodStatus(reference: string, userId: string) {
    const c = await this.repo.methodChange(this.db, reference);
    if (!c || c.user_id !== userId) throw new AppError("NOT_FOUND");
    return { status: await this.confirmMethodChange(reference) };
  }

  // ---- phone, for SMS and WhatsApp ----

  private requireTexts() {
    if (!this.texts.available) throw new AppError("NOT_AVAILABLE");
  }
  async startPhone(u: SessionUser, phone: string, channel: "sms" | "whatsapp") {
    this.requireTexts();
    const ticketId = randomUUID();
    const code = sixDigits();
    const t: PhoneTicket = { userId: u.id, phone, channel, code: this.code("phone", ticketId, code), tries: 0 };
    await this.kv.set(`phone:${ticketId}`, JSON.stringify(t), CODE_SECONDS);
    await this.texts.send({
      to: phone,
      channel,
      text: `Your Ajo code is ${code}. It expires in 10 minutes.`,
      idempotencyKey: `phone-${ticketId}`,
    });
    return ticketId;
  }
  async confirmPhone(u: SessionUser, ticketId: string, code: string) {
    const key = `phone:${ticketId}`;
    const raw = await this.kv.get(key);
    if (!raw) throw new AppError("BAD_CODE");
    const t = JSON.parse(raw) as PhoneTicket;
    if (t.userId !== u.id) throw new AppError("BAD_CODE");
    if (!sameText(t.code, this.code("phone", ticketId, code))) {
      t.tries += 1;
      if (t.tries >= MAX_TRIES) await this.kv.del(key);
      else await this.kv.set(key, JSON.stringify(t), CODE_SECONDS);
      throw new AppError("BAD_CODE");
    }
    await this.repo.setPhone(this.db, u.id, t.phone, t.channel);
    await audit(this.db, "phone.verified", u.id, { channel: t.channel }, u.id);
    await this.kv.del(key);
  }
  removePhone(id: string) {
    return this.repo.clearPhone(this.db, id);
  }

  // ---- identity, before receiving a pot ----

  /** The BVN goes to the provider and nowhere else: it isn't stored, logged or sent back. */
  async checkIdentity(u: SessionUser, bvn: string) {
    const i = await this.repo.identityInput(this.db, u.id);
    if (!i.bank_code || !i.account_enc) throw new AppError("NEEDS_ACCOUNT");
    const [first, ...rest] = i.name.trim().split(/\s+/);
    const r = await this.identity.verify({
      email: i.email,
      firstName: first ?? i.name,
      lastName: rest.join(" ") || (first ?? i.name),
      bvn,
      bankCode: i.bank_code,
      accountNumber: this.sealer.unseal(i.account_enc),
      customerCode: i.customer_code,
    });
    await this.repo.setIdentity(this.db, u.id, r.status, r.customerCode);
    await audit(this.db, "identity.checked", u.id, { status: r.status }, u.id);
    return { status: r.status };
  }
  async onIdentityResult(customerCode: string, ok: boolean) {
    const id = await this.repo.setIdentityByCustomer(this.db, customerCode, ok ? "verified" : "failed");
    if (id) await audit(this.db, "identity.result", id, { ok });
  }

  // ---- your data (NDPA) ----

  exportData(id: string) {
    return this.repo.exportAll(this.db, id);
  }
  async deleteAccount(u: SessionUser, password: string) {
    await this.requirePassword(u.id, password);
    await tx(this.db, async (q) => {
      if (await this.repo.blocksDeletion(q, u.id)) throw new AppError("CANT_DELETE");
      await this.repo.anonymise(q, u.id);
      await this.sessions.revokeAll(q, u.id);
      await audit(q, "account.deleted", u.id, null, u.id);
    });
  }

  // ---- goals: the pot planner ----

  async saveGoal(userId: string, g: { name: string; targetMinor: number; byDate: string }) {
    if (g.byDate <= todayInLagos())
      throw new AppError("VALIDATION", undefined, [{ path: "byDate", message: "Choose a date in the future" }]);
    return this.repo.insertGoal(this.db, userId, g);
  }
  removeGoal(userId: string, id: string) {
    return this.repo.removeGoal(this.db, userId, id);
  }
  async goals(userId: string): Promise<GoalDto[]> {
    const [goals, pots] = await Promise.all([
      this.repo.goals(this.db, userId),
      this.repo.myComingPots(this.db, userId),
    ]);
    const today = todayInLagos();
    return goals.map((g) => {
      const inTime = pots.filter((p) => p.due_on <= g.by_date);
      const expectedMinor = inTime.reduce((a, p) => a + Number(p.pot), 0);
      return {
        id: g.id,
        name: g.name,
        targetMinor: g.target_minor,
        byDate: g.by_date,
        expectedMinor,
        pots: inTime.map((p) => ({
          circleId: p.circle_id,
          circle: p.name,
          date: p.due_on,
          amountMinor: Number(p.pot),
        })),
        monthsLeft: roundsBetween(today, g.by_date, "monthly"),
        weeksLeft: roundsBetween(today, g.by_date, "weekly"),
      };
    });
  }

  // ---- message the owner ----

  /** A member writes to the owner; the owner answers one member. Nobody reads anyone else's. */
  async sendMessage(
    circleId: string,
    u: SessionUser,
    body: string,
    toUserId?: string,
    fileId?: string,
  ): Promise<MessageDto> {
    let sent = "";
    const to = await tx(this.db, async (q) => {
      const c = await this.repo.messageContext(q, circleId, u.id);
      if (!c) throw new AppError("NOT_FOUND");
      // anyone in the circle can write privately to anyone else in it; without a name it goes to the owner
      const to = toUserId ?? (c.owner_id === u.id ? undefined : c.owner_id);
      if (!to || to === u.id) throw new AppError("NOT_A_MEMBER");
      const person = await this.repo.personInCircle(q, circleId, to);
      if (!person) throw new AppError("NOT_A_MEMBER");
      const id = await this.repo.insertMessage(q, { circleId, fromId: u.id, toId: to, body, fileId });
      if (!id) throw new AppError("BAD_FILE");
      sent = id;
      await audit(q, "message.sent", circleId, { id }, u.id);
      if (wants(person.notify, "messages")) {
        await this.notifications.enqueue(
          q,
          "message",
          `message:${id}`,
          person.email,
          mail.message({
            who: u.name,
            circle: c.name,
            body,
            url: `${this.cfg.APP_URL}/circles/${circleId}/messages?with=${u.id}`,
          }),
        );
      }
      return to;
    });
    const message = this.toMessage(await this.repo.messageById(this.db, sent), u.id);
    // only the two people in this conversation are told, and they get the message itself
    await this.live.publish(circleId, { kind: "messages", message }, [u.id, to]).catch(() => {});
    return message;
  }

  private toMessage(m: Awaited<ReturnType<AccountRepository["messageById"]>>, userId: string): MessageDto {
    return {
      id: m.id,
      fromId: m.from_id,
      fromName: m.from_name,
      toId: m.to_id,
      toName: m.to_name,
      body: m.body,
      at: new Date(m.created_at).toISOString(),
      mine: m.from_id === userId,
      readAt: m.read_at ? new Date(m.read_at).toISOString() : null,
      file: m.file_id ? { id: m.file_id, name: m.file_name, type: m.file_type, size: m.file_size } : null,
    };
  }
  async messages(circleId: string, userId: string): Promise<MessageDto[]> {
    const c = await this.repo.messageContext(this.db, circleId, userId);
    if (!c) throw new AppError("NOT_FOUND");
    const rows = await this.repo.messages(this.db, circleId, userId);
    const senders = await this.repo.markRead(this.db, circleId, userId);
    // whoever wrote to you sees "Seen" at once
    if (senders.length) await this.live.publish(circleId, { kind: "read", by: userId }, senders).catch(() => {});
    return rows.map((m) => ({
      id: m.id,
      fromId: m.from_id,
      fromName: m.from_name,
      toId: m.to_id,
      toName: m.to_name,
      body: m.body,
      at: new Date(m.created_at).toISOString(),
      mine: m.from_id === userId,
      readAt: m.read_at ? new Date(m.read_at).toISOString() : null,
      file: m.file_id ? { id: m.file_id, name: m.file_name, type: m.file_type, size: m.file_size } : null,
    }));
  }
}
