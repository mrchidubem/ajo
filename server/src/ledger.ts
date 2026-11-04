import type { Q } from "./db.js";

const accountId = async (c: Q, kind: string, circleId: string | null) => {
  await c.query("insert into ledger_accounts(kind, circle_id) values ($1,$2) on conflict (kind, circle_id) do nothing", [kind, circleId]);
  const r = await c.query("select id from ledger_accounts where kind=$1 and circle_id is not distinct from $2", [kind, circleId]);
  return r.rows[0].id as string;
};

export type Leg = { kind: "provider_clearing" | "payout_clearing" | "circle_pool"; circleId?: string; amountMinor: number };

/** Posts one balanced transaction. The reference is unique: posting twice returns false and changes nothing. */
export async function post(c: Q, t: { kind: string; reference: string; memo: string; legs: Leg[] }): Promise<boolean> {
  const r = await c.query(
    "insert into ledger_transactions(kind, reference, memo) values ($1,$2,$3) on conflict (reference) do nothing returning id",
    [t.kind, t.reference, t.memo],
  );
  if (!r.rowCount) return false;
  for (const l of t.legs) {
    await c.query("insert into ledger_entries(transaction_id, account_id, amount_minor) values ($1,$2,$3)", [
      r.rows[0].id,
      await accountId(c, l.kind, l.circleId ?? null),
      l.amountMinor,
    ]);
  }
  return true;
}

/** What the pool holds, in kobo. Money in is credited (negative), so the sign is flipped for people. */
export async function poolBalance(c: Q, circleId: string): Promise<number> {
  const r = await c.query(
    `select coalesce(-sum(e.amount_minor),0)::bigint as b from ledger_entries e join ledger_accounts a on a.id=e.account_id
     where a.kind='circle_pool' and a.circle_id=$1`,
    [circleId],
  );
  return r.rows[0].b as number;
}

/** Proof of the books: every row returned is a problem. Empty means the ledger is sound. */
export async function reconcile(c: Q) {
  const r = await c.query(`
    select 'unbalanced_transaction' as problem, t.reference as target from ledger_transactions t
      join ledger_entries e on e.transaction_id=t.id group by t.reference having sum(e.amount_minor)<>0
    union all
    select 'paid_without_ledger', c.reference from contributions c
      left join ledger_transactions t on t.reference='contribution:'||c.id
      where c.status='paid' and t.id is null
    union all
    select 'negative_pool', a.circle_id::text from ledger_accounts a join ledger_entries e on e.account_id=a.id
      where a.kind='circle_pool' group by a.circle_id having sum(e.amount_minor)>0`);
  return r.rows as { problem: string; target: string }[];
}
