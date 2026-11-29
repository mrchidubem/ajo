import type { WallPostDto } from "@ajo/shared";
import { type LiveRooms, makeLivePass } from "../../kernel/live.js";
import type { KeyValue } from "../../kernel/ports.js";
import type { Config } from "../../config.js";
import { audit } from "../../kernel/audit.js";
import { todayInLagos } from "../../kernel/dates.js";
import { type Db, tx } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import type { SessionUser } from "../../kernel/http.js";
import type { NotificationService } from "../notifications/service.js";
import { wants } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { GroupRepository } from "./repository.js";

/** How close to the due date a member may remind another. Sooner than this is just nagging. */
export const NUDGE_DAYS = 3;

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

export class GroupService {
  constructor(
    private readonly db: Db,
    private readonly repo: GroupRepository,
    private readonly notifications: NotificationService,
    private readonly cfg: Config,
    private readonly kv: KeyValue,
    private readonly live: LiveRooms,
  ) {}

  private async requireMember(circleId: string, userId: string) {
    const c = await this.repo.circleFor(this.db, circleId, userId);
    if (!c) throw new AppError("NOT_FOUND");
    return c;
  }

  async wall(circleId: string, userId: string): Promise<WallPostDto[]> {
    const c = await this.requireMember(circleId, userId);
    const canManage = c.owner_id === userId || c.role === "co_owner";
    return (await this.repo.wall(this.db, circleId)).map((p) => ({
      id: p.id,
      fromId: p.from_id,
      fromName: p.from_name,
      hasPhoto: p.has_photo,
      body: p.body,
      at: new Date(p.created_at).toISOString(),
      mine: p.from_id === userId,
      canRemove: p.from_id === userId || canManage,
    }));
  }

  /** Everyone sees it on the wall and in their bell. Phones are told; nobody gets an email per post. */
  async post(circleId: string, u: SessionUser, body: string) {
    await this.tellRoom(
      circleId,
      tx(this.db, async (q) => {
        const c = await this.repo.circleFor(q, circleId, u.id);
        if (!c || c.status === "cancelled") throw new AppError("NOT_FOUND");
        const id = await this.repo.post(q, circleId, u.id, body);
        await audit(q, "wall.posted", circleId, { id }, u.id);
        const others = await this.repo.othersIn(q, circleId, u.id);
        if (others.length) {
          await this.notifications.pushOnly(q, "wall", `wall:${id}`, others, {
            title: `${u.name} · ${c.name}`,
            body: body.slice(0, 160),
            url: `${this.cfg.APP_URL}/circles/${circleId}/messages`,
          });
        }
      }),
    );
  }

  /** After the write has committed: everyone in the room fetches the wall again. A room that's down changes nothing. */
  private async tellRoom(circleId: string, written: Promise<unknown>) {
    await written;
    await this.live.publish(circleId, { kind: "wall" }).catch(() => {});
  }

  /** A one-minute pass to open this circle's live room. Only members get one. */
  async livePass(circleId: string, userId: string) {
    await this.requireMember(circleId, userId);
    return { pass: await makeLivePass(this.kv, { circleId, userId }) };
  }

  /** Your own post, or any post if you run the circle. */
  async removePost(circleId: string, userId: string, postId: string) {
    await this.tellRoom(
      circleId,
      tx(this.db, async (q) => {
        const c = await this.repo.circleFor(q, circleId, userId);
        if (!c) throw new AppError("NOT_FOUND");
        const author = await this.repo.postAuthor(q, circleId, postId);
        if (!author) throw new AppError("NOT_FOUND");
        if (author !== userId && c.owner_id !== userId && c.role !== "co_owner") throw new AppError("NOT_OWNER");
        await this.repo.removePost(q, postId);
        await audit(q, "wall.removed", circleId, { postId, author }, userId);
      }),
    );
  }

  /**
   * One polite reminder, from one member to another, once per cycle, and only near the due date.
   * If somebody else has already reminded them today, it counts, but they don't get a second message.
   */
  async nudge(circleId: string, u: SessionUser, toId: string) {
    if (toId === u.id) throw new AppError("NOT_A_MEMBER");
    await tx(this.db, async (q) => {
      const c = await this.repo.circleFor(q, circleId, u.id);
      if (!c) throw new AppError("NOT_FOUND");
      if (c.status !== "running") throw new AppError("CYCLE_CLOSED");
      const them = await this.repo.currentFor(q, circleId, toId);
      if (!them) throw new AppError("NOT_A_MEMBER");
      if (them.status !== "open") throw new AppError("CYCLE_CLOSED");
      if (them.paid) throw new AppError("ALREADY_DONE");
      const due = String(them.due_on);
      if (daysBetween(todayInLagos(), due) > NUDGE_DAYS) throw new AppError("TOO_EARLY");
      if (!(await this.repo.nudge(q, them.id, u.id, toId))) throw new AppError("ALREADY_REMINDED");
      await audit(q, "nudge.sent", circleId, { cycle: them.number, to: toId }, u.id);
      if ((await this.repo.nudgedToday(q, them.id, toId, u.id)) || !wants(them.notify, "reminders")) return;
      await this.notifications.enqueue(
        q,
        "nudge",
        `nudge:${them.id}:${u.id}:${toId}`,
        them.email,
        mail.nudge({
          who: u.name,
          circle: c.name,
          amount: c.contribution_minor,
          due,
          url: `${this.cfg.APP_URL}/circles/${circleId}`,
        }),
      );
    });
  }
}
