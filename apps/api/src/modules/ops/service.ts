import type { StatusDto } from "@ajo/shared";
import type { Db } from "../../kernel/db.js";
import type { JobQueue, KeyValue } from "../../kernel/ports.js";
import type { LedgerRepository } from "../ledger/repository.js";
import type { NotificationService } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { OpsRepository } from "./repository.js";

/** The same thresholds as docs/runbook.md. Above any of them, a person should look. */
const ALERTS: { gauge: string; above: number; say: string }[] = [
  { gauge: "payouts_stuck", above: 0, say: "A pot has been stuck in paying for over 10 minutes" },
  { gauge: "outbox_oldest_seconds", above: 300, say: "Emails and texts have stopped leaving" },
  { gauge: "webhooks_waiting", above: 50, say: "Payments are not being confirmed" },
  { gauge: "books_checked_seconds_ago", above: 90_000, say: "The nightly check of the books did not run" },
  { gauge: "disputes_overdue", above: 0, say: "A member was promised an answer and has not had one" },
];
const ALERT_AGAIN_SECONDS = 3600;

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
    private readonly kv: KeyValue,
    private readonly notifications: NotificationService,
    private readonly admins: string[],
    private readonly report: (e: unknown) => void,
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

  /** Runs every 5 minutes. Tells the admins, and Sentry, once an hour for as long as something is wrong. */
  async checkAlerts() {
    const gauges = await this.repo.gauges(this.db);
    const fired: string[] = [];
    for (const a of ALERTS) {
      const value = gauges[a.gauge] ?? 0;
      if (value <= a.above) continue;
      const key = `alert:${a.gauge}`;
      if (await this.kv.get(key)) continue;
      await this.kv.set(key, "1", ALERT_AGAIN_SECONDS);
      fired.push(a.gauge);
      this.report(new Error(`Alert: ${a.say} (${a.gauge}=${value})`));
      for (const to of this.admins) {
        await this.notifications.sendNow(
          to,
          mail.alert({ say: a.say, gauge: a.gauge, value }),
          `alert-${a.gauge}-${Date.now()}`,
        );
      }
    }
    return fired;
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
