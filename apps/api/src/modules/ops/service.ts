import type { StatusDto } from "@ajo/shared";
import type { Db } from "../../kernel/db.js";
import type { JobQueue } from "../../kernel/ports.js";
import type { LedgerRepository } from "../ledger/repository.js";
import type { OpsRepository } from "./repository.js";

/** The public status page, and the numbers an alert watches. Alert thresholds are in docs/runbook.md. */
export class OpsService {
  private readonly requests = new Map<string, number>();
  private latencyMs = 0;
  private latencyCount = 0;

  constructor(
    private readonly db: Db,
    private readonly repo: OpsRepository,
    private readonly ledger: LedgerRepository,
    private readonly queue: JobQueue,
  ) {}

  countRequest(status: number, ms: number) {
    const key = `${Math.floor(status / 100)}xx`;
    this.requests.set(key, (this.requests.get(key) ?? 0) + 1);
    this.latencyMs += ms;
    this.latencyCount += 1;
  }

  async status(): Promise<StatusDto> {
    const [pg, queue] = await Promise.allSettled([this.repo.ping(this.db), this.queue.ping()]);
    const database = pg.status === "fulfilled";
    const jobs = queue.status === "fulfilled";
    const run = database ? await this.ledger.lastRun(this.db) : null;
    return {
      status: database && jobs ? "ok" : "degraded",
      database,
      jobs,
      books: run ? { balanced: run.problems.length === 0, checkedAt: run.at } : null,
      at: new Date().toISOString(),
    };
  }

  /** In the plain text format Prometheus and Grafana read. */
  async metrics() {
    const gauges = await this.repo.gauges(this.db);
    const lines: string[] = [];
    for (const [name, value] of Object.entries(gauges)) lines.push(`ajo_${name} ${value}`);
    for (const [band, n] of this.requests) lines.push(`ajo_requests_total{status="${band}"} ${n}`);
    lines.push(`ajo_request_ms_sum ${Math.round(this.latencyMs)}`, `ajo_request_ms_count ${this.latencyCount}`);
    return `${lines.join("\n")}\n`;
  }
}
