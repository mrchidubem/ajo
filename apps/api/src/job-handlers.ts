import type { Container } from "./container.js";
import type { QueueName } from "./kernel/ports.js";

/** What each queue's job does. jobs.ts runs these under BullMQ; the local demo and the tests call them directly. */
export function jobHandlers(k: Container): Record<QueueName, (id: string) => Promise<unknown>> {
  return {
    "paystack-events": (id) => k.webhooks.process(id),
    email: (id) => k.notifications.deliver(id),
    payouts: (id) => {
      if (id === "scan") return k.payouts.sweep();
      if (id === "autopay") return k.contributions.runAutopay();
      if (id.startsWith("send-")) return k.payouts.sweepOut();
      return k.payouts.payOut(id);
    },
    reminders: () => k.notifications.sendReminders(),
    maintenance: (id) => {
      if (id === "outbox") return k.notifications.publishOutbox();
      if (id === "sweep-pending") return k.contributions.sweepPending();
      if (id === "requeue-events") return k.webhooks.requeueUnprocessed();
      if (id === "reconcile") return k.ledger.reconcile();
      if (id === "close-overdue") return k.protection.closeOverdue();
      if (id === "turns-expire") return k.turns.expireOld();
      if (id === "tidy-unstarted") return k.circles.tidyUnstarted();
      if (id === "alerts") return k.ops.checkAlerts();
      if (id === "disputes-deadline") return k.disputes.closePastDeadline();
      throw new Error(`unknown maintenance job: ${id}`);
    },
  };
}

/** Every recurring job, in the members' own time zone. `every` is in milliseconds. */
export const SCHEDULES: { name: string; queue: QueueName; id: string; every?: number; pattern?: string }[] = [
  { name: "outbox-relay", queue: "maintenance", id: "outbox", every: 5_000 },
  { name: "sweep-pending", queue: "maintenance", id: "sweep-pending", every: 10 * 60_000 },
  { name: "requeue-events", queue: "maintenance", id: "requeue-events", every: 5 * 60_000 },
  { name: "payout-sweep", queue: "payouts", id: "scan", every: 5 * 60_000 },
  { name: "daily-autopay", queue: "payouts", id: "autopay", pattern: "0 7 * * *" },
  { name: "daily-close-overdue", queue: "maintenance", id: "close-overdue", pattern: "30 8 * * *" },
  { name: "check-alerts", queue: "maintenance", id: "alerts", every: 5 * 60_000 },
  { name: "hourly-turns-expire", queue: "maintenance", id: "turns-expire", pattern: "5 * * * *" },
  { name: "daily-tidy-unstarted", queue: "maintenance", id: "tidy-unstarted", pattern: "15 9 * * *" },
  { name: "hourly-disputes", queue: "maintenance", id: "disputes-deadline", pattern: "15 * * * *" },
  { name: "daily-reminders", queue: "reminders", id: "daily", pattern: "0 8 * * *" },
  { name: "daily-payouts", queue: "payouts", id: "scan", pattern: "0 9 * * *" },
  { name: "nightly-reconcile", queue: "maintenance", id: "reconcile", pattern: "0 2 * * *" },
];

/**
 * For the Workers door, which wakes once a minute: is this schedule due at this minute?
 * Lagos has no daylight saving, so it is always UTC+1.
 */
export function dueNow(s: (typeof SCHEDULES)[number], at: Date) {
  const minutes = Math.floor(at.getTime() / 60_000);
  if (s.every) return minutes % Math.max(1, Math.round(s.every / 60_000)) === 0;
  const [minute, hour] = (s.pattern ?? "").split(" ");
  const lagos = new Date(at.getTime() + 3_600_000);
  return (
    (minute === "*" || Number(minute) === lagos.getUTCMinutes()) &&
    (hour === "*" || Number(hour) === lagos.getUTCHours())
  );
}
