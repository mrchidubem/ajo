import type { Q } from "../../kernel/db.js";

export class DisputeRepository {
  async payableCycle(q: Q, cycleId: string, userId: string) {
    const r = await q.query(
      `select y.id,y.circle_id,c.name from cycles y join circles c on c.id=y.circle_id
       join memberships m on m.circle_id=c.id and m.user_id=$2 where y.id=$1`,
      [cycleId, userId],
    );
    return r.rows[0] as { id: string; circle_id: string; name: string } | undefined;
  }
  async hasPaid(q: Q, cycleId: string, userId: string) {
    const r = await q.query("select 1 from contributions where cycle_id=$1 and user_id=$2 and status='paid'", [
      cycleId,
      userId,
    ]);
    return (r.rowCount ?? 0) > 0;
  }
  /** Null when this member already has one open for this cycle. */
  async insert(
    q: Q,
    d: {
      circleId: string;
      cycleId: string;
      userId: string;
      reference: string | null;
      message: string;
      proof: Buffer | null;
      proofType: string | null;
    },
  ) {
    const r = await q.query(
      `insert into disputes(circle_id,cycle_id,user_id,reference,message,proof,proof_type,answer_by)
       values ($1,$2,$3,$4,$5,$6,$7,now()+interval '48 hours') on conflict do nothing returning id`,
      [d.circleId, d.cycleId, d.userId, d.reference, d.message, d.proof, d.proofType],
    );
    return (r.rows[0]?.id as string | undefined) ?? null;
  }
  addEvent(q: Q, id: string, what: string) {
    return q.query("insert into dispute_events(dispute_id,what) values ($1,$2)", [id, what]);
  }
  async find(q: Q, id: string, lock = false) {
    const r = await q.query(
      `select id,circle_id,cycle_id,user_id,reference,status from disputes where id=$1 ${lock ? "for update" : ""}`,
      [id],
    );
    return r.rows[0] as
      | { id: string; circle_id: string; cycle_id: string; user_id: string; reference: string | null; status: string }
      | undefined;
  }
  close(q: Q, id: string, status: string, by: string | null) {
    return q.query("update disputes set status=$2,resolved_by=$3,resolved_at=now() where id=$1 and status='open'", [
      id,
      status,
      by,
    ]);
  }
  /** Everyone can see theirs. The owner sees that one exists, never the picture. */
  async forCircle(q: Q, circleId: string, viewerId: string) {
    const r = await q.query(
      `select d.id,d.cycle_id,y.number,d.user_id,u.name,d.reference,d.message,d.status,d.answer_by,d.created_at,d.proof is not null as has_proof,
              coalesce((select json_agg(json_build_object('what',e.what,'at',e.at) order by e.id) from dispute_events e where e.dispute_id=d.id),'[]') as events
       from disputes d join cycles y on y.id=d.cycle_id join users u on u.id=d.user_id join circles c on c.id=d.circle_id
       left join memberships m on m.circle_id=d.circle_id and m.user_id=$2
       where d.circle_id=$1 and (d.user_id=$2 or c.owner_id=$2 or m.role='co_owner') order by d.created_at desc limit 50`,
      [circleId, viewerId],
    );
    return r.rows;
  }
  async isMember(q: Q, circleId: string, userId: string) {
    const r = await q.query("select 1 from memberships where circle_id=$1 and user_id=$2", [circleId, userId]);
    return (r.rowCount ?? 0) > 0;
  }
  async openForAdmin(q: Q) {
    const r = await q.query(
      `select d.id,c.name as circle,y.number,u.name,d.reference,d.message,d.answer_by,d.created_at,d.proof is not null as has_proof
       from disputes d join cycles y on y.id=d.cycle_id join users u on u.id=d.user_id join circles c on c.id=d.circle_id
       where d.status='open' order by d.answer_by limit 100`,
    );
    return r.rows;
  }
  async proof(q: Q, id: string) {
    const r = await q.query("select proof,proof_type from disputes where id=$1", [id]);
    return r.rows[0] as { proof: Buffer | null; proof_type: string | null } | undefined;
  }
  async pastDeadline(q: Q) {
    const r = await q.query("select id from disputes where status='open' and answer_by<now() limit 200");
    return r.rows.map((x) => x.id as string);
  }
  async contact(q: Q, userId: string) {
    return (await q.query("select email,notify from users where id=$1", [userId])).rows[0] as {
      email: string;
      notify: Record<string, boolean>;
    };
  }
  async ownReference(q: Q, reference: string, cycleId: string, userId: string) {
    const r = await q.query("select 1 from contributions where reference=$1 and cycle_id=$2 and user_id=$3", [
      reference,
      cycleId,
      userId,
    ]);
    return (r.rowCount ?? 0) > 0;
  }
}
