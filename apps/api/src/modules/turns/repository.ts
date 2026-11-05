import type { Q } from "../../kernel/db.js";

export type VoteRow = {
  id: string;
  circle_id: string;
  kind: "emergency_turn" | "replace_owner";
  subject_id: string;
  asked_by: string;
  reason: string;
  status: "open" | "passed" | "failed" | "expired";
  expires_at: string;
};

export class TurnRepository {
  async memberRow(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      `select m.role,m.share_record,c.owner_id,c.status,c.name from memberships m join circles c on c.id=m.circle_id
       where m.circle_id=$1 and m.user_id=$2`,
      [circleId, userId],
    );
    return r.rows[0] as
      | { role: "member" | "co_owner"; share_record: boolean; owner_id: string; status: string; name: string }
      | undefined;
  }
  async contacts(q: Q, circleId: string) {
    const r = await q.query(
      `select u.id,u.name,u.email,u.notify,m.role,m.share_record from memberships m join users u on u.id=m.user_id
       where m.circle_id=$1 order by m.payout_position`,
      [circleId],
    );
    return r.rows as {
      id: string;
      name: string;
      email: string;
      notify: Record<string, boolean>;
      role: string;
      share_record: boolean;
    }[];
  }
  lockCircle(q: Q, circleId: string) {
    return q.query("select id from circles where id=$1 for update", [circleId]);
  }
  /** The two turns a swap would exchange. Locked, so a payout can't claim one halfway through. */
  async lockTurn(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      "select id,number,status,payout_attempt from cycles where circle_id=$1 and recipient_id=$2 for update",
      [circleId, userId],
    );
    return r.rows[0] as { id: string; number: number; status: string; payout_attempt: number } | undefined;
  }
  setRecipient(q: Q, cycleId: string, userId: string, circleId: string, number: number) {
    return Promise.all([
      q.query("update cycles set recipient_id=$2 where id=$1", [cycleId, userId]),
      q.query("update memberships set payout_position=$3 where circle_id=$1 and user_id=$2", [
        circleId,
        userId,
        number,
      ]),
    ]);
  }
  async currentNumber(q: Q, circleId: string) {
    const r = await q.query("select min(number) as n from cycles where circle_id=$1 and status<>'paid_out'", [
      circleId,
    ]);
    return r.rows[0].n as number | null;
  }

  // ---- swaps ----
  async insertSwap(q: Q, s: { circleId: string; fromId: string; toId: string; reason: string | null }) {
    const r = await q.query(
      `insert into turn_swaps(circle_id,from_id,to_id,reason,expires_at) values ($1,$2,$3,$4,now()+interval '3 days')
       on conflict do nothing returning id`,
      [s.circleId, s.fromId, s.toId, s.reason],
    );
    return (r.rows[0]?.id as string | undefined) ?? null;
  }
  async swap(q: Q, id: string, lock = false) {
    const r = await q.query(`select * from turn_swaps where id=$1 ${lock ? "for update" : ""}`, [id]);
    return r.rows[0] as
      | {
          id: string;
          circle_id: string;
          from_id: string;
          to_id: string;
          status: string;
          expires_at: string;
        }
      | undefined;
  }
  decideSwap(q: Q, id: string, status: string) {
    return q.query("update turn_swaps set status=$2,decided_at=now() where id=$1", [id, status]);
  }
  async swaps(q: Q, circleId: string) {
    const r = await q.query(
      `select s.id,s.from_id,f.name as from_name,s.to_id,t.name as to_name,s.reason,s.status,s.created_at,s.expires_at
       from turn_swaps s join users f on f.id=s.from_id join users t on t.id=s.to_id
       where s.circle_id=$1 order by s.created_at desc limit 50`,
      [circleId],
    );
    return r.rows;
  }

  // ---- votes ----
  async insertVote(q: Q, v: { circleId: string; kind: string; subjectId: string; askedBy: string; reason: string }) {
    const r = await q.query(
      `insert into circle_votes(circle_id,kind,subject_id,asked_by,reason,expires_at)
       values ($1,$2,$3,$4,$5,now()+interval '3 days') on conflict do nothing returning id`,
      [v.circleId, v.kind, v.subjectId, v.askedBy, v.reason],
    );
    return (r.rows[0]?.id as string | undefined) ?? null;
  }
  async vote(q: Q, id: string, lock = false) {
    const r = await q.query(`select * from circle_votes where id=$1 ${lock ? "for update" : ""}`, [id]);
    return r.rows[0] as VoteRow | undefined;
  }
  /** False if this person has already voted: a ballot can't be changed. */
  async castBallot(q: Q, voteId: string, userId: string, yes: boolean) {
    const r = await q.query("insert into vote_ballots(vote_id,user_id,yes) values ($1,$2,$3) on conflict do nothing", [
      voteId,
      userId,
      yes,
    ]);
    return (r.rowCount ?? 0) > 0;
  }
  async tally(q: Q, voteId: string) {
    const r = await q.query(
      "select count(*) filter (where yes)::int as yes,count(*) filter (where not yes)::int as no from vote_ballots where vote_id=$1",
      [voteId],
    );
    return r.rows[0] as { yes: number; no: number };
  }
  closeVote(q: Q, id: string, status: string) {
    return q.query("update circle_votes set status=$2,decided_at=now() where id=$1 and status='open'", [id, status]);
  }
  async votes(q: Q, circleId: string) {
    const r = await q.query(
      `select v.*,s.name as subject_name,a.name as asked_by_name,
              (select count(*) from vote_ballots b where b.vote_id=v.id and b.yes)::int as yes,
              (select count(*) from vote_ballots b where b.vote_id=v.id and not b.yes)::int as no
       from circle_votes v join users s on s.id=v.subject_id join users a on a.id=v.asked_by
       where v.circle_id=$1 order by v.created_at desc limit 20`,
      [circleId],
    );
    return r.rows;
  }
  async myBallot(q: Q, voteId: string, userId: string) {
    const r = await q.query("select yes from vote_ballots where vote_id=$1 and user_id=$2", [voteId, userId]);
    return (r.rows[0]?.yes as boolean | undefined) ?? null;
  }
  async expiredVotes(q: Q) {
    return (await q.query("select id from circle_votes where status='open' and expires_at<now() limit 200")).rows.map(
      (x) => x.id as string,
    );
  }
  expireSwaps(q: Q) {
    return q.query("update turn_swaps set status='expired',decided_at=now() where status='asked' and expires_at<now()");
  }

  // ---- who runs the circle ----
  setRole(q: Q, circleId: string, userId: string, role: string) {
    return q.query("update memberships set role=$3 where circle_id=$1 and user_id=$2", [circleId, userId, role]);
  }
  setOwner(q: Q, circleId: string, userId: string) {
    return Promise.all([
      q.query("update circles set owner_id=$2 where id=$1", [circleId, userId]),
      q.query("update memberships set role='member' where circle_id=$1 and user_id=$2", [circleId, userId]),
    ]);
  }
  async offerHandover(q: Q, circleId: string, toId: string) {
    const r = await q.query(
      "insert into owner_handovers(circle_id,to_id) values ($1,$2) on conflict do nothing returning id",
      [circleId, toId],
    );
    return (r.rowCount ?? 0) > 0;
  }
  async openHandover(q: Q, circleId: string, lock = false) {
    const r = await q.query(
      `select h.id,h.to_id,u.name as to_name from owner_handovers h join users u on u.id=h.to_id
       where h.circle_id=$1 and h.status='offered' ${lock ? "for update of h" : ""}`,
      [circleId],
    );
    return r.rows[0] as { id: string; to_id: string; to_name: string } | undefined;
  }
  closeHandover(q: Q, id: string, status: string) {
    return q.query("update owner_handovers set status=$2,decided_at=now() where id=$1", [id, status]);
  }
  setShareRecord(q: Q, circleId: string, userId: string, on: boolean) {
    return q.query("update memberships set share_record=$3 where circle_id=$1 and user_id=$2", [circleId, userId, on]);
  }
}
