import type { Q } from "../../kernel/db.js";

/** The life of a group: its wall, and the reminders its members send each other. */
export class GroupRepository {
  /** Being in the circle is inside the query: no row means 404, and never confirms the circle exists. */
  async circleFor(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      `select c.id,c.name,c.owner_id,c.status,c.contribution_minor,m.role from circles c
       join memberships m on m.circle_id=c.id and m.user_id=$2 where c.id=$1`,
      [circleId, userId],
    );
    return r.rows[0] as
      | {
          id: string;
          name: string;
          owner_id: string;
          status: string;
          contribution_minor: number;
          role: string;
        }
      | undefined;
  }

  async wall(q: Q, circleId: string) {
    const r = await q.query(
      `select m.id,m.from_id,u.name as from_name,u.photo is not null as has_photo,m.body,m.created_at
       from circle_messages m join users u on u.id=m.from_id
       where m.circle_id=$1 and m.to_id is null order by m.created_at desc limit 100`,
      [circleId],
    );
    return r.rows as {
      id: string;
      from_id: string;
      from_name: string;
      has_photo: boolean;
      body: string;
      created_at: string;
    }[];
  }
  async post(q: Q, circleId: string, fromId: string, body: string) {
    const r = await q.query("insert into circle_messages(circle_id,from_id,body) values ($1,$2,$3) returning id", [
      circleId,
      fromId,
      body,
    ]);
    return r.rows[0].id as string;
  }
  async postAuthor(q: Q, circleId: string, postId: string) {
    const r = await q.query("select from_id from circle_messages where id=$1 and circle_id=$2 and to_id is null", [
      postId,
      circleId,
    ]);
    return r.rows[0]?.from_id as string | undefined;
  }
  removePost(q: Q, postId: string) {
    return q.query("delete from circle_messages where id=$1 and to_id is null", [postId]);
  }
  /** Who to tell about a post: everyone else, unless they've turned messages off. */
  async othersIn(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      `select m.user_id from memberships m join users u on u.id=m.user_id
       where m.circle_id=$1 and m.user_id<>$2 and coalesce(u.notify->>'messages','true')<>'false'`,
      [circleId, userId],
    );
    return r.rows.map((x) => x.user_id as string);
  }

  /** The cycle being paid for now, and whether this person has paid it. */
  async currentFor(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      `select y.id,y.number,y.due_on,y.status,u.email,u.notify,u.name,
              exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=$2 and p.status='paid') as paid
       from cycles y join memberships m on m.circle_id=y.circle_id and m.user_id=$2 join users u on u.id=m.user_id
       where y.circle_id=$1 and y.status<>'paid_out' order by y.number limit 1`,
      [circleId, userId],
    );
    return r.rows[0] as
      | {
          id: string;
          number: number;
          due_on: string;
          status: string;
          email: string;
          notify: Record<string, boolean>;
          name: string;
          paid: boolean;
        }
      | undefined;
  }
  /** False when this person has already sent this one. */
  async nudge(q: Q, cycleId: string, fromId: string, toId: string) {
    const r = await q.query(
      "insert into nudges(cycle_id,from_id,to_id) values ($1,$2,$3) on conflict do nothing returning cycle_id",
      [cycleId, fromId, toId],
    );
    return (r.rowCount ?? 0) > 0;
  }
  /** Somebody already reminded them today, so a second email would be nagging. */
  async nudgedToday(q: Q, cycleId: string, toId: string, fromId: string) {
    const r = await q.query(
      `select 1 from nudges where cycle_id=$1 and to_id=$2 and from_id<>$3 and created_at>now()-interval '1 day' limit 1`,
      [cycleId, toId, fromId],
    );
    return (r.rowCount ?? 0) > 0;
  }
}
