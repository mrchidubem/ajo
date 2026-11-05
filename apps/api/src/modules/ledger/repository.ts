import type { BooksDto, StatementLineDto } from "@ajo/shared";
import { createHash } from "node:crypto";
import { genesisHash, sealText } from "@ajo/shared";
import type { Q } from "../../kernel/db.js";

export type Leg = {
  kind:
    | "provider_clearing"
    | "payout_clearing"
    | "circle_pool"
    | "provider_fees"
    | "ajo_fees"
    | "circle_holdback"
    | "cash_in_hand";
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
    const circleId = t.legs.find((l) => l.circleId)?.circleId;
    if (circleId) await this.seal(q, circleId, r.rows[0].id, t);
    return true;
  }

  /**
   * Locks this line to the one before it. One writer per circle at a time, so the chain has no forks.
   * The amounts are what the circle's pool and held-back money each gained, in the sign people read.
   */
  private async seal(
    q: Q,
    circleId: string,
    transactionId: string,
    t: { kind: string; reference: string; memo: string; legs: Leg[] },
  ) {
    await q.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [circleId]);
    const last = await q.query("select seq,hash from book_seals where circle_id=$1 order by seq desc limit 1", [
      circleId,
    ]);
    const seq = ((last.rows[0]?.seq as number | undefined) ?? 0) + 1;
    const prev = (last.rows[0]?.hash as string | undefined) ?? genesisHash(circleId);
    const sum = (kind: Leg["kind"]) => -t.legs.filter((l) => l.kind === kind).reduce((a, l) => a + l.amountMinor, 0);
    const canon = JSON.stringify({
      seq,
      at: new Date().toISOString(),
      kind: t.kind,
      reference: t.reference,
      memo: t.memo,
      pool: sum("circle_pool"),
      held: sum("circle_holdback"),
    });
    const hash = createHash("sha256").update(sealText(prev, canon)).digest("hex");
    await q.query(
      "insert into book_seals(circle_id,seq,transaction_id,prev_hash,hash,canon) values ($1,$2,$3,$4,$5,$6)",
      [circleId, seq, transactionId, prev, hash, canon],
    );
  }

  async bookLines(q: Q, circleId: string) {
    const r = await q.query("select seq,prev_hash,hash,canon from book_seals where circle_id=$1 order by seq", [
      circleId,
    ]);
    return r.rows as { seq: number; prev_hash: string; hash: string; canon: string }[];
  }
  async latestSeal(q: Q, circleId: string) {
    const r = await q.query("select seq,hash from book_seals where circle_id=$1 order by seq desc limit 1", [circleId]);
    return r.rows[0] as { seq: number; hash: string } | undefined;
  }
  async allSeals(q: Q) {
    const r = await q.query("select circle_id,seq,prev_hash,hash,canon from book_seals order by circle_id,seq");
    return r.rows as { circle_id: string; seq: number; prev_hash: string; hash: string; canon: string }[];
  }
  async sealOfTransaction(q: Q, reference: string) {
    const r = await q.query(
      "select b.seq,b.hash from book_seals b join ledger_transactions t on t.id=b.transaction_id where t.reference=$1",
      [reference],
    );
    return r.rows[0] as { seq: number; hash: string } | undefined;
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
      select 'holdback_mismatch',a.circle_id::text from ledger_accounts a
        left join ledger_entries e on e.account_id=a.id
        where a.kind='circle_holdback' group by a.circle_id
        having coalesce(-sum(e.amount_minor),0)<>(select coalesce(sum(h.held_minor-h.covered_minor-h.released_minor),0)
          from holdbacks h where h.circle_id=a.circle_id)
      union all
      select 'negative_holdback',a.circle_id::text from ledger_accounts a join ledger_entries e on e.account_id=a.id
        where a.kind='circle_holdback' group by a.circle_id having sum(e.amount_minor)>0
      union all
      select 'ledger_line_not_sealed',t.reference from ledger_transactions t
        join ledger_entries e on e.transaction_id=t.id join ledger_accounts a on a.id=e.account_id and a.circle_id is not null
        left join book_seals b on b.transaction_id=t.id where b.transaction_id is null group by t.reference
      union all
      select 'negative_pool',a.circle_id::text from ledger_accounts a join ledger_entries e on e.account_id=a.id
        where a.kind='circle_pool' group by a.circle_id having sum(e.amount_minor)>0`);
    return r.rows;
  }

  async paidReferencesBetween(q: Q, fromIso: string, toIso: string) {
    const r = await q.query(
      "select reference from contributions where status='paid' and channel='provider' and paid_at>=$1 and paid_at<$2",
      [fromIso, toIso],
    );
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
  /** What members paid Ajo, less nothing: the fee line shown at payment. */
  async ajoFeesMinor(q: Q) {
    const r = await q.query(
      `select coalesce(-sum(e.amount_minor),0)::bigint as f from ledger_entries e join ledger_accounts a on a.id=e.account_id where a.kind='ajo_fees'`,
    );
    return r.rows[0].f as number;
  }
}

export type { BooksDto };
