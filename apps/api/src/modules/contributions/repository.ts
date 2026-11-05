import type { Q } from "../../kernel/db.js";

export type ContributionRow = {
  id: string;
  cycle_id: string;
  user_id: string;
  amount_minor: number;
  fee_minor: number;
  status: "pending" | "paid" | "failed";
  reference: string;
  idempotency_key: string;
  authorization_url: string | null;
  save_card: boolean;
  paid_at: string | null;
  created_at: string;
};

export class ContributionRepository {
  async byKey(q: Q, userId: string, key: string) {
    const r = await q.query("select * from contributions where user_id=$1 and idempotency_key=$2", [userId, key]);
    return r.rows[0] as ContributionRow | undefined;
  }
  async byReference(q: Q, reference: string, lock = false) {
    const r = await q.query(`select * from contributions where reference=$1 ${lock ? "for update" : ""}`, [reference]);
    return r.rows[0] as ContributionRow | undefined;
  }

  /** The cycle with membership inside the query, and whether it is the circle's current one. */
  async payableCycle(q: Q, cycleId: string, userId: string) {
    const r = await q.query(
      `select y.id,y.number,y.status,y.circle_id,c.name,c.contribution_minor,c.money_mode,
              y.number=(select min(z.number) from cycles z where z.circle_id=y.circle_id and z.status<>'paid_out') as is_current
       from cycles y join circles c on c.id=y.circle_id join memberships m on m.circle_id=c.id and m.user_id=$2
       where y.id=$1`,
      [cycleId, userId],
    );
    return r.rows[0] as
      | {
          id: string;
          number: number;
          status: string;
          circle_id: string;
          name: string;
          contribution_minor: number;
          money_mode: "online" | "cash";
          is_current: boolean;
        }
      | undefined;
  }

  /** A row already paid, else one under way. */
  async activeFor(q: Q, cycleId: string, userId: string) {
    const r = await q.query(
      "select * from contributions where cycle_id=$1 and user_id=$2 and status in ('paid','pending') order by (status='paid') desc limit 1",
      [cycleId, userId],
    );
    return r.rows[0] as ContributionRow | undefined;
  }

  /** Null if a unique rule stopped it: the same key, or a payment already under way. */
  async insertPending(
    q: Q,
    c: {
      cycleId: string;
      userId: string;
      amountMinor: number;
      feeMinor: number;
      reference: string;
      key: string;
      saveCard: boolean;
    },
  ) {
    const r = await q.query(
      `insert into contributions(cycle_id,user_id,amount_minor,fee_minor,reference,idempotency_key,save_card)
       values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning *`,
      [c.cycleId, c.userId, c.amountMinor, c.feeMinor, c.reference, c.key, c.saveCard],
    );
    return r.rows[0] as ContributionRow | undefined;
  }
  /** A failed attempt tried again under its own key. Paystack sees a new reference. */
  async reopenFailed(q: Q, id: string, reference: string, saveCard: boolean, amountMinor: number, feeMinor: number) {
    const r = await q.query(
      "update contributions set status='pending',reference=$2,authorization_url=null,save_card=$3,amount_minor=$4,fee_minor=$5 where id=$1 and status='failed' returning *",
      [id, reference, saveCard, amountMinor, feeMinor],
    );
    return r.rows[0] as ContributionRow | undefined;
  }
  setAuthorizationUrl(q: Q, id: string, url: string) {
    return q.query("update contributions set authorization_url=$2 where id=$1", [id, url]);
  }
  /** A late failure can never undo a payment: this only moves a pending row. */
  async markFailed(q: Q, id: string) {
    return (
      ((await q.query("update contributions set status='failed' where id=$1 and status='pending'", [id])).rowCount ??
        0) > 0
    );
  }
  markPaid(q: Q, id: string) {
    return q.query(
      "update contributions set status='paid',paid_at=now() where id=$1 and status in ('pending','failed')",
      [id],
    );
  }
  async otherPaid(q: Q, cycleId: string, userId: string, id: string) {
    const r = await q.query(
      "select 1 from contributions where cycle_id=$1 and user_id=$2 and status='paid' and id<>$3",
      [cycleId, userId, id],
    );
    return (r.rowCount ?? 0) > 0;
  }
  async settleContext(q: Q, cycleId: string, userId: string) {
    const r = await q.query(
      `select y.number,y.net_minor,c.money_mode,c.id as circle_id,c.name,u.name as payer_name,u.email,u.notify
       from cycles y join circles c on c.id=y.circle_id join users u on u.id=$2 where y.id=$1`,
      [cycleId, userId],
    );
    return r.rows[0] as {
      number: number;
      net_minor: number | null;
      money_mode: "online" | "cash";
      circle_id: string;
      name: string;
      payer_name: string;
      email: string;
      notify: Record<string, boolean>;
    };
  }
  async everyonePaid(q: Q, cycleId: string) {
    const r = await q.query(
      `select not exists (select 1 from cycles y join memberships m on m.circle_id=y.circle_id where y.id=$1
         and not exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=m.user_id and p.status='paid')
         and not exists (select 1 from missed_payments x where x.cycle_id=y.id and x.user_id=m.user_id)) as done`,
      [cycleId],
    );
    return r.rows[0].done as boolean;
  }
  setCircleAutopay(q: Q, circleId: string, userId: string) {
    return q.query("update memberships set autopay=true where circle_id=$1 and user_id=$2", [circleId, userId]);
  }

  async statusView(q: Q, reference: string, userId: string) {
    const r = await q.query(
      `select p.reference,p.status,p.amount_minor,y.circle_id,y.number from contributions p join cycles y on y.id=p.cycle_id
       where p.reference=$1 and p.user_id=$2`,
      [reference, userId],
    );
    return r.rows[0] as
      | {
          reference: string;
          status: "pending" | "paid" | "failed";
          amount_minor: number;
          circle_id: string;
          number: number;
        }
      | undefined;
  }

  /** Under way for more than ten minutes: the webhook may never come, so we ask. */
  async stalePending(q: Q) {
    const r = await q.query(
      "select id,reference,idempotency_key,authorization_url,created_at<now()-interval '1 day' as old from contributions where status='pending' and created_at<now()-interval '10 minutes' order by created_at limit 200",
    );
    return r.rows as {
      id: string;
      reference: string;
      idempotency_key: string;
      authorization_url: string | null;
      old: boolean;
    }[];
  }

  /** Members on autopay for a current cycle due by tomorrow, with no paid or attempted autopay row yet. */
  async autopayDue(q: Q, today: string) {
    const r = await q.query(
      `select y.id as cycle_id,y.number,y.circle_id,c.name,c.contribution_minor,u.id as user_id,u.email,u.card_auth_enc,u.notify
       from cycles y join circles c on c.id=y.circle_id join memberships m on m.circle_id=c.id and m.autopay
       join users u on u.id=m.user_id and u.card_auth_enc is not null
       where y.status='open' and y.due_on<=$1::date+1 and c.money_mode='online'
         and not exists (select 1 from missed_payments x where x.cycle_id=y.id and x.user_id=u.id)
         and y.number=(select min(z.number) from cycles z where z.circle_id=y.circle_id and z.status<>'paid_out')
         and not exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=u.id and p.status in ('paid','pending'))
         and not exists (select 1 from contributions p where p.user_id=u.id and p.idempotency_key='autopay-'||y.id)`,
      [today],
    );
    return r.rows;
  }
}
