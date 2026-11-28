import type { CircleTurnsDto } from "@ajo/shared";
import type { Config } from "../../config.js";
import { earlyTurnCount } from "@ajo/shared";
import { audit } from "../../kernel/audit.js";
import { type Db, type Q, tx } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import type { CircleRepository } from "../circles/repository.js";
import { type NotificationService, wants } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { TrustRepository } from "../trust/repository.js";
import type { TurnRepository, VoteRow } from "./repository.js";

const iso = (v: string) => new Date(v).toISOString();

/**
 * Changing who collects when, always by agreement and always on the record. No money ever moves here:
 * a turn can't be bought or sold through Ajo, and every change reaches every member.
 */
export class TurnService {
  constructor(
    private readonly db: Db,
    private readonly repo: TurnRepository,
    private readonly circles: CircleRepository,
    private readonly trust: TrustRepository,
    private readonly notifications: NotificationService,
    private readonly cfg: Config,
  ) {}

  private url(circleId: string) {
    return `${this.cfg.APP_URL}/circles/${circleId}/turns`;
  }
  private async requireMember(q: Q, circleId: string, userId: string) {
    const m = await this.repo.memberRow(q, circleId, userId);
    if (!m) throw new AppError("NOT_FOUND");
    return m;
  }

  /** Tells everyone in the circle, once each. */
  private async tellEveryone(q: Q, circleId: string, key: string, what: string, circleName: string) {
    for (const m of await this.repo.contacts(q, circleId)) {
      if (!wants(m.notify, "joins")) continue;
      await this.notifications.enqueue(
        q,
        "turns",
        `turns:${key}:${m.id}`,
        m.email,
        mail.turnChange({ what, circle: circleName, url: this.url(circleId) }),
      );
    }
  }

  async view(circleId: string, userId: string): Promise<CircleTurnsDto> {
    const me = await this.requireMember(this.db, circleId, userId);
    const [swaps, votes, handover, people] = await Promise.all([
      this.repo.swaps(this.db, circleId),
      this.repo.votes(this.db, circleId),
      this.repo.openHandover(this.db, circleId),
      this.repo.contacts(this.db, circleId),
    ]);
    const open = votes.find((v) => v.status === "open");
    const eligible = (v: { kind: string; asked_by: string }) => this.eligibleCount(people.length, v.kind);
    return {
      swaps: swaps.map((s) => ({
        id: s.id,
        fromId: s.from_id,
        fromName: s.from_name,
        toId: s.to_id,
        toName: s.to_name,
        reason: s.reason,
        status: s.status,
        at: iso(s.created_at),
        forMe: s.status === "asked" && s.to_id === userId,
        fromMe: s.status === "asked" && s.from_id === userId,
      })),
      votes: votes.map((v) => ({
        id: v.id,
        kind: v.kind,
        subjectName: v.subject_name,
        askedByName: v.asked_by_name,
        reason: v.reason,
        status: v.status,
        yes: v.yes,
        no: v.no,
        eligible: eligible(v),
        expiresAt: iso(v.expires_at),
      })),
      openVote: open
        ? {
            id: open.id,
            myBallot: await this.repo.myBallot(this.db, open.id, userId),
            canVote: this.canVote(open, userId, me.owner_id),
          }
        : null,
      handover: handover ? { toId: handover.to_id, toName: handover.to_name, forMe: handover.to_id === userId } : null,
      coOwnerIds: people.filter((p) => p.role === "co_owner").map((p) => p.id),
      myRole: me.owner_id === userId ? "owner" : me.role,
      shareRecord: me.share_record,
    };
  }

  // ---- turn swap (F3) ----

  async askSwap(circleId: string, userId: string, toUserId: string, reason?: string) {
    await tx(this.db, async (q) => {
      const me = await this.requireMember(q, circleId, userId);
      if (me.status !== "running") throw new AppError("CYCLE_CLOSED");
      const target = (await this.repo.contacts(q, circleId)).find((p) => p.id === toUserId);
      if (!target || toUserId === userId) throw new AppError("NOT_A_MEMBER");
      await this.assertSwappable(q, circleId, userId, toUserId);
      const id = await this.repo.insertSwap(q, { circleId, fromId: userId, toId: toUserId, reason: reason ?? null });
      if (!id) throw new AppError("ALREADY_DONE", "You already have a swap waiting for an answer");
      await audit(q, "turn.swap_asked", circleId, { to: toUserId }, userId);
      await this.notifications.enqueue(
        q,
        "turns",
        `swap-asked:${id}`,
        target.email,
        mail.swapAsked({ circle: me.name, reason: reason ?? "", url: this.url(circleId) }),
      );
    });
  }

  /** Where the circle asks for it, nobody moves into an early turn without a checked identity and autopay. */
  private async assertEarlyTurnFor(q: Q, circleId: string, moves: [string, number][]) {
    const { on, n } = await this.circles.earlyRule(q, circleId);
    if (!on) return;
    const ready = new Map((await this.circles.readiness(q, circleId)).map((x) => [x.id, x.verified && x.autopay]));
    if (moves.some(([id, turn]) => turn <= earlyTurnCount(n) && !ready.get(id))) throw new AppError("EARLY_TURN_TRUST");
  }

  /** Neither turn may be gone, or on its way. */
  private async assertSwappable(q: Q, circleId: string, a: string, b: string) {
    const [x, y] = [await this.repo.lockTurn(q, circleId, a), await this.repo.lockTurn(q, circleId, b)];
    if (!x || !y || x.status === "paid_out" || y.status === "paid_out") throw new AppError("ALREADY_RECEIVED");
    if (x.status !== "open" || y.status !== "open" || x.payout_attempt > 0 || y.payout_attempt > 0)
      throw new AppError("TURN_LOCKED");
    return [x, y] as const;
  }

  async decideSwap(id: string, userId: string, yes: boolean) {
    await tx(this.db, async (q) => {
      const s = await this.repo.swap(q, id, true);
      if (!s || (s.to_id !== userId && s.from_id !== userId)) throw new AppError("NOT_FOUND");
      if (s.status !== "asked") throw new AppError("ALREADY_DONE");
      // the person asked answers; the person asking can only take it back
      if (s.from_id === userId) {
        if (yes) throw new AppError("NOT_YOUR_TURN_TO_CONFIRM");
        await this.repo.decideSwap(q, id, "cancelled");
        return;
      }
      if (new Date(s.expires_at).getTime() < Date.now()) {
        await this.repo.decideSwap(q, id, "expired");
        return;
      }
      if (!yes) {
        await this.repo.decideSwap(q, id, "declined");
        await audit(q, "turn.swap_declined", s.circle_id, { from: s.from_id }, userId);
        return;
      }
      await this.repo.lockCircle(q, s.circle_id);
      const [from, to] = await this.assertSwappable(q, s.circle_id, s.from_id, s.to_id);
      await this.assertEarlyTurnFor(q, s.circle_id, [
        [s.to_id, from.number],
        [s.from_id, to.number],
      ]);
      await this.repo.setRecipient(q, from.id, s.to_id, s.circle_id, from.number);
      await this.repo.setRecipient(q, to.id, s.from_id, s.circle_id, to.number);
      await this.repo.decideSwap(q, id, "agreed");
      await audit(
        q,
        "turn.swapped",
        s.circle_id,
        { from: s.from_id, to: s.to_id, turns: [from.number, to.number] },
        userId,
      );
      const c = await this.requireMember(q, s.circle_id, userId);
      const people = await this.repo.contacts(q, s.circle_id);
      const name = (uid: string) => people.find((p) => p.id === uid)?.name ?? "";
      await this.tellEveryone(
        q,
        s.circle_id,
        `swap:${id}`,
        `${name(s.from_id)} and ${name(s.to_id)} agreed to swap turns ${from.number} and ${to.number}.`,
        c.name,
      );
    });
  }

  // ---- votes: emergency turn (F4), replacing an owner who has gone (F15) ----

  private eligibleCount(memberCount: number, _kind: string) {
    return Math.max(1, memberCount - 1); // everyone except the person it's about
  }
  private canVote(v: { kind: string; asked_by: string; subject_id?: string }, userId: string, ownerId: string) {
    return v.kind === "emergency_turn" ? v.asked_by !== userId : ownerId !== userId;
  }

  async askEmergency(circleId: string, userId: string, reason: string) {
    await tx(this.db, async (q) => {
      const me = await this.requireMember(q, circleId, userId);
      if (me.status !== "running") throw new AppError("CYCLE_CLOSED");
      const current = await this.repo.currentNumber(q, circleId);
      const future = current === null ? [] : await this.circles.futureTurns(q, circleId, current);
      const at = future.findIndex((t) => t.recipient_id === userId);
      if (at < 0) throw new AppError("ALREADY_RECEIVED");
      if (at === 0) throw new AppError("ALREADY_DONE", "You are already next");
      await this.openVote(q, { circleId, kind: "emergency_turn", subjectId: userId, askedBy: userId, reason }, me.name);
    });
  }

  async askReplaceOwner(circleId: string, userId: string, newOwnerId: string, reason: string) {
    await tx(this.db, async (q) => {
      const me = await this.requireMember(q, circleId, userId);
      const target = await this.repo.memberRow(q, circleId, newOwnerId);
      if (!target || newOwnerId === me.owner_id) throw new AppError("NOT_A_MEMBER");
      if (me.owner_id === userId) throw new AppError("NOT_OWNER", "Use handover to pass on your own circle");
      await this.openVote(
        q,
        { circleId, kind: "replace_owner", subjectId: newOwnerId, askedBy: userId, reason },
        me.name,
      );
    });
  }

  private async openVote(
    q: Q,
    v: { circleId: string; kind: string; subjectId: string; askedBy: string; reason: string },
    circleName: string,
  ) {
    const id = await this.repo.insertVote(q, v);
    if (!id) throw new AppError("VOTE_OPEN");
    await audit(q, "vote.opened", v.circleId, { kind: v.kind, subject: v.subjectId, reason: v.reason }, v.askedBy);
    for (const m of await this.repo.contacts(q, v.circleId)) {
      if (m.id === v.askedBy) continue;
      await this.notifications.enqueue(
        q,
        "turns",
        `vote:${id}:${m.id}`,
        m.email,
        mail.voteOpened({ circle: circleName, kind: v.kind, reason: v.reason, url: this.url(v.circleId) }),
      );
    }
  }

  async cast(voteId: string, userId: string, yes: boolean) {
    await tx(this.db, async (q) => {
      const v = await this.repo.vote(q, voteId, true);
      if (!v) throw new AppError("NOT_FOUND");
      const me = await this.requireMember(q, v.circle_id, userId);
      if (v.status !== "open") throw new AppError("ALREADY_DONE");
      if (!this.canVote(v, userId, me.owner_id)) throw new AppError("NOT_YOUR_TURN_TO_CONFIRM");
      if (!(await this.repo.castBallot(q, voteId, userId, yes))) throw new AppError("ALREADY_DONE");
      await audit(q, "vote.cast", voteId, { yes }, userId);
      await this.decide(q, v, me.name);
    });
  }

  /** An emergency turn needs more than half; replacing an owner needs two thirds. Decided as soon as it is certain. */
  private async decide(q: Q, v: VoteRow, circleName: string) {
    const people = (await this.repo.contacts(q, v.circle_id)).length;
    const eligible = this.eligibleCount(people, v.kind);
    const { yes, no } = await this.repo.tally(q, v.id);
    const needed = v.kind === "emergency_turn" ? Math.floor(eligible / 2) + 1 : Math.ceil((eligible * 2) / 3);
    if (yes >= needed) {
      await this.repo.lockCircle(q, v.circle_id);
      const applied = v.kind === "emergency_turn" ? await this.moveToNext(q, v) : await this.changeOwner(q, v);
      await this.repo.closeVote(q, v.id, applied ? "passed" : "failed");
      await audit(q, applied ? "vote.passed" : "vote.failed", v.id, { yes, no });
      if (applied) {
        await this.tellEveryone(
          q,
          v.circle_id,
          `vote-passed:${v.id}`,
          v.kind === "emergency_turn"
            ? "The circle voted yes to an emergency turn. The order has changed."
            : "The circle voted in a new owner.",
          circleName,
        );
      }
    } else if (eligible - no < needed) {
      await this.repo.closeVote(q, v.id, "failed");
      await audit(q, "vote.failed", v.id, { yes, no });
    }
  }

  private async moveToNext(q: Q, v: VoteRow) {
    const current = await this.repo.currentNumber(q, v.circle_id);
    if (current === null) return false;
    const future = await this.circles.futureTurns(q, v.circle_id, current);
    const at = future.findIndex((t) => t.recipient_id === v.subject_id);
    if (at < 0) return false;
    const order = future.map((t) => t.recipient_id);
    order.splice(at, 1);
    order.unshift(v.subject_id);
    await this.circles.applyFutureOrder(q, v.circle_id, future, order);
    await audit(q, "turn.emergency", v.circle_id, { userId: v.subject_id });
    return true;
  }
  private async changeOwner(q: Q, v: VoteRow) {
    await this.repo.setOwner(q, v.circle_id, v.subject_id);
    await audit(q, "circle.owner_changed", v.circle_id, { to: v.subject_id, by: "vote" });
    return true;
  }

  /** Daily: three days and no answer. */
  async expireOld() {
    await this.repo.expireSwaps(this.db);
    for (const id of await this.repo.expiredVotes(this.db)) {
      await this.repo.closeVote(this.db, id, "expired");
      await audit(this.db, "vote.expired", id);
    }
  }

  // ---- who runs the circle (F15) ----

  async setCoOwner(circleId: string, ownerId: string, userId: string, on: boolean) {
    await tx(this.db, async (q) => {
      const me = await this.requireMember(q, circleId, ownerId);
      if (me.owner_id !== ownerId) throw new AppError("NOT_OWNER");
      const target = await this.repo.memberRow(q, circleId, userId);
      if (!target || userId === ownerId) throw new AppError("NOT_A_MEMBER");
      await this.repo.setRole(q, circleId, userId, on ? "co_owner" : "member");
      await audit(q, on ? "circle.co_owner_added" : "circle.co_owner_removed", circleId, { userId }, ownerId);
    });
  }

  async offerHandover(circleId: string, ownerId: string, toId: string) {
    await tx(this.db, async (q) => {
      const me = await this.requireMember(q, circleId, ownerId);
      if (me.owner_id !== ownerId) throw new AppError("NOT_OWNER");
      const target = (await this.repo.contacts(q, circleId)).find((p) => p.id === toId);
      if (!target || toId === ownerId) throw new AppError("NOT_A_MEMBER");
      if (!(await this.repo.offerHandover(q, circleId, toId))) throw new AppError("ALREADY_DONE");
      await audit(q, "circle.handover_offered", circleId, { to: toId }, ownerId);
      await this.notifications.enqueue(
        q,
        "turns",
        `handover:${circleId}:${toId}:${Date.now()}`,
        target.email,
        mail.handoverOffered({ circle: me.name, url: this.url(circleId) }),
      );
    });
  }

  /** The new owner accepts or declines; the current owner can take the offer back. */
  async decideHandover(circleId: string, userId: string, yes: boolean) {
    await tx(this.db, async (q) => {
      const me = await this.requireMember(q, circleId, userId);
      const h = await this.repo.openHandover(q, circleId, true);
      if (!h) throw new AppError("NOT_FOUND");
      if (h.to_id !== userId && me.owner_id !== userId) throw new AppError("NOT_FOUND");
      if (h.to_id !== userId || !yes) {
        if (h.to_id !== userId && yes) throw new AppError("NOT_YOUR_TURN_TO_CONFIRM");
        await this.repo.closeHandover(q, h.id, "cancelled");
        await audit(q, "circle.handover_cancelled", circleId, { to: h.to_id }, userId);
        return;
      }
      await this.repo.setOwner(q, circleId, userId);
      await this.repo.closeHandover(q, h.id, "accepted");
      await audit(q, "circle.owner_changed", circleId, { to: userId, by: "handover" }, userId);
      await this.tellEveryone(q, circleId, `owner:${h.id}`, `${h.to_name} is now the owner of this circle.`, me.name);
    });
  }

  // ---- order by payment record ----

  setShareRecord(circleId: string, userId: string, on: boolean) {
    return tx(this.db, async (q) => {
      await this.requireMember(q, circleId, userId);
      await this.repo.setShareRecord(q, circleId, userId, on);
      await audit(q, on ? "record.shared_with_circle" : "record.unshared_with_circle", circleId, null, userId);
    });
  }

  /**
   * Before the start, the owner can order the circle by payment record: those who agreed to share a good one
   * collect first, then those with no record yet, and anyone with a missed payment goes last. Only the order
   * shows, never anyone's record.
   */
  async orderByRecord(circleId: string, userId: string) {
    await tx(this.db, async (q) => {
      const c = await this.circles.findForMember(q, circleId, userId, true);
      if (!c) throw new AppError("NOT_FOUND");
      if (c.owner_id !== userId && c.role !== "co_owner") throw new AppError("NOT_OWNER");
      if (c.status !== "forming") throw new AppError("ALREADY_STARTED");
      if (c.turn_mode === "choose") throw new AppError("MEMBERS_CHOOSE");
      const people = await this.repo.contacts(q, circleId);
      const scored = [];
      for (const [i, p] of people.entries()) {
        const r = p.share_record ? await this.trust.recordFor(q, p.id) : null;
        const total = r ? r.on_time + r.late + r.missed : 0;
        const score = !r || total === 0 ? 0 : r.missed > 0 ? -1 : r.on_time / total;
        scored.push({ id: p.id, score, weight: total, i });
      }
      scored.sort((a, b) => b.score - a.score || b.weight - a.weight || a.i - b.i);
      for (const [i, s] of scored.entries()) await this.circles.setPosition(q, circleId, s.id, i + 1);
      await audit(q, "circle.ordered_by_record", circleId, null, userId);
    });
  }
}
