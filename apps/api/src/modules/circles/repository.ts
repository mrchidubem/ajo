import type { Q } from "../../kernel/db.js";

/** A paid contribution counts as on time if it landed on or before the due date, on a Lagos calendar. */
const ON_TIME = "(p.paid_at at time zone 'Africa/Lagos')::date <= y.due_on";

export type CircleRow = {
  id: string;
  owner_id: string;
  name: string;
  contribution_minor: number;
  frequency: "weekly" | "monthly";
  max_members: number;
  starts_on: string;
  status: "forming" | "running" | "finished" | "cancelled";
  created_at: string;
  grace_days: number;
  holdback_pct: number;
  money_mode: "online" | "cash";
  turn_mode: "owner" | "choose";
  again_of: string | null;
  early_turn_check: boolean;
  cancelled_at: string | null;
  cancel_reason: "owner" | "expired" | null;
};

export class CircleRepository {
  async insert(
    q: Q,
    c: {
      ownerId: string;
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
      againOf?: string;
    },
  ) {
    const r = await q.query(
      `insert into circles(owner_id,name,contribution_minor,frequency,max_members,starts_on,grace_days,holdback_pct,money_mode,turn_mode,again_of,early_turn_check)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
      [
        c.ownerId,
        c.name,
        c.contributionMinor,
        c.frequency,
        c.maxMembers,
        c.startsOn,
        c.graceDays,
        c.moneyMode === "cash" ? 0 : c.holdbackPct,
        c.moneyMode,
        c.turnMode ?? "owner",
        c.againOf ?? null,
        c.earlyTurnCheck ?? false,
      ],
    );
    return r.rows[0].id as string;
  }
  addMember(q: Q, circleId: string, userId: string, position: number) {
    return q.query("insert into memberships(circle_id,user_id,payout_position) values ($1,$2,$3)", [
      circleId,
      userId,
      position,
    ]);
  }

  /** The current cycle is the earliest one not yet paid out. */
  async listForUser(q: Q, userId: string) {
    const r = await q.query(
      `select c.id,c.name,c.contribution_minor,c.frequency,c.max_members,c.status,c.starts_on,c.owner_id,c.money_mode,m.autopay,
              (select count(*) from memberships x where x.circle_id=c.id)::int as members,
              y.id as cycle_id,y.number,y.due_on,y.status as cycle_status,y.recipient_id,u.name as recipient_name,
              (select count(*) from contributions p where p.cycle_id=y.id and p.status='paid')::int as paid_count,
              coalesce((select true from contributions p where p.cycle_id=y.id and p.user_id=$1 and p.status='paid'),false) as i_paid
       from circles c join memberships m on m.circle_id=c.id and m.user_id=$1
       left join lateral (select * from cycles z where z.circle_id=c.id and z.status<>'paid_out' order by z.number limit 1) y on true
       left join users u on u.id=y.recipient_id
       where c.status<>'cancelled'
       order by c.created_at desc`,
      [userId],
    );
    return r.rows;
  }

  /** Membership is inside the query: no row means 404, and never confirms the circle exists. */
  async findForMember(q: Q, circleId: string, userId: string, lock = false) {
    const r = await q.query(
      `select c.*,m.autopay,m.role,o.name as owner_name from circles c
       join memberships m on m.circle_id=c.id and m.user_id=$2 join users o on o.id=c.owner_id
       where c.id=$1 ${lock ? "for update of c" : ""}`,
      [circleId, userId],
    );
    return r.rows[0] as (CircleRow & { autopay: boolean; role: "member" | "co_owner"; owner_name: string }) | undefined;
  }
  async lockById(q: Q, circleId: string) {
    const r = await q.query("select * from circles where id=$1 for update", [circleId]);
    return r.rows[0] as CircleRow | undefined;
  }
  async inviteView(q: Q, circleId: string) {
    const r = await q.query(
      `select c.*,o.name as owner_name,(select count(*) from memberships x where x.circle_id=c.id)::int as members
       from circles c join users o on o.id=c.owner_id where c.id=$1`,
      [circleId],
    );
    return r.rows[0] as (CircleRow & { owner_name: string; members: number }) | undefined;
  }
  async isMember(q: Q, circleId: string, userId: string) {
    return (
      ((await q.query("select 1 from memberships where circle_id=$1 and user_id=$2", [circleId, userId])).rowCount ??
        0) > 0
    );
  }
  /** The highest turn nobody holds: someone new starts at the back, and the owner can move them forward. */
  async lastFreeTurn(q: Q, circleId: string) {
    const r = await q.query(
      `select coalesce(max(n),1)::int as turn from generate_series(1,(select max_members from circles where id=$1)) n
       where n not in (select payout_position from memberships where circle_id=$1)`,
      [circleId],
    );
    return r.rows[0].turn as number;
  }
  /** Who is ready for an early turn: identity checked, and paying by autopay from a saved card or a mandate. */
  async readiness(q: Q, circleId: string) {
    const r = await q.query(
      `select u.id,u.name,u.identity_status='verified' as verified,(m.autopay and u.card_auth_enc is not null) as autopay
       from memberships m join users u on u.id=m.user_id where m.circle_id=$1 order by m.payout_position`,
      [circleId],
    );
    return r.rows as { id: string; name: string; verified: boolean; autopay: boolean }[];
  }
  /** The circle's early-turn rule, and how many turns it has once started. */
  async earlyRule(q: Q, circleId: string) {
    const r = await q.query(
      "select c.early_turn_check as on,(select count(*) from cycles y where y.circle_id=c.id)::int as n from circles c where c.id=$1",
      [circleId],
    );
    return r.rows[0] as { on: boolean; n: number };
  }
  rename(q: Q, circleId: string, name: string) {
    return q.query("update circles set name=$2 where id=$1", [circleId, name]);
  }
  setShowRecord(q: Q, circleId: string, userId: string, on: boolean) {
    return q.query("update memberships set show_record=$3 where circle_id=$1 and user_id=$2", [circleId, userId, on]);
  }
  setEarlyTurnCheck(q: Q, circleId: string, on: boolean) {
    return q.query("update circles set early_turn_check=$2 where id=$1", [circleId, on]);
  }
  /** The lowest turn nobody holds. Where members choose, the turns can have gaps. */
  async firstFreeTurn(q: Q, circleId: string) {
    const r = await q.query(
      `select coalesce(min(n),1)::int as turn from generate_series(1,(select max_members from circles where id=$1)) n
       where n not in (select payout_position from memberships where circle_id=$1)`,
      [circleId],
    );
    return r.rows[0].turn as number;
  }
  async turnHolder(q: Q, circleId: string, position: number) {
    const r = await q.query("select user_id from memberships where circle_id=$1 and payout_position=$2", [
      circleId,
      position,
    ]);
    return r.rows[0]?.user_id as string | undefined;
  }
  setTurnMode(q: Q, circleId: string, mode: string) {
    return q.query("update circles set turn_mode=$2 where id=$1", [circleId, mode]);
  }
  /** The round that came after this one, if someone has started it. */
  async nextRound(q: Q, circleId: string) {
    const r = await q.query(
      `select n.id,n.status,o.name as owner_name from circles n join users o on o.id=n.owner_id
       where n.again_of=$1 order by n.created_at desc limit 1`,
      [circleId],
    );
    return r.rows[0] as
      | { id: string; status: "forming" | "running" | "finished" | "cancelled"; owner_name: string }
      | undefined;
  }
  async remindedBy(q: Q, cycleId: string, userId: string) {
    const r = await q.query("select to_id from nudges where cycle_id=$1 and from_id=$2", [cycleId, userId]);
    return new Set(r.rows.map((x) => x.to_id as string));
  }
  async memberIds(q: Q, circleId: string) {
    const r = await q.query("select user_id from memberships where circle_id=$1 order by payout_position", [circleId]);
    return r.rows.map((x) => x.user_id as string);
  }
  /** Unstarted circles this person owns. */
  async unstartedOwned(q: Q, userId: string) {
    const r = await q.query("select count(*)::int as n from circles where owner_id=$1 and status='forming'", [userId]);
    return r.rows[0].n as number;
  }
  /** Only an unstarted circle can be cancelled; false when it had started (or was already cancelled). */
  async cancel(q: Q, circleId: string, reason: "owner" | "expired") {
    const r = await q.query(
      "update circles set status='cancelled',cancelled_at=now(),cancel_reason=$2 where id=$1 and status='forming'",
      [circleId, reason],
    );
    return (r.rowCount ?? 0) > 0;
  }
  /** Unstarted circles whose start date passed at least `days` ago. */
  async pastStart(q: Q, today: string, days: number) {
    const r = await q.query(
      `select id,name,owner_id,starts_on,($1::date-starts_on)::int as days_past from circles
       where status='forming' and starts_on<=$1::date-$2::int order by starts_on limit 500`,
      [today, days],
    );
    return r.rows as { id: string; name: string; owner_id: string; starts_on: string; days_past: number }[];
  }
  /** Who to tell, in payout order. */
  async memberContacts(q: Q, circleId: string) {
    const r = await q.query(
      "select u.id,u.email from memberships m join users u on u.id=m.user_id where m.circle_id=$1 order by m.payout_position",
      [circleId],
    );
    return r.rows as { id: string; email: string }[];
  }
  async ownerContact(q: Q, circleId: string) {
    const r = await q.query("select u.email,u.notify from circles c join users u on u.id=c.owner_id where c.id=$1", [
      circleId,
    ]);
    return r.rows[0] as { email: string; notify: Record<string, boolean> };
  }

  async members(q: Q, circleId: string, cycleId: string | null, today: string) {
    const r = await q.query(
      `select u.id,u.name,m.payout_position,m.role,u.photo is not null as has_photo,s.status,s.paid_at,
              u.identity_status='verified' as verified,(m.autopay and u.card_auth_enc is not null) as autopay,m.show_record,
              case when m.show_record then (select count(*) from contributions p join cycles y on y.id=p.cycle_id
                where p.user_id=u.id and p.status='paid' and (p.paid_at at time zone 'Africa/Lagos')::date<=y.due_on)::int end as rec_on_time,
              case when m.show_record then (select count(*) from contributions p join cycles y on y.id=p.cycle_id
                where p.user_id=u.id and p.status='paid' and (p.paid_at at time zone 'Africa/Lagos')::date>y.due_on)::int end as rec_late,
              case when m.show_record then (select count(*) from missed_payments x
                where x.user_id=u.id and x.settled_how is distinct from 'paid_late')::int end as rec_missed,
              (select count(*) from contributions p join cycles y on y.id=p.cycle_id
                where y.circle_id=m.circle_id and p.user_id=u.id and p.status='paid' and ${ON_TIME})::int as on_time,
              (select count(*) from cycles y where y.circle_id=m.circle_id and (y.due_on<=$3::date or exists
                (select 1 from contributions p where p.cycle_id=y.id and p.user_id=u.id and p.status='paid')))::int as total,
              (select y.paid_out_at from cycles y where y.circle_id=m.circle_id and y.recipient_id=u.id and y.status='paid_out' limit 1) as received_at
       from memberships m join users u on u.id=m.user_id
       left join lateral (select p.status,p.paid_at from contributions p where p.cycle_id=$2::uuid and p.user_id=u.id
                          order by (p.status='paid') desc,p.created_at desc limit 1) s on true
       where m.circle_id=$1 order by m.payout_position`,
      [circleId, cycleId, today],
    );
    return r.rows;
  }
  async cycles(q: Q, circleId: string) {
    const r = await q.query(
      `select y.id,y.number,y.due_on,y.status,y.recipient_id,y.paid_out_at,y.net_minor,y.holdback_minor,y.deducted_minor,y.payout_attempt,u.name as recipient_name
       from cycles y join users u on u.id=y.recipient_id where y.circle_id=$1 order by y.number`,
      [circleId],
    );
    return r.rows;
  }
  setPosition(q: Q, circleId: string, userId: string, position: number) {
    return q.query("update memberships set payout_position=$3 where circle_id=$1 and user_id=$2", [
      circleId,
      userId,
      position,
    ]);
  }
  insertCycle(q: Q, c: { circleId: string; number: number; dueOn: string; recipientId: string }) {
    return q.query("insert into cycles(circle_id,number,due_on,recipient_id) values ($1,$2,$3,$4)", [
      c.circleId,
      c.number,
      c.dueOn,
      c.recipientId,
    ]);
  }
  markRunning(q: Q, circleId: string, startsOn: string) {
    return q.query("update circles set status='running',starts_on=$2 where id=$1 and status='forming'", [
      circleId,
      startsOn,
    ]);
  }
  /** Removes a member and closes the gap in the order, unless each member chose their own turn. */
  async removeMember(q: Q, circleId: string, userId: string, keepTurns = false) {
    const r = await q.query("delete from memberships where circle_id=$1 and user_id=$2 returning payout_position", [
      circleId,
      userId,
    ]);
    if (!r.rowCount || keepTurns) return;
    await q.query(
      "update memberships set payout_position=payout_position-1 where circle_id=$1 and payout_position>$2",
      [circleId, r.rows[0].payout_position],
    );
  }
  /** Turns after the current one, in order. */
  async futureTurns(q: Q, circleId: string, currentNumber: number) {
    const r = await q.query(
      "select id,number,recipient_id from cycles where circle_id=$1 and number>$2 order by number for update",
      [circleId, currentNumber],
    );
    return r.rows as { id: string; number: number; recipient_id: string }[];
  }
  /** Same dates, new people. The position rule is checked at commit, so a shuffle in between is fine. */
  async applyFutureOrder(q: Q, circleId: string, turns: { id: string; number: number }[], order: string[]) {
    for (const [i, turn] of turns.entries()) {
      await q.query("update cycles set recipient_id=$2 where id=$1", [turn.id, order[i]]);
      await q.query("update memberships set payout_position=$3 where circle_id=$1 and user_id=$2", [
        circleId,
        order[i],
        turn.number,
      ]);
    }
  }
  setAutopay(q: Q, circleId: string, userId: string, on: boolean) {
    return q.query("update memberships set autopay=$3 where circle_id=$1 and user_id=$2", [circleId, userId, on]);
  }
  async hasCard(q: Q, userId: string) {
    return !!(await q.query("select card_auth_enc from users where id=$1", [userId])).rows[0]?.card_auth_enc;
  }

  async memberRecord(q: Q, circleId: string, userId: string, today: string) {
    const person = await q.query(
      `select u.name,u.created_at,c.name as circle,
              (select count(*) from memberships x join circles z on z.id=x.circle_id where x.user_id=u.id and z.status='finished')::int as finished,
              (select count(*) from cycles y where y.recipient_id=u.id and y.status='paid_out')::int as pots
       from memberships m join users u on u.id=m.user_id join circles c on c.id=m.circle_id
       where m.circle_id=$1 and m.user_id=$2`,
      [circleId, userId],
    );
    if (!person.rowCount) return null;
    const rows = await q.query(
      `select coalesce(${ON_TIME},false) as on_time from cycles y
       left join contributions p on p.cycle_id=y.id and p.user_id=$2 and p.status='paid'
       where y.circle_id=$1 and (y.due_on<=$3::date or p.id is not null) order by y.number`,
      [circleId, userId, today],
    );
    return { ...person.rows[0], record: rows.rows.map((x) => x.on_time as boolean) };
  }
}
