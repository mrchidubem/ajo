import type {
  CircleDetailDto,
  CircleSummaryDto,
  CreatedInviteDto,
  InviteDto,
  MemberDto,
  MemberPayStatus,
  MemberRecordDto,
} from "@ajo/shared";
import type { Config } from "../../config.js";
import { earlyTurnCount, MAX_UNSTARTED, START_CLOSE_DAYS, START_NUDGE_DAYS } from "@ajo/shared";
import { audit } from "../../kernel/audit.js";
import { hmacBase64, sameText } from "../../kernel/crypto.js";
import { addPeriod, todayInLagos } from "../../kernel/dates.js";
import { type Db, type Q, tx } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import type { SessionUser } from "../../kernel/http.js";
import type { LedgerRepository } from "../ledger/repository.js";
import type { LedgerService } from "../ledger/service.js";
import type { NotificationService } from "../notifications/service.js";
import { wants } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { ProtectionRepository } from "../protection/repository.js";
import type { ProtectionService } from "../protection/service.js";
import type { CircleRepository, CircleRow } from "./repository.js";

const INVITE_DAYS = 7;

/** A row from listForUser, as the API shows it. Shared with the me module's home screen. */
export function toCircleSummary(c: any, userId: string): CircleSummaryDto {
  return {
    id: c.id,
    name: c.name,
    contributionMinor: c.contribution_minor,
    frequency: c.frequency,
    maxMembers: c.max_members,
    status: c.status,
    startsOn: c.starts_on,
    members: c.members,
    isOwner: c.owner_id === userId,
    iPaid: c.i_paid,
    autopay: c.autopay,
    moneyMode: c.money_mode,
    cycle: c.cycle_id
      ? {
          id: c.cycle_id,
          number: c.number,
          dueOn: c.due_on,
          status: c.cycle_status,
          recipientName: c.recipient_name,
          recipientIsMe: c.recipient_id === userId,
          paidCount: c.paid_count,
        }
      : null,
  };
}

export class CircleService {
  constructor(
    private readonly db: Db,
    private readonly repo: CircleRepository,
    private readonly ledgerRepo: LedgerRepository,
    private readonly ledger: LedgerService,
    private readonly notifications: NotificationService,
    private readonly protection: ProtectionService,
    private readonly protectionRepo: ProtectionRepository,
    private readonly cfg: Config,
  ) {}

  async create(
    u: SessionUser,
    b: {
      name: string;
      contributionMinor: number;
      frequency: string;
      maxMembers: number;
      startsOn: string;
      graceDays: number;
      holdbackPct: number;
      moneyMode: "online" | "cash";
      turnMode?: "owner" | "choose";
      earlyTurnCheck?: boolean;
    },
  ) {
    if (await this.protection.hasOpenDebt(u.id)) throw new AppError("OPEN_DEBT");
    if ((await this.repo.unstartedOwned(this.db, u.id)) >= MAX_UNSTARTED) throw new AppError("TOO_MANY_UNSTARTED");
    if (b.startsOn < todayInLagos())
      throw new AppError("START_DATE_PAST", undefined, [
        { path: "startsOn", message: "The start date cannot be in the past" },
      ]);
    return tx(this.db, async (q) => {
      const id = await this.repo.insert(q, { ownerId: u.id, ...b });
      await this.repo.addMember(q, id, u.id, 1);
      await audit(q, "circle.created", id, { name: b.name }, u.id);
      return id;
    });
  }

  async list(userId: string) {
    return (await this.repo.listForUser(this.db, userId)).map((c) => toCircleSummary(c, userId));
  }

  private async requireMember(circleId: string, userId: string) {
    const c = await this.repo.findForMember(this.db, circleId, userId);
    if (!c) throw new AppError("NOT_FOUND");
    return c;
  }
  async assertMember(circleId: string, userId: string) {
    await this.requireMember(circleId, userId);
  }

  async detail(circleId: string, userId: string): Promise<CircleDetailDto> {
    const c = await this.requireMember(circleId, userId);
    const today = todayInLagos();
    const cycles = await this.repo.cycles(this.db, circleId);
    const cur = cycles.find((y) => y.status !== "paid_out") ?? null;
    const rows = await this.repo.members(this.db, circleId, cur?.id ?? null, today);
    const reminded = cur ? await this.repo.remindedBy(this.db, cur.id, userId) : new Set<string>();
    const members: MemberDto[] = rows.map((m) => {
      const status: MemberPayStatus = m.status ?? "unpaid";
      return {
        userId: m.id,
        name: m.name,
        position: m.payout_position,
        isMe: m.id === userId,
        status,
        paidAt: m.paid_at ? new Date(m.paid_at).toISOString() : null,
        overdue: !!cur && status !== "paid" && cur.due_on < today,
        paidOnTime: m.on_time,
        paidTotal: m.total,
        receivedAt: m.received_at ? new Date(m.received_at).toISOString() : null,
        role: m.role,
        hasPhoto: m.has_photo,
        remindedByMe: reminded.has(m.id),
        verified: m.verified,
        autopay: m.autopay,
        record: m.show_record ? { onTime: m.rec_on_time, late: m.rec_late, missed: m.rec_missed } : null,
      };
    });
    const [missed, heldFromMe, outForMe] = await Promise.all([
      this.protectionRepo.missedInCircle(this.db, circleId),
      this.protectionRepo.holdback(this.db, circleId, userId),
      this.protectionRepo.outForMember(this.db, circleId, userId),
    ]);
    const toCycle = (y: (typeof cycles)[number]) => ({
      id: y.id,
      number: y.number,
      dueOn: y.due_on,
      status: y.status,
      recipientId: y.recipient_id,
      recipientName: y.recipient_name,
      paidOutAt: y.paid_out_at ? new Date(y.paid_out_at).toISOString() : null,
      netMinor: y.net_minor,
      holdbackMinor: y.holdback_minor,
      deductedMinor: y.deducted_minor,
    });
    return {
      circle: {
        id: c.id,
        name: c.name,
        contributionMinor: c.contribution_minor,
        frequency: c.frequency,
        maxMembers: c.max_members,
        status: c.status,
        startsOn: c.starts_on,
        createdAt: new Date(c.created_at).toISOString(),
        isOwner: c.owner_id === userId,
        ownerId: c.owner_id,
        canManage: c.owner_id === userId || c.role === "co_owner",
        ownerName: c.owner_name,
        poolBalanceMinor: await this.ledgerRepo.poolBalance(this.db, circleId),
        myAutopay: c.autopay,
        graceDays: c.grace_days,
        holdbackPct: c.holdback_pct,
        moneyMode: c.money_mode,
        turnMode: c.turn_mode,
        earlyTurnCheck: c.early_turn_check,
        cancelled:
          c.status === "cancelled" && c.cancelled_at
            ? { at: new Date(c.cancelled_at).toISOString(), reason: c.cancel_reason ?? "owner" }
            : null,
        againOf: c.again_of,
      },
      again: await this.againView(circleId, userId),
      protection: {
        heldFromMeMinor: heldFromMe,
        missed: missed.map((x) => ({
          id: x.id,
          cycleId: x.cycle_id,
          number: x.number,
          userId: x.user_id,
          name: x.name,
          creditorName: x.creditor_name,
          amountMinor: x.amount_minor,
          coveredMinor: x.covered_minor,
          owedMinor: x.status === "open" ? x.owed_minor : 0,
          status: x.status,
          how: x.settled_how,
          isMe: x.user_id === userId,
        })),
        comingToMe: outForMe.map((o) => ({
          id: o.id,
          amountMinor: o.amount_minor,
          reason: o.reason,
          status: o.status,
          at: new Date(o.sent_at ?? o.created_at).toISOString(),
        })),
      },
      members,
      cycles: cycles.map(toCycle),
      current: cur
        ? {
            ...toCycle(cur),
            paidCount: members.filter((m) => m.status === "paid").length,
            memberCount: members.length,
            potMinor: c.contribution_minor * members.length,
            myStatus: members.find((m) => m.isMe)?.status ?? "unpaid",
          }
        : null,
      books: await this.ledger.books(),
    };
  }

  private async againView(circleId: string, userId: string): Promise<CircleDetailDto["again"]> {
    const next = await this.repo.nextRound(this.db, circleId);
    if (!next) return null;
    return {
      circleId: next.id,
      status: next.status,
      ownerName: next.owner_name,
      inviteToken: next.status === "forming" ? this.inviteToken(next.id) : null,
      joined: await this.repo.isMember(this.db, next.id, userId),
    };
  }

  /**
   * The same group, one more round. The new circle starts with whoever asked for it; everyone from last time is told,
   * and joins with one tap. Nobody is signed up to pay anything until they say so.
   */
  async runAgain(circleId: string, u: SessionUser, startsOn: string) {
    if (await this.protection.hasOpenDebt(u.id)) throw new AppError("OPEN_DEBT");
    if (startsOn < todayInLagos())
      throw new AppError("START_DATE_PAST", undefined, [
        { path: "startsOn", message: "The start date cannot be in the past" },
      ]);
    return tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, u.id, true);
      if (!c) throw new AppError("NOT_FOUND");
      this.requireOwner(c, u.id);
      if (c.status !== "finished") throw new AppError("NOT_FINISHED");
      const already = await this.repo.nextRound(q, circleId);
      if (already) return already.id;
      const id = await this.repo.insert(q, {
        ownerId: u.id,
        name: c.name,
        contributionMinor: c.contribution_minor,
        frequency: c.frequency,
        maxMembers: c.max_members,
        startsOn,
        graceDays: c.grace_days,
        holdbackPct: c.holdback_pct,
        moneyMode: c.money_mode,
        turnMode: c.turn_mode,
        againOf: circleId,
      });
      await this.repo.addMember(q, id, u.id, 1);
      await audit(q, "circle.run_again", id, { from: circleId }, u.id);
      const url = `${this.cfg.APP_URL}/invites/${this.inviteToken(id)}`;
      for (const person of await this.repo.memberContacts(q, circleId)) {
        if (person.id === u.id) continue;
        await this.notifications.enqueue(
          q,
          "again",
          `again:${id}:${person.id}`,
          person.email,
          mail.again({ who: u.name, circle: c.name, amount: c.contribution_minor, url }),
        );
      }
      return id;
    });
  }

  /** Who decides the order. Owner or co-owner, before the start. */
  async setTurnMode(circleId: string, userId: string, mode: "owner" | "choose") {
    await tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, userId, true);
      if (!c) throw new AppError("NOT_FOUND");
      this.requireOwner(c, userId);
      if (c.status !== "forming") throw new AppError("ALREADY_STARTED");
      await this.repo.setTurnMode(q, circleId, mode);
      await audit(q, "circle.turn_mode", circleId, { mode }, userId);
    });
  }

  /** The circle's lock makes "is it free?" and taking it one step, so two people can't get the same turn. */
  async pickTurn(circleId: string, userId: string, position: number) {
    await tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, userId, true);
      if (!c) throw new AppError("NOT_FOUND");
      if (c.status !== "forming") throw new AppError("ALREADY_STARTED");
      if (c.turn_mode !== "choose") throw new AppError("OWNER_SETS_ORDER");
      if (position > c.max_members) throw new AppError("BAD_ORDER");
      const holder = await this.repo.turnHolder(q, circleId, position);
      if (holder === userId) return;
      if (holder) throw new AppError("TURN_TAKEN");
      if (c.early_turn_check && position <= earlyTurnCount(c.max_members)) {
        const me = (await this.repo.readiness(q, circleId)).find((x) => x.id === userId);
        if (!me?.verified || !me.autopay) throw new AppError("EARLY_TURN_TRUST");
      }
      await this.repo.setPosition(q, circleId, userId, position);
      await audit(q, "circle.turn_picked", circleId, { position }, userId);
    });
  }

  /** Every early turn (by the order the circle will start with) is held by someone ready for it. */
  private async assertEarlyTurnsReady(q: Q, circleId: string, order: string[]) {
    const ready = new Map((await this.repo.readiness(q, circleId)).map((x) => [x.id, x.verified && x.autopay]));
    const early = order.slice(0, earlyTurnCount(order.length));
    if (early.some((id) => !ready.get(id))) throw new AppError("EARLY_TURN_TRUST");
  }

  /** The owner cancels a circle that hasn't started. Nobody has paid, so nothing moves; everyone who joined is told. */
  async cancel(circleId: string, userId: string) {
    await tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, userId, true);
      if (!c) throw new AppError("NOT_FOUND");
      if (c.owner_id !== userId) throw new AppError("NOT_OWNER");
      if (c.status === "cancelled") return;
      if (!(await this.repo.cancel(q, circleId, "owner"))) throw new AppError("ALREADY_STARTED");
      await audit(q, "circle.cancelled", circleId, { reason: "owner" }, userId);
      await this.tellCancelled(q, c, "owner", userId);
    });
  }

  private async tellCancelled(q: Q, c: CircleRow, reason: "owner" | "expired", except?: string) {
    for (const p of await this.repo.memberContacts(q, c.id)) {
      if (p.id === except) continue;
      await this.notifications.enqueue(
        q,
        "cancelled",
        `cancelled:${c.id}:${p.id}`,
        p.email,
        mail.cancelled({ circle: c.name, reason, owner: p.id === c.owner_id, url: `${this.cfg.APP_URL}/circles` }),
      );
    }
  }

  /**
   * Daily: an unstarted circle whose start date passed 7 days ago gets one reminder to its owner; at 30 days Ajo
   * closes it and tells everyone in it. Nothing was paid, so nothing moves.
   */
  async tidyUnstarted(today = todayInLagos()) {
    let closed = 0;
    for (const c of await this.repo.pastStart(this.db, today, START_NUDGE_DAYS)) {
      if (c.days_past >= START_CLOSE_DAYS) {
        await tx(this.db, async (q) => {
          const row = await this.repo.lockById(q, c.id);
          if (!row || !(await this.repo.cancel(q, c.id, "expired"))) return;
          await audit(q, "circle.cancelled", c.id, { reason: "expired" });
          await this.tellCancelled(q, row, "expired");
          closed++;
        });
      } else {
        const owner = (await this.repo.memberContacts(this.db, c.id)).find((p) => p.id === c.owner_id);
        if (!owner) continue;
        await this.notifications.enqueue(
          this.db,
          "start-nudge",
          `start-nudge:${c.id}`,
          owner.email,
          mail.startNudge({
            circle: c.name,
            closesOn: new Date(
              Date.parse(`${String(c.starts_on).slice(0, 10)}T00:00:00Z`) + START_CLOSE_DAYS * 86_400_000,
            )
              .toISOString()
              .slice(0, 10),
            url: `${this.cfg.APP_URL}/circles/${c.id}`,
          }),
        );
      }
    }
    return closed;
  }

  /** The owner (or a co-owner) renames the circle. Only the name changes; every rule and payment stays. */
  async rename(circleId: string, userId: string, name: string) {
    await tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, userId, true);
      if (!c || c.status === "cancelled") throw new AppError("NOT_FOUND");
      this.requireOwner(c, userId);
      if (c.name === name) return;
      await this.repo.rename(q, circleId, name);
      await audit(q, "circle.renamed", circleId, { from: c.name, to: name }, userId);
    });
  }

  /** Your own yes (or no) to the circle seeing your payment record: on-time, late and missed counts. */
  async setShowRecord(circleId: string, userId: string, on: boolean) {
    await tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, userId);
      if (!c) throw new AppError("NOT_FOUND");
      await this.repo.setShowRecord(q, circleId, userId, on);
      await audit(q, on ? "record.shown_to_circle" : "record.hidden_from_circle", circleId, null, userId);
    });
  }

  /** The owner's rule: early turns need a checked identity and autopay. Set before the start. */
  async setEarlyTurnCheck(circleId: string, userId: string, on: boolean) {
    await tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, userId, true);
      if (!c) throw new AppError("NOT_FOUND");
      this.requireOwner(c, userId);
      if (c.status !== "forming") throw new AppError("ALREADY_STARTED");
      await this.repo.setEarlyTurnCheck(q, circleId, on);
      await audit(q, "circle.early_turn_check", circleId, { on }, userId);
    });
  }

  /** Owner-only, before the start. Must name every member once. */
  async setOrder(circleId: string, userId: string, userIds: string[]) {
    await tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, userId, true);
      if (!c) throw new AppError("NOT_FOUND");
      this.requireOwner(c, userId);
      if (c.status !== "forming") throw new AppError("ALREADY_STARTED");
      if (c.turn_mode === "choose") throw new AppError("MEMBERS_CHOOSE");
      const current = await this.repo.memberIds(q, circleId);
      const same =
        current.length === userIds.length &&
        new Set(userIds).size === userIds.length &&
        userIds.every((x) => current.includes(x));
      if (!same) throw new AppError("BAD_ORDER");
      for (const [i, id] of userIds.entries()) await this.repo.setPosition(q, circleId, id, i + 1);
      await audit(q, "circle.order_set", circleId, { userIds }, userId);
    });
  }

  /** The owner or a co-owner. Only the owner can hand the circle over or name a co-owner. */
  private requireOwner(c: CircleRow & { role?: string }, userId: string) {
    if (c.owner_id !== userId && c.role !== "co_owner") throw new AppError("NOT_OWNER");
  }

  /** Fixes the order for good and creates one cycle per member. A late start moves to today. */
  async start(circleId: string, userId: string) {
    await tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, userId, true);
      if (!c) throw new AppError("NOT_FOUND");
      this.requireOwner(c, userId);
      if (c.status !== "forming") throw new AppError("ALREADY_STARTED");
      const members = await this.repo.memberIds(q, circleId);
      if (members.length < 2) throw new AppError("TOO_FEW_MEMBERS");
      if (c.early_turn_check) await this.assertEarlyTurnsReady(q, circleId, members);
      const today = todayInLagos();
      const first = c.starts_on < today ? today : c.starts_on;
      for (const [i, recipientId] of members.entries()) {
        await this.repo.insertCycle(q, {
          circleId,
          number: i + 1,
          dueOn: addPeriod(first, c.frequency, i),
          recipientId,
        });
        // where members chose, turns can have gaps: from here on, a turn is the cycle's number
        await this.repo.setPosition(q, circleId, recipientId, i + 1);
      }
      await this.repo.markRunning(q, circleId, first);
      await audit(q, "circle.started", circleId, { members: members.length }, userId);
      const people = await this.repo.memberContacts(q, circleId);
      for (const [i, person] of people.entries()) {
        await this.notifications.enqueue(
          q,
          "started",
          `started:${circleId}:${person.id}`,
          person.email,
          mail.started({
            circle: c.name,
            amount: c.contribution_minor,
            due: first,
            turn: i + 1,
            total: people.length,
            turnDue: addPeriod(first, c.frequency, i),
            url: `${this.cfg.APP_URL}/circles/${circleId}`,
          }),
        );
      }
    });
  }

  private inviteSignature(circleId: string, expires: number) {
    return hmacBase64(this.cfg.CSRF_SECRET, `invite:${circleId}:${expires}`);
  }

  private inviteToken(circleId: string, expires = Math.floor(Date.now() / 1000) + INVITE_DAYS * 86_400) {
    return `${circleId}.${expires}.${this.inviteSignature(circleId, expires)}`;
  }

  async createInvite(circleId: string, userId: string): Promise<CreatedInviteDto> {
    const c = await this.requireMember(circleId, userId);
    this.requireOwner(c, userId);
    if (c.status !== "forming") throw new AppError("ALREADY_STARTED");
    const expires = Math.floor(Date.now() / 1000) + INVITE_DAYS * 86_400;
    const token = this.inviteToken(circleId, expires);
    return { token, url: `${this.cfg.APP_URL}/invites/${token}`, expiresAt: new Date(expires * 1000).toISOString() };
  }

  /** For a link preview: what an invite says, or nothing if it has gone bad. */
  async inviteForCard(token: string) {
    try {
      return await this.readInvite(token, null);
    } catch (e) {
      if (e instanceof AppError) return null;
      throw e;
    }
  }

  /** The token is signed: tampered, expired or malformed all answer the same. */
  private circleIdFromInvite(token: string) {
    const [circleId, expiresText, signature] = token.split(".");
    const expires = Number(expiresText);
    if (!circleId || !signature || !Number.isInteger(expires)) throw new AppError("BAD_INVITE");
    if (!sameText(signature, this.inviteSignature(circleId, expires)) || expires < Date.now() / 1000)
      throw new AppError("BAD_INVITE");
    return circleId;
  }

  async readInvite(token: string, userId: string | null): Promise<InviteDto> {
    const circleId = this.circleIdFromInvite(token);
    const c = await this.repo.inviteView(this.db, circleId);
    if (!c) throw new AppError("BAD_INVITE");
    return {
      id: c.id,
      name: c.name,
      contributionMinor: c.contribution_minor,
      frequency: c.frequency,
      maxMembers: c.max_members,
      status: c.status,
      startsOn: c.starts_on,
      ownerName: c.owner_name,
      members: c.members,
      graceDays: c.grace_days,
      holdbackPct: c.holdback_pct,
      moneyMode: c.money_mode,
      turnMode: c.turn_mode,
      alreadyMember: userId ? await this.repo.isMember(this.db, circleId, userId) : false,
    };
  }

  /** The lock makes "is there a place left?" and taking it one step, so two people can't both get the last one. */
  async acceptInvite(token: string, u: SessionUser, agreedVersion: string) {
    const circleId = this.circleIdFromInvite(token);
    if (await this.protection.hasOpenDebt(u.id)) throw new AppError("OPEN_DEBT");
    await tx(this.db, async (q) => {
      const c = await this.repo.lockById(q, circleId);
      if (!c) throw new AppError("BAD_INVITE");
      if (c.status === "cancelled") throw new AppError("CIRCLE_CANCELLED");
      if (c.status !== "forming") throw new AppError("ALREADY_STARTED");
      const members = await this.repo.memberIds(q, circleId);
      if (members.includes(u.id)) throw new AppError("ALREADY_MEMBER");
      if (members.length >= c.max_members) throw new AppError("CIRCLE_FULL");
      // someone new starts at the back; the owner can move them forward
      const turn = await this.repo.lastFreeTurn(q, circleId);
      await this.repo.addMember(q, circleId, u.id, turn);
      // what they agreed to, in the book: the wording's version and the turn they were given
      await audit(q, "circle.joined", circleId, { agreed: true, version: agreedVersion, turn }, u.id);
      const owner = await this.repo.ownerContact(q, circleId);
      const url = `${this.cfg.APP_URL}/circles/${circleId}`;
      // the time is in the key because someone can leave and come back, and that is news too
      const when = Date.now();
      if (wants(owner.notify, "joins")) {
        await this.notifications.enqueue(
          q,
          "joined",
          `joined:${circleId}:${u.id}:${when}`,
          owner.email,
          mail.joined({ who: u.name, circle: c.name, url }),
        );
      }
      await this.notifications.enqueue(
        q,
        "youre-in",
        `youre-in:${circleId}:${u.id}:${when}`,
        u.email,
        mail.youreIn({ circle: c.name, url }),
      );
    });
    return circleId;
  }

  async leave(circleId: string, u: SessionUser) {
    await tx(this.db, async (q) => {
      const c = await this.repo.findForMember(q, circleId, u.id, true);
      if (!c) throw new AppError("NOT_FOUND");
      if (c.owner_id === u.id) throw new AppError("OWNER_CANNOT_LEAVE");
      if (c.status !== "forming") throw new AppError("ALREADY_STARTED");
      await this.repo.removeMember(q, circleId, u.id, c.turn_mode === "choose");
      await audit(q, "circle.left", circleId, null, u.id);
      const owner = await this.repo.ownerContact(q, circleId);
      if (wants(owner.notify, "joins")) {
        await this.notifications.enqueue(
          q,
          "left",
          `left:${circleId}:${u.id}:${Date.now()}`,
          owner.email,
          mail.left({ who: u.name, circle: c.name, url: `${this.cfg.APP_URL}/circles/${circleId}` }),
        );
      }
    });
  }

  async setAutopay(circleId: string, userId: string, on: boolean) {
    await this.requireMember(circleId, userId);
    if (on && !(await this.repo.hasCard(this.db, userId))) throw new AppError("NO_CARD");
    await this.repo.setAutopay(this.db, circleId, userId, on);
    await audit(this.db, on ? "autopay.on" : "autopay.off", circleId, null, userId);
  }

  /** Only someone in the same circle can see a member's record, and only that circle's. */
  async memberRecord(circleId: string, viewerId: string, userId: string): Promise<MemberRecordDto> {
    await this.requireMember(circleId, viewerId);
    const r = await this.repo.memberRecord(this.db, circleId, userId, todayInLagos());
    if (!r) throw new AppError("NOT_FOUND");
    return {
      name: r.name,
      since: new Date(r.created_at).toISOString(),
      circle: r.circle,
      record: r.record,
      onTime: r.record.filter(Boolean).length,
      total: r.record.length,
      circlesFinished: r.finished,
      potsReceived: r.pots,
    };
  }

  async statement(circleId: string, userId: string) {
    await this.requireMember(circleId, userId);
    return this.ledger.statement(circleId);
  }
  async statementCsv(circleId: string, userId: string) {
    return this.ledger.statementCsv(await this.statement(circleId, userId));
  }
}
