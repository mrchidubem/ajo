import type { CircleSummaryDto } from "@ajo/shared";
import { Link } from "react-router-dom";
import { dayShort, daysUntil, naira } from "../lib/format";
import { useLang } from "../lib/lang";
import { Avatar, Badge } from "../ui";

export function circleState(c: CircleSummaryDto, t: ReturnType<typeof useLang>["t"]) {
  if (c.status === "forming") return { label: t("Filling up"), tone: "none" as const };
  if (c.status === "finished") return { label: t("Finished"), tone: "none" as const };
  if (c.iPaid) return { label: t("You paid"), tone: "good" as const };
  if (c.cycle && daysUntil(c.cycle.dueOn) < 0) return { label: t("Late"), tone: "danger" as const };
  return { label: t("You owe"), tone: "warn" as const };
}

export function circleMeter(c: CircleSummaryDto, t: ReturnType<typeof useLang>["t"]) {
  const total = c.status === "forming" ? c.maxMembers : c.members;
  const done = c.status === "forming" ? c.members : c.status === "finished" ? total : (c.cycle?.paidCount ?? 0);
  const hot = c.status === "running" && !c.iPaid ? done : undefined;
  const word =
    c.status === "forming"
      ? t("{a} of {b} joined", { a: done, b: total })
      : c.status === "finished"
        ? t("Finished")
        : t("{a} of {b} paid", { a: done, b: total });
  return { total, done, hot, word };
}

/** A circle's own mark: its initials on a deep colour that stays the same for that circle. */
export const MONOGRAM = ["#213f91", "#334155", "#4c1d95", "#831843", "#78350f", "#1e3a5f"];
export const monogram = (id: string, name: string) => {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const words = name.trim().split(/\s+/);
  const letters = `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? words[0]?.[1] ?? ""}`.toUpperCase();
  return { letters, colour: MONOGRAM[h % MONOGRAM.length]! };
};

/** One segment per member, filled as they pay or join. */
export function Segments({
  total,
  done,
  quiet = false,
  label,
  className = "",
}: { total: number; done: number; quiet?: boolean; label: string; className?: string }) {
  return (
    <div className={`flex gap-1 ${className}`} role="img" aria-label={label}>
      {Array.from({ length: Math.max(1, total) }, (_, i) => (
        <span
          key={i}
          className={`h-1.5 flex-1 rounded-full ${i < done ? (quiet ? "bg-ink-2/50" : "bg-hot") : "bg-sunk"}`}
        />
      ))}
    </div>
  );
}

export function CircleCard({ c }: { c: CircleSummaryDto }) {
  const { t } = useLang();
  const state = circleState(c, t);
  const meter = circleMeter(c, t);
  const mark = monogram(c.id, c.name);
  const seats = c.status === "forming" ? c.maxMembers : c.members;
  const pot = c.contributionMinor * seats;
  const per = c.frequency === "weekly" ? t("wk") : t("mo");
  const progress =
    c.status === "forming"
      ? `${meter.word} · ${t("Starts {date}", { date: dayShort(c.startsOn) })}`
      : c.status === "finished"
        ? t("Every member has received")
        : c.cycle
          ? `${meter.word} · ${t("Due {date}", { date: dayShort(c.cycle.dueOn) })}`
          : meter.word;
  const places = c.maxMembers - c.members;
  return (
    <Link to={`/circles/${c.id}`} className="paper group flex flex-col p-5">
      <div className="flex items-start gap-3.5">
        <span aria-hidden className="monogram" style={{ background: mark.colour }}>
          {mark.letters}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-[16px] tracking-[-0.015em] group-hover:text-hot">
            {c.name}
          </span>
          <span className="block truncate text-[13px] text-muted">
            {c.frequency === "weekly" ? t("Weekly") : t("Monthly")} · {t("{n} members", { n: seats })}
          </span>
        </span>
        <Badge tone={state.tone}>{state.label}</Badge>
      </div>

      <div className="mt-5 flex items-end justify-between gap-3">
        <span>
          <span className="block text-[12.5px] text-muted">{t("Each pot")}</span>
          <span className="amount mt-1.5 block text-[26px] text-ink">{naira(pot)}</span>
        </span>
        <span className="pb-0.5 text-right text-[13px] text-muted">
          <span className="num font-semibold text-[14px] text-ink">{naira(c.contributionMinor)}</span> / {per}
        </span>
      </div>

      <Segments
        className="mt-4"
        total={meter.total}
        done={meter.done}
        quiet={c.status === "finished"}
        label={meter.word}
      />
      <p className="mt-2 text-[13px] text-ink-2">{progress}</p>

      <div aria-hidden className="min-h-4 flex-1" />
      {(c.status !== "finished" || c.isOwner || c.autopay || c.moneyMode === "cash") && (
        <div className="flex items-center justify-between gap-3 border-line border-t pt-3.5">
          <span className="flex min-w-0 items-center gap-2 text-[13px] text-ink-2">
            {c.status === "running" && c.cycle ? (
              <>
                <Avatar name={c.cycle.recipientName} size={26} />
                <span className="truncate">
                  {c.cycle.recipientIsMe
                    ? t("You receive")
                    : t("{name} receives", { name: c.cycle.recipientName.split(/\s+/)[0] ?? c.cycle.recipientName })}
                </span>
              </>
            ) : c.status === "forming" ? (
              <span className="truncate">{places ? t("{n} places left", { n: places }) : t("The circle is full")}</span>
            ) : null}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {c.isOwner && <span className="circle-flag">{t("Owner")}</span>}
            {c.autopay && <span className="circle-flag">{t("Autopay")}</span>}
            {c.moneyMode === "cash" && <span className="circle-flag">{t("Cash")}</span>}
          </span>
        </div>
      )}
    </Link>
  );
}
