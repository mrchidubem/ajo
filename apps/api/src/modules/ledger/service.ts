import { createHash } from "node:crypto";
import { type BooksDto, type StatementDto, genesisHash, sealText } from "@ajo/shared";
import type { Db } from "../../kernel/db.js";
import type { Logger } from "../../kernel/logger.js";
import type { PaymentProvider } from "../../kernel/ports.js";
import type { LedgerRepository, Problem } from "./repository.js";

export class LedgerService {
  constructor(
    private readonly db: Db,
    private readonly repo: LedgerRepository,
    private readonly payments: PaymentProvider,
    private readonly log: Logger,
  ) {}

  /** The last proof of the books. Before the first nightly run, check them now rather than claim anything. */
  async books(): Promise<BooksDto> {
    const run = await this.repo.lastRun(this.db);
    if (run) return { balanced: run.problems.length === 0, checkedAt: run.at };
    return { balanced: (await this.repo.localProblems(this.db)).length === 0, checkedAt: new Date().toISOString() };
  }

  async statement(circleId: string): Promise<StatementDto> {
    const lines = await this.repo.statementLines(this.db, circleId);
    return {
      lines,
      balanceMinor: await this.repo.poolBalance(this.db, circleId),
      paidInMinor: lines.filter((l) => l.amountMinor > 0).reduce((a, l) => a + l.amountMinor, 0),
      paidOutMinor: lines.filter((l) => l.amountMinor < 0).reduce((a, l) => a - l.amountMinor, 0),
      books: await this.books(),
    };
  }

  statementCsv(statement: StatementDto) {
    // a cell starting with = + - @ would run as a spreadsheet formula
    const cell = (v: string) => `"${v.replaceAll('"', '""').replace(/^([=+\-@])/, "'$1")}"`;
    const rows = statement.lines.map((l) =>
      [l.at, cell(l.memo), cell(l.reference), (l.amountMinor / 100).toFixed(2), (l.balanceMinor / 100).toFixed(2)].join(
        ",",
      ),
    );
    return ["date,description,reference,amount_ngn,balance_ngn", ...rows].join("\r\n");
  }

  /** Walks every chain from its first line. A changed line, or a removed one, breaks it. */
  async brokenSeals(): Promise<Problem[]> {
    const problems: Problem[] = [];
    let circle = "";
    let prev = "";
    let expected = 0;
    for (const s of await this.repo.allSeals(this.db)) {
      if (s.circle_id !== circle) {
        circle = s.circle_id;
        prev = genesisHash(circle);
        expected = 1;
      }
      const hash = createHash("sha256").update(sealText(prev, s.canon)).digest("hex");
      if (s.seq !== expected || s.prev_hash !== prev || s.hash !== hash) {
        problems.push({ problem: "book_seal_broken", target: `${circle}#${s.seq}` });
      }
      prev = s.hash;
      expected = s.seq + 1;
    }
    return problems;
  }

  /** Nightly: our books against themselves, then our paid references against Paystack's for the last day. */
  async reconcile(now = new Date()) {
    const problems: Problem[] = [...(await this.repo.localProblems(this.db)), ...(await this.brokenSeals())];
    const to = now.toISOString();
    const from = new Date(now.getTime() - 86_400_000).toISOString();
    try {
      const theirs = await this.payments.listSuccessful(from, to);
      const ours = new Set(await this.repo.paidReferencesBetween(this.db, from, to));
      const theirSet = new Set(theirs);
      for (const reference of theirs) {
        if (!(await this.repo.isPaidReference(this.db, reference))) {
          problems.push({ problem: "provider_success_not_paid", target: reference });
        }
      }
      for (const reference of ours) {
        if (!theirSet.has(reference)) problems.push({ problem: "paid_not_at_provider", target: reference });
      }
    } catch (e) {
      problems.push({ problem: "provider_list_unavailable", target: (e as Error).message.slice(0, 120) });
    }
    await this.repo.saveRun(this.db, problems);
    if (problems.length) this.log.error({ problems }, "reconciliation found problems");
    return problems;
  }
}
