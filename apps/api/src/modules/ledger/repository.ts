import type { BooksDto, StatementLineDto } from "@ajo/shared";
import type { Q } from "../../kernel/db.js";

export type Leg = {
  kind: "provider_clearing" | "payout_clearing" | "circle_pool" | "provider_fees";
  circleId?: string;
  amountMinor: number;
};
export type Problem = { problem: string; target: string };

export class LedgerRepository {
  private async accountId(q: Q, kind: string, circleId: string | null) {
    await q.query(
      "insert into ledger_accounts(kind,circle_id) values ($1,$2) on conflict (kind,circle_id) do nothing",
      [kind, circleId],
    );
    const r = await q.query("select id from ledger_accounts where kind=$1 and circle_id is not distinct from $2", [
      kind,
      circleId,
    ]);
    return r.rows[0].id as string;
  }

  /** Posts every leg together, under a unique reference. Posting twice returns false and changes nothing. */
  async post(q: Q, t: { kind: string; reference: string; memo: string; legs: Leg[] }) {
    const r = await q.query(
      "insert into ledger_transactions(kind,reference,memo) values ($1,$2,$3) on conflict (reference) do nothing returning id",
      [t.kind, t.reference, t.memo],
    );
    if (!r.rowCount) return false;
    for (const leg of t.legs.filter((l) => l.amountMinor !== 0)) {
      await q.query("insert into ledger_entries(transaction_id,account_id,amount_minor) values ($1,$2,$3)", [
        r.rows[0].id,
        await this.accountId(q, leg.kind, leg.circleId ?? null),
        leg.amountMinor,
      ]);
    }
    return true;
  }

  async hasTransaction(q: Q, reference: string) {
    return ((await q.query("select 1 from ledger_transactions where reference=$1", [reference])).rowCount ?? 0) > 0;
  }

  /** Never stored: always computed from the entries. Money in is a credit (negative), so the sign flips for people. */
  async poolBalance(q: Q, circleId: string) {
    const r = await q.query(
      `select coalesce(-sum(e.amount_minor),0)::bigint as b from ledger_entries e join ledger_accounts a on a.id=e.account_id
       where a.kind='circle_pool' and a.circle_id=$1`,
      [circleId],
    );
    return r.rows[0].b as number;
  }

  async statementLines(q: Q, circleId: string): Promise<StatementLineDto[]> {
    const r = await q.query(
      `select t.created_at,t.kind,t.memo,t.reference,-e.amount_minor as amount_minor,
              sum(-e.amount_minor) over (order by t.created_at,e.id)::bigint as balance_minor
       from ledger_entries e join ledger_transactions t on t.id=e.transaction_id join ledger_accounts a on a.id=e.account_id
       where a.kind='circle_pool' and a.circle_id=$1 order by t.created_at,e.id`,
      [circleId],
    );
    return r.rows.map((l) => ({
      at: new Date(l.created_at).toISOString(),
      kind: l.kind,
      memo: l.memo,
      reference: l.reference,
      amountMinor: l.amount_minor,
      balanceMinor: l.balance_minor,
    }));
  }

  /** Every row is a problem. Empty means the books are sound. */
  async localProblems(q: Q): Promise<Problem[]> {
    const r = await q.query(`
      select 'unbalanced_transaction' as problem,t.reference as target from ledger_transactions t
        join ledger_entries e on e.transaction_id=t.id group by t.reference having sum(e.amount_minor)<>0
      union all
      select 'paid_without_ledger',c.reference from contributions c
        left join ledger_transactions t on t.reference='contribution:'||c.id
        where c.status='paid' and t.id is null
      union all
      select 'ledger_without_paid',t.reference from ledger_transactions t
        left join contributions c on 'contribution:'||c.id=t.reference and c.status='paid'
        where t.kind='contribution' and c.id is null
      union all
      select 'negative_pool',a.circle_id::text from ledger_accounts a join ledger_entries e on e.account_id=a.id
        where a.kind='circle_pool' group by a.circle_id having sum(e.amount_minor)>0`);
    return r.rows;
  }

  async paidReferencesBetween(q: Q, fromIso: string, toIso: string) {
    const r = await q.query("select reference from contributions where status='paid' and paid_at>=$1 and paid_at<$2", [
      fromIso,
      toIso,
    ]);
    return r.rows.map((x) => x.reference as string);
  }
  async isPaidReference(q: Q, reference: string) {
    return (
      ((await q.query("select 1 from contributions where reference=$1 and status='paid'", [reference])).rowCount ?? 0) >
      0
    );
  }

  saveRun(q: Q, problems: Problem[]) {
    return q.query("insert into reconcile_runs(problems) values ($1)", [JSON.stringify(problems)]);
  }
  async lastRun(q: Q) {
    const r = await q.query("select at,problems from reconcile_runs order by id desc limit 1");
    const run = r.rows[0];
    return run ? { at: new Date(run.at).toISOString(), problems: run.problems as Problem[] } : null;
  }
  async feesMinor(q: Q) {
    const r = await q.query(
      `select coalesce(sum(e.amount_minor),0)::bigint as f from ledger_entries e join ledger_accounts a on a.id=e.account_id where a.kind='provider_fees'`,
    );
    return r.rows[0].f as number;
  }
}

export type { BooksDto };
