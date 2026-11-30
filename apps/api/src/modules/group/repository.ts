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
      `select m.id,m.from_id,u.name as from_name,u.photo is not null as has_photo,m.body,m.created_at,
              f.id as file_id,f.name as file_name,f.type as file_type,f.size as file_size
       from circle_messages m join users u on u.id=m.from_id left join chat_files f on f.id=m.file_id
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
      file_id: string | null;
      file_name: string;
      file_type: string;
      file_size: number;
    }[];
  }
  async post(q: Q, circleId: string, fromId: string, body: string, fileId: string | null = null) {
    const r = await q.query(
      "insert into circle_messages(circle_id,from_id,body,file_id) values ($1,$2,$3,$4) returning id",
      [circleId, fromId, body, fileId],
    );
    return r.rows[0].id as string;
  }
  /** One post, as the wall shows it. */
  async postById(q: Q, circleId: string, id: string) {
    const r = await q.query(
      `select m.id,m.from_id,u.name as from_name,u.photo is not null as has_photo,m.body,m.created_at,
              f.id as file_id,f.name as file_name,f.type as file_type,f.size as file_size
       from circle_messages m join users u on u.id=m.from_id left join chat_files f on f.id=m.file_id
       where m.circle_id=$1 and m.id=$2`,
      [circleId, id],
    );
    return r.rows[0];
  }
  async saveFile(q: Q, f: { circleId: string; userId: string; name: string; type: string; bytes: Buffer }) {
    await q.query(
      `delete from chat_files x where x.created_at < now() - interval '1 hour'
         and not exists (select 1 from circle_messages m where m.file_id = x.id)`,
    );
    const r = await q.query(
      "insert into chat_files(circle_id,user_id,name,type,size,bytes) values ($1,$2,$3,$4,$5,$6) returning id",
      [f.circleId, f.userId, f.name, f.type, f.bytes.length, f.bytes],
    );
    return r.rows[0].id as string;
  }
  /** Your own upload in this circle, not yet sent with anything. */
  async freeFile(q: Q, circleId: string, userId: string, fileId: string) {
    const r = await q.query(
      `select f.id from chat_files f where f.id=$1 and f.circle_id=$2 and f.user_id=$3
         and not exists (select 1 from circle_messages m where m.file_id=f.id)`,
      [fileId, circleId, userId],
    );
    return (r.rowCount ?? 0) > 0;
  }
  /** A file, only for someone who can see the message it was sent with (or their own unsent upload). */
  async fileFor(q: Q, circleId: string, fileId: string, viewerId: string) {
    const r = await q.query(
      `select f.name,f.type,f.bytes from chat_files f
       join memberships v on v.circle_id=f.circle_id and v.user_id=$3
       left join circle_messages m on m.file_id=f.id
       where f.id=$1 and f.circle_id=$2
         and ((m.id is not null and (m.to_id is null or m.from_id=$3 or m.to_id=$3)) or (m.id is null and f.user_id=$3))`,
      [fileId, circleId, viewerId],
    );
    return r.rows[0] as { name: string; type: string; bytes: Buffer } | undefined;
  }
  async postAuthor(q: Q, circleId: string, postId: string) {
    const r = await q.query("select from_id from circle_messages where id=$1 and circle_id=$2 and to_id is null", [
      postId,
      circleId,
    ]);
    return r.rows[0]?.from_id as string | undefined;
  }
  async removePost(q: Q, postId: string) {
    const r = await q.query("delete from circle_messages where id=$1 and to_id is null returning file_id", [postId]);
    const fileId = r.rows[0]?.file_id as string | null | undefined;
    if (fileId) await q.query("delete from chat_files where id=$1", [fileId]);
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
