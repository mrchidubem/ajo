import type { ActivityDto, DebtDto, HomeDto, OwedDto, PaymentsDto, UpcomingRowDto } from "@ajo/shared";
import { todayInLagos } from "../../kernel/dates.js";
import type { Db } from "../../kernel/db.js";
import { naira } from "../../kernel/money.js";
import type { CircleRepository } from "../circles/repository.js";
import { toCircleSummary } from "../circles/service.js";
import type { UserRepository } from "../users/repository.js";
import type { MeRepository } from "./repository.js";

const yearStart = () => `${todayInLagos().slice(0, 4)}-01-01`;

export class MeService {
  constructor(
    private readonly db: Db,
    private readonly repo: MeRepository,
    private readonly circles: CircleRepository,
    private readonly users: UserRepository,
  ) {}

  private async owed(userId: string): Promise<OwedDto[]> {
    return (await this.repo.owed(this.db, userId)).map((x) => ({
      circleId: x.circle_id,
      circle: x.name,
      cycleId: x.cycle_id,
      amountMinor: x.contribution_minor,
      dueOn: x.due_on,
      recipientName: x.recipient_name,
      recipientIsMe: x.recipient_id === userId,
      potMinor: x.contribution_minor * x.members,
      lastOne: x.paid === x.members - 1,
    }));
  }

  private async debts(userId: string): Promise<DebtDto[]> {
    return (await this.repo.debts(this.db, userId)).map((d) => ({
      circleId: d.circle_id,
      circle: d.name,
      cycleId: d.cycle_id,
      number: d.number,
      amountMinor: d.owed_minor,
      dueOn: d.due_on,
      creditorName: d.creditor_name,
    }));
  }

  async home(userId: string): Promise<HomeDto> {
    const [debts, owed, year, next, received, circles, afterPot] = await Promise.all([
      this.debts(userId),
      this.owed(userId),
      this.repo.paidThisYear(this.db, userId, yearStart()),
      this.repo.nextPot(this.db, userId),
      this.repo.received(this.db, userId),
      this.circles.listForUser(this.db, userId),
      this.repo.afterPot(this.db, userId),
    ]);
    return {
      owed,
      debts,
      savedThisYearMinor: year.total,
      savedCircles: year.circles,
      nextPot: next
        ? {
            circleId: next.circle_id,
            circle: next.name,
            amountMinor: Number(next.pot),
            date: next.due_on,
            moneyMode: next.money_mode,
          }
        : null,
      receivedMinor: received.total,
      receivedCount: received.n,
      afterPot: afterPot.map((x) => ({
        circleId: x.circle_id,
        circle: x.name,
        receivedMinor: Number(x.pot),
        left: x.left,
        amountMinor: Number(x.contribution_minor),
        nextDueOn: x.next_due ? String(x.next_due).slice(0, 10) : null,
      })),
      circles: circles.map((c) => toCircleSummary(c, userId)),
    };
  }

  async upcoming(userId: string): Promise<UpcomingRowDto[]> {
    const rows: UpcomingRowDto[] = [];
    for (const y of await this.repo.upcoming(this.db, userId)) {
      const base = { date: y.due_on, circleId: y.circle_id, circle: y.name, number: y.number };
      rows.push({
        ...base,
        amountMinor: y.contribution_minor,
        kind: y.paid ? "paid" : y.autopay ? "autopay" : "pay",
        recipientName: y.recipient_name,
      });
      if (y.recipient_id === userId) {
        rows.push({ ...base, amountMinor: y.contribution_minor * y.members, kind: "pot", recipientName: null });
      }
    }
    return rows;
  }

  async payments(userId: string): Promise<PaymentsDto> {
    const rows = await this.repo.payments(this.db, userId);
    const year = yearStart();
    const thisYear = (at: string) => new Date(at).toISOString().slice(0, 10) >= year;
    const paid = rows.filter((r) => r.kind === "paid");
    return {
      rows: rows.map((r) => ({
        at: new Date(r.at).toISOString(),
        kind: r.kind,
        circle: r.circle,
        circleId: r.circle_id,
        number: r.number,
        amountMinor: r.amount_minor,
        reference: r.reference,
        onTime: r.on_time,
      })),
      paidThisYearMinor: paid.filter((r) => thisYear(r.at)).reduce((a, r) => a + r.amount_minor, 0),
      receivedThisYearMinor: rows
        .filter((r) => r.kind === "received" && thisYear(r.at))
        .reduce((a, r) => a + r.amount_minor, 0),
      onTime: paid.filter((r) => r.on_time).length,
      total: paid.length,
    };
  }

  async activity(userId: string): Promise<ActivityDto> {
    const [needsYou, rows, seenAt] = await Promise.all([
      this.owed(userId),
      this.repo.activity(this.db, userId),
      this.repo.activitySeenAt(this.db, userId),
    ]);
    const title = (r: (typeof rows)[number]) => {
      if (r.kind === "paid") return `${r.who} paid ${naira(r.amount)} for cycle ${r.number}`;
      if (r.kind === "received") return `${naira(r.amount)} sent to ${r.who}`;
      if (r.kind === "left") return `${r.who} left`;
      if (r.kind === "wall") return `${r.who} wrote on the wall`;
      if (r.kind === "nudge") return `${r.who} reminded you to pay ${naira(r.amount)}`;
      if (r.kind === "again") return `${r.who} is running ${r.circle} again`;
      return `${r.who} joined`;
    };
    return {
      needsYou,
      rows: rows.map((r) => ({
        at: new Date(r.at).toISOString(),
        kind: r.kind,
        title: title(r),
        who: r.who,
        amountMinor: r.amount,
        number: r.number,
        circleId: r.circle_id,
        circle: r.circle,
      })),
      seenAt: seenAt ? new Date(seenAt).toISOString() : null,
    };
  }

  markActivitySeen(userId: string) {
    return this.users.markActivitySeen(this.db, userId);
  }
}
