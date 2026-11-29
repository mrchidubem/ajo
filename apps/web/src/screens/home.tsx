import type { ActivityDto, HomeDto, OwedDto, PaymentRowDto, PaymentsDto, UpcomingRowDto } from "@ajo/shared";
import { type FormEvent, lazy, Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { activityAction, activityBadge, activityLink, activityTitle } from "../lib/activity";
import { CircleCard, circleMeter, circleState, monogram, Segments } from "./circle-card";
import { api, csvCell, saveText } from "../lib/api";
import {
  dayFull,
  dayLong,
  dayOfMonth,
  clock,
  dayShort,
  daysUntil,
  firstName,
  lagosDay,
  moment,
  monthName,
  monthShort,
  naira,
  shortRef,
  todayInLagos,
  todayLong,
  weekdayLong,
  weekdayNarrow,
  weekdayShort,
} from "../lib/format";
import { useLang } from "../lib/lang";
import { useMe } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { Seal } from "../ui/seal";
import { Brand } from "../ui/brand";
import { InstallBand } from "../ui/phone";
import { DebtsBand, PotBand, ReadAloud } from "./bits";

const ReceiptProof = lazy(() => import("./tools").then((m) => ({ default: m.ReceiptProof })));
import {
  Avatar,
  Badge,
  Button,
  Card,
  Cover,
  Dialog,
  Empty,
  Field,
  Icon,
  LinkButton,
  Loaded,
  MaskToggle,
  Page,
  Paper,
  Scroll,
  Stamp,
  Stat,
  td,
  TextLink,
  th,
  useAmountsHidden,
} from "../ui";

/** Where you stand, as one quiet pill: all paid up, due on a day, or late. Due and late open the circle. */
function Standing({ owed }: { owed: OwedDto | undefined }) {
  const { t } = useLang();
  const masked = useAmountsHidden();
  const amount = (minor: number) => (masked ? "₦ ••••" : naira(minor));
  if (!owed)
    return (
      <span className="standing standing-good">
        <Icon name="check" size={16} />
        {t("You're all paid up")}
      </span>
    );
  const days = daysUntil(owed.dueOn);
  return (
    <Link to={`/circles/${owed.circleId}`} className={`standing ${days < 0 ? "standing-late" : "standing-due"}`}>
      <Icon name={days < 0 ? "alert" : "calendar"} size={16} />
      {days < 0
        ? t("{amount} is {n} days late", { amount: amount(owed.amountMinor), n: -days })
        : t("{amount} due {date}", { amount: amount(owed.amountMinor), date: dayLong(owed.dueOn) })}
      <Icon name="arrow" size={15} />
    </Link>
  );
}

function ownedSentence(o: OwedDto, t: ReturnType<typeof useLang>["t"]) {
  if (o.lastOne) {
    return o.recipientIsMe
      ? t("You're the last one. The {pot} pot comes to you the moment you pay.", { pot: naira(o.potMinor) })
      : t("You're the last one. {name} gets the {pot} pot the moment you pay.", {
          name: o.recipientName,
          pot: naira(o.potMinor),
        });
  }
  return o.recipientIsMe
    ? t("It's your turn. The {pot} pot comes to you when everyone has paid.", { pot: naira(o.potMinor) })
    : t("{name} gets the {pot} pot when everyone has paid.", { name: o.recipientName, pot: naira(o.potMinor) });
}

function OpenInvite() {
  const { t } = useLang();
  const nav = useNavigate();
  const [link, setLink] = useState("");
  const [wrong, setWrong] = useState(false);
  const open = (e: FormEvent) => {
    e.preventDefault();
    const token = /invites\/([^\s?#]+)/.exec(link)?.[1];
    if (token) nav(`/invites/${token}`);
    else setWrong(true);
  };
  return (
    <form className="paper grid gap-3 p-4 md:p-5" onSubmit={open} noValidate>
      <Field
        label={t("Got an invite link? Paste it here")}
        inputMode="url"
        value={link}
        onChange={(e) => {
          setLink(e.target.value);
          setWrong(false);
        }}
        error={wrong ? t("That doesn't look like an Ajo invite link.") : undefined}
      />
      <div>
        <Button kind="line" type="submit">
          {t("Open it")}
        </Button>
      </div>
    </form>
  );
}

/** Your next pot: the figure, its circle, when, and how far the circle has got; what you've received below. */
function NextPotCard({ h, className = "" }: { h: HomeDto; className?: string }) {
  const { t } = useLang();
  const masked = useAmountsHidden();
  const money = (m: number) => (masked ? "₦ ••••••" : naira(m));
  const next = h.nextPot;
  const c = next ? h.circles.find((x) => x.id === next.circleId) : undefined;
  const meter = c ? circleMeter(c, t) : null;
  const mark = c ? monogram(c.id, c.name) : null;
  return (
    <section className={`paper flex-col p-5 md:p-6 ${className}`}>
      <p className="font-medium text-[13px] text-muted">{t("Your next pot")}</p>
      {next ? (
        <>
          <p className="amount mt-2 text-[30px] text-ink">{money(next.amountMinor)}</p>
          <Link to={`/circles/${next.circleId}`} className="group mt-3.5 flex items-center gap-2.5">
            {mark && (
              <span aria-hidden className="monogram monogram-sm" style={{ background: mark.colour }}>
                {mark.letters}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate font-semibold text-[14px] group-hover:text-hot">{next.circle}</span>
              <span className="block text-[12.5px] text-muted">{dayLong(next.date)}</span>
            </span>
          </Link>
          {meter && (
            <>
              <Segments className="mt-4" total={meter.total} done={meter.done} label={meter.word} />
              <p className="mt-2 text-[12.5px] text-ink-2">{meter.word}</p>
            </>
          )}
        </>
      ) : (
        <p className="mt-2 text-[14px] text-ink-2">{t("None coming up")}</p>
      )}
      <div aria-hidden className="min-h-4 flex-1" />
      <div className="flex items-center justify-between gap-3 border-line border-t pt-3.5 text-[13px]">
        <span className="text-muted">{t("Received so far")}</span>
        <span>
          <span className="num font-semibold text-ink">{money(h.receivedMinor)}</span>{" "}
          <span className="text-muted">
            · {h.receivedCount === 1 ? t("1 pot") : t("{n} pots", { n: h.receivedCount })}
          </span>
        </span>
      </div>
    </section>
  );
}

/** The last six months, oldest first, on a Lagos calendar. */
const lastMonths = (n: number) => {
  const now = lagosDay(new Date().toISOString());
  let y = Number(now.slice(0, 4));
  let m = Number(now.slice(5, 7));
  const out: { key: string; short: string; long: string }[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(y, m - 1, 15));
    out.unshift({
      key: `${y}-${String(m).padStart(2, "0")}`,
      short: d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }),
      long: d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
    });
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
};

/** Paid in, month by month: one calm series, a tooltip on each month, the latest month labelled. */
function MoneyFlow() {
  const { t } = useLang();
  const masked = useAmountsHidden();
  const money = (m: number) => (masked ? "₦ ••••" : naira(m));
  const q = useQuery<PaymentsDto>("/me/payments");
  const [hover, setHover] = useState<number | null>(null);
  const months = lastMonths(6);
  const totals = months.map((mo) =>
    (q.data?.rows ?? [])
      .filter((r) => r.kind === "paid" && lagosDay(r.at).startsWith(mo.key))
      .reduce((sum, r) => sum + r.amountMinor, 0),
  );
  const max = Math.max(1, ...totals);
  const sum = totals.reduce((a, b) => a + b, 0);
  const last = totals.length - 1;
  const pct = (v: number) => (v ? Math.max(3, (v / max) * 100) : 0);
  return (
    <section aria-labelledby="home-flow">
      <div className="mb-2 flex items-center justify-between gap-3 px-1">
        <h2 id="home-flow" className="font-semibold text-[15px] text-ink md:text-[16px]">
          {t("Paid in, month by month")}
        </h2>
        <span className="text-[13px] text-muted">{t("Last 6 months")}</span>
      </div>
      <div className="paper p-5 md:p-6">
        <p className="text-[12.5px] text-muted">{t("Total")}</p>
        <p className="amount mt-1 text-[24px] text-ink">{money(sum)}</p>
        {!q.data ? (
          <div className="skel mt-5 h-[176px] rounded-[12px]" />
        ) : (
          <>
            <div className="flow-plot mt-5">
              {totals.map((v, i) => (
                <div
                  key={months[i]!.key}
                  className={`flow-col ${hover !== null && hover !== i ? "dim" : ""}`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: each month can be focused to read its tooltip
                  tabIndex={0}
                  aria-label={`${months[i]!.long}: ${money(v)}`}
                >
                  {i === last && v > 0 && hover === null && (
                    <span className="flow-label num" style={{ bottom: `calc(${pct(v)}% + 6px)` }}>
                      {money(v)}
                    </span>
                  )}
                  <span className="flow-bar" style={{ height: `${pct(v)}%` }} />
                  {hover === i && (
                    <span className="flow-tip" style={{ bottom: `calc(${pct(v)}% + 10px)` }}>
                      <span className="block text-[11.5px] opacity-75">{months[i]!.long}</span>
                      <span className="num block font-semibold text-[13.5px]">{money(v)}</span>
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div aria-hidden className="flow-axis">
              {months.map((mo) => (
                <span key={mo.key}>{mo.short}</span>
              ))}
            </div>
            <table className="sr-only">
              <caption>{t("Paid in, month by month")}</caption>
              <tbody>
                {months.map((mo, i) => (
                  <tr key={mo.key}>
                    <th scope="row">{mo.long}</th>
                    <td>{money(totals[i]!)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </section>
  );
}

/** On your own turn you both pay and receive on one day: one line says both, instead of "You owe. <your name>
 * receives." beside "Your turn". */
type MergedRow = UpcomingRowDto & { alsoPay?: number };
function ownTurnsMerged(rows: UpcomingRowDto[], myName: string): MergedRow[] {
  const pots = new Set(rows.filter((r) => r.kind === "pot").map((r) => `${r.circleId}|${r.date}`));
  const pay = new Map(
    rows
      .filter((r) => (r.kind === "pay" || r.kind === "autopay") && r.recipientName === myName)
      .map((r) => [`${r.circleId}|${r.date}`, r.amountMinor]),
  );
  return rows
    .filter(
      (r) =>
        !(
          (r.kind === "pay" || r.kind === "autopay") &&
          r.recipientName === myName &&
          pots.has(`${r.circleId}|${r.date}`)
        ),
    )
    .map((r) =>
      r.kind === "pot" && pay.has(`${r.circleId}|${r.date}`)
        ? { ...r, alsoPay: pay.get(`${r.circleId}|${r.date}`) }
        : r,
    );
}

/** Computers: the next few payments and pots, beside your circles. */
/** One day of the calendar as the plain "YYYY-MM-DD" the dates use, so days compare as text. */
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Monday of the week the day falls in. */
const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));

/**
 * Coming up, on Home: the month at a glance with every date you pay or receive marked, and only the next two in full.
 * When a date passes, the next one moves up by itself; everything else is one tap away.
 * A phone shows this week and next; a wide screen the whole month.
 */
function ComingUpPanel() {
  const { t } = useLang();
  const q = useQuery<{ rows: UpcomingRowDto[] }>("/me/upcoming");
  const me = useMe();
  const all = ownTurnsMerged(q.data?.rows ?? [], me.name).filter((r) => r.kind !== "paid");
  const next = all.slice(0, 2);
  const today = todayInLagos();
  const byDay = new Map<string, MergedRow[]>();
  for (const r of all) byDay.set(r.date, [...(byDay.get(r.date) ?? []), r]);

  // the whole month, Monday first, for a wide screen; this week and next for a phone
  const first = `${today.slice(0, 7)}-01`;
  const monthEnd = addDays(`${addDays(first, 32).slice(0, 7)}-01`, -1);
  const monthWeeks: string[][] = [];
  for (let d = mondayOf(first); d <= monthEnd; d = addDays(d, 7))
    monthWeeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
  const twoWeeks = [0, 7].map((w) => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(today), w + i)));
  const heads = (monthWeeks[0] ?? []).map((d) => weekdayNarrow(d));

  const when = (date: string) => {
    const n = daysUntil(date);
    return n < 0
      ? t("{n} days late", { n: -n })
      : n === 0
        ? t("Due today")
        : n === 1
          ? t("Tomorrow")
          : t("In {n} days", { n });
  };
  const line = (r: MergedRow) =>
    r.kind === "pot" && r.alsoPay
      ? t("Your turn: you pay {amount} and receive {pot}.", { amount: naira(r.alsoPay), pot: naira(r.amountMinor) })
      : r.kind === "pot"
        ? t("Your turn. The pot comes to you.")
        : r.kind === "autopay"
          ? t("Autopay will pay")
          : r.recipientName
            ? t("You owe. {name} receives.", { name: r.recipientName })
            : t("You owe");

  const grid = (weeks: string[][], className: string, inMonth: (d: string) => boolean) => (
    <div className={`cal ${className}`}>
      <div className="cal-row cal-heads" aria-hidden>
        {heads.map((h, i) => (
          <span key={i}>{h}</span>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0]} className="cal-row">
          {week.map((d) => {
            const items = byDay.get(d) ?? [];
            const pot = items.some((r) => r.kind === "pot");
            const pay = items.some((r) => r.kind !== "pot");
            const late = pay && d < today;
            const cls = `cal-day ${inMonth(d) ? "" : "out"} ${d === today ? "today" : ""} ${pot ? "pot" : ""} ${pay ? "pay" : ""} ${late ? "late" : ""} ${d < today ? "past" : ""}`;
            const label = `${dayLong(d)}${items.map((r) => `. ${r.circle}: ${r.kind === "pot" ? t("You receive") : t("You pay")} ${naira(r.amountMinor)}`).join("")}`;
            return items.length ? (
              <Link key={d} to={`/circles/${items[0]?.circleId}`} className={cls} aria-label={label}>
                <span>{dayOfMonth(d)}</span>
              </Link>
            ) : (
              <span key={d} className={cls} aria-hidden>
                <span>{dayOfMonth(d)}</span>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <section aria-labelledby="home-coming">
      <div className="mb-2 flex items-center justify-between gap-3 px-1">
        <h2 id="home-coming" className="font-semibold text-[15px] text-ink md:text-[16px]">
          {t("Coming up")}
        </h2>
        <TextLink to="/calendar">{t("Everything")}</TextLink>
      </div>
      <div className="paper cal-card overflow-hidden">
        {!q.data ? (
          <div className="grid gap-3 p-5">
            <span className="skel h-4 w-1/3" />
            <span className="skel h-24 w-full" />
            <span className="skel h-14 w-full" />
          </div>
        ) : (
          <>
            <div className="cal-top">
              <p className="cal-month">{monthName(today)}</p>
              <p className="cal-key">
                <span className="cal-key-pay">{t("You pay")}</span>
                <span className="cal-key-pot">{t("You receive")}</span>
              </p>
            </div>
            {grid(monthWeeks, "cal-wide", (d) => d.slice(0, 7) === today.slice(0, 7))}
            {grid(twoWeeks, "cal-narrow", () => true)}
            {!next.length ? (
              <p className="cal-empty">{t("Nothing coming up. When a circle starts, its dates appear here.")}</p>
            ) : (
              <ul className="cal-next">
                {next.map((r) => {
                  const pot = r.kind === "pot";
                  const n = daysUntil(r.date);
                  const urgent = !pot && r.kind !== "autopay" && n <= 3;
                  return (
                    <li
                      key={`${r.circleId}-${r.date}-${r.kind}`}
                      className={`cal-item ${pot ? "pot" : ""} ${n < 0 ? "late" : ""}`}
                    >
                      <Link to={`/circles/${r.circleId}`} className="cal-item-link">
                        <span className="cal-date">
                          <span className="cal-date-day">{dayOfMonth(r.date)}</span>
                          <span className="cal-date-week">{weekdayShort(r.date)}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-3">
                            <span className="truncate font-semibold text-[15px] text-ink">{r.circle}</span>
                            <span className="cal-when">{when(r.date)}</span>
                          </span>
                          <span className="mt-0.5 block truncate text-[13px] text-muted">{line(r)}</span>
                          <span className={`num mt-1 block font-semibold text-[16px] ${pot ? "text-hot" : "text-ink"}`}>
                            {pot ? "+" : ""}
                            {naira(r.amountMinor)}
                          </span>
                        </span>
                      </Link>
                      {urgent && (
                        <LinkButton to={`/circles/${r.circleId}`} kind="hot" size="s" className="cal-pay">
                          {t("Pay now")}
                        </LinkButton>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}

// the year's savings count up once, the first time this tab opens Home; never again, never for reduced motion
let countedUp = false;
function CountUp({ minor }: { minor: number }) {
  const still = countedUp || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [shown, setShown] = useState(still ? minor : 0);
  useEffect(() => {
    if (still) {
      setShown(minor);
      return;
    }
    countedUp = true;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 900);
      setShown(Math.round(minor * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [minor, still]);
  return <>{naira(shown === minor ? minor : shown - (shown % 100))}</>;
}

/** After your pot: the promise isn't over, so Home keeps it in view until the last payment. */
function AfterPotBand({ x }: { x: HomeDto["afterPot"][number] }) {
  const { t } = useLang();
  const masked = useAmountsHidden();
  const money = (m: number) => (masked ? "₦ ••••••" : naira(m));
  const total = x.amountMinor ? Math.round(x.receivedMinor / x.amountMinor) : 0;
  return (
    <section className="paper mt-3 p-4 md:mt-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="tiny-caps text-muted">{t("After your pot")}</p>
          <p className="mt-1 font-semibold text-[15.5px] text-ink">
            {t("You've received {pot} from {circle}.", { pot: money(x.receivedMinor), circle: x.circle })}
          </p>
          <p className="mt-0.5 text-[13.5px] text-ink-2">
            {x.left === 1 ? t("1 payment left") : t("{n} payments left", { n: x.left })}
            {x.nextDueOn &&
              ` · ${t("next {amount} on {date}", { amount: money(x.amountMinor), date: dayLong(x.nextDueOn) })}`}
          </p>
        </div>
        <LinkButton to={`/circles/${x.circleId}`} kind="line" size="s">
          {t("Open circle")}
        </LinkButton>
      </div>
      {total > 0 && (
        <Segments
          className="mt-4"
          total={total}
          done={total - x.left}
          label={t("{a} of {b} paid", { a: total - x.left, b: total })}
        />
      )}
    </section>
  );
}

export function Home() {
  const { t } = useLang();
  const me = useMe();
  const masked = useAmountsHidden();
  const home = useQuery<HomeDto>("/me/home");
  const shownNaira = (minor: number) => (masked ? "₦ ••••••" : naira(minor));
  const hour = new Date().getHours();
  const greeting =
    hour < 12
      ? t("Good morning, {name}", { name: firstName(me.name) })
      : hour < 17
        ? t("Good afternoon, {name}", { name: firstName(me.name) })
        : t("Good evening, {name}", { name: firstName(me.name) });
  return (
    <Loaded query={home} whole>
      {(h) => {
        const owed = h.owed[0];
        if (!h.circles.length) {
          return (
            <div className="rise desk">
              <Cover top className="page-cover">
                <Seal
                  seed={me.name}
                  fine
                  className="pointer-events-none absolute -top-24 -right-36 hidden w-[380px] max-w-none opacity-20 md:block md:-right-10 md:w-[460px]"
                />
                <div className="paper relative p-5 md:rounded-none md:border-0 md:shadow-none md:bg-transparent md:px-0 md:py-10">
                  <h1 className="display max-w-[20ch] text-[21px] md:text-[28px]">
                    {t("{name}, start your first circle.", { name: firstName(me.name) })}
                  </h1>
                  <p className="mt-2 max-w-[48ch] text-[14px] text-ink-2">
                    {t("Create one and invite your people, or open an invite link someone sent you.")}
                  </p>
                  <LinkButton to="/circles/new" kind="ink" size="l" className="mt-4 md:mt-5">
                    {t("Create a circle")} <Icon name="arrow" size={15} />
                  </LinkButton>
                </div>
              </Cover>
              <div className="mx-auto mt-3.5 grid max-w-[1240px] gap-3.5 md:mt-6 md:gap-4">
                <InstallBand />
                <OpenInvite />
              </div>
            </div>
          );
        }

        const quickActions = [
          ["/circles/new", t("New circle"), "plus"],
          ["/calendar", t("Coming up"), "calendar"],
          ["/payments", t("Payments"), "card"],
          ["/goals", t("Goals"), "target"],
        ] as const;
        const nextLine = owed
          ? `${owed.circle} · ${shownNaira(owed.amountMinor)} · ${dayLong(owed.dueOn)}`
          : h.nextPot
            ? `${h.nextPot.circle} · ${shownNaira(h.nextPot.amountMinor)} · ${dayLong(h.nextPot.date)}`
            : t("{name}, you're *all paid up.*", { name: firstName(me.name) }).replace(/\*/g, "");

        return (
          <div className="rise desk">
            <div className="mx-auto max-w-[1240px] md:pt-6">
              <header className="mb-6 hidden flex-wrap items-end justify-between gap-x-4 gap-y-3 lg:flex">
                <div className="min-w-0">
                  <p className="font-medium text-[14px] text-muted">{todayLong()}</p>
                  <h1 className="greeting mt-1">{greeting}</h1>
                </div>
                <Standing owed={owed} />
              </header>

              <div className="grid items-stretch gap-3 md:gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
                <section aria-label={t("Paid in this year")} className="summary">
                  {/* on a phone the greeting sits in the same calm band as the money */}
                  <div className="mb-5 lg:hidden">
                    <p className="font-medium text-[13px] text-muted">{todayLong()}</p>
                    <h1 className="greeting mt-0.5">{greeting}</h1>
                    <div className="mt-3">
                      <Standing owed={owed} />
                    </div>
                  </div>
                  <div className="summary-top">
                    <div className="min-w-0">
                      <span className="summary-label">
                        {t("Paid in this year")}
                        <MaskToggle />
                      </span>
                      <p className="amount summary-amount">
                        {masked ? shownNaira(h.savedThisYearMinor) : <CountUp minor={h.savedThisYearMinor} />}
                      </p>
                      <p className="summary-line">{nextLine}</p>
                    </div>
                    <div className="summary-actions">
                      {owed ? (
                        <>
                          <LinkButton to={`/circles/${owed.circleId}`} kind="hot" className="summary-cta">
                            {t("Pay {name}", { name: owed.circle })} <Icon name="arrow" size={15} />
                          </LinkButton>
                          <ReadAloud text={ownedSentence(owed, t)} />
                        </>
                      ) : (
                        <>
                          <LinkButton to="/circles/new" kind="hot" className="summary-cta">
                            <Icon name="plus" size={15} /> {t("New circle")}
                          </LinkButton>
                          <LinkButton to="/circles" kind="line" className="summary-cta">
                            {t("Circles")}
                          </LinkButton>
                        </>
                      )}
                    </div>
                  </div>
                  <dl className="summary-facts">
                    <div>
                      <dt>{t("Next payment")}</dt>
                      <dd className="amount">{owed ? shownNaira(owed.amountMinor) : t("Nothing due")}</dd>
                      <dd className="sub">
                        {owed ? t("Due {date}", { date: dayLong(owed.dueOn) }) : t("You're all paid up")}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("Your circles")}</dt>
                      <dd className="amount">{h.circles.filter((c) => c.status === "running").length}</dd>
                      <dd className="sub">{t("Active now")}</dd>
                    </div>
                    <div>
                      <dt>{t("Pots received")}</dt>
                      <dd className="amount">{shownNaira(h.receivedMinor)}</dd>
                      <dd className="sub">
                        {h.receivedCount === 1 ? t("1 pot") : t("{n} pots", { n: h.receivedCount })}
                      </dd>
                    </div>
                  </dl>
                  <nav aria-label={t("Shortcuts")} className="shortcuts lg:hidden">
                    {quickActions.map(([to, label, icon]) => (
                      <Link key={to} to={to} className="shortcut">
                        <span aria-hidden className="shortcut-icon">
                          <Icon name={icon} size={21} />
                        </span>
                        <span className="shortcut-label">{label}</span>
                      </Link>
                    ))}
                  </nav>
                </section>

                <NextPotCard h={h} className="hidden lg:flex" />
              </div>

              {h.afterPot.map((x) => (
                <AfterPotBand key={x.circleId} x={x} />
              ))}

              <div className="mt-3 md:mt-4">
                <InstallBand />
                {h.nextPot && (
                  <PotBand
                    circle={h.nextPot.circle}
                    date={h.nextPot.date}
                    potMinor={h.nextPot.amountMinor}
                    moneyMode={h.nextPot.moneyMode}
                  />
                )}
                <DebtsBand debts={h.debts} />
              </div>

              <NextPotCard h={h} className="mt-1 lg:hidden" />

              <div className="mt-6 grid items-start gap-5 md:mt-7 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
                <MoneyFlow />
                <ComingUpPanel />
              </div>

              <section aria-labelledby="home-circles" className="mt-7 md:mt-8">
                <div className="mb-2 flex items-center justify-between gap-3 px-1">
                  <h2 id="home-circles" className="font-semibold text-[15px] text-ink md:text-[16px]">
                    {t("Your circles")}
                  </h2>
                  <TextLink to="/circles">{t("Everything")}</TextLink>
                </div>
                <ul className="grid gap-3.5 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
                  {h.circles.slice(0, 6).map((c) => (
                    <li key={c.id} className="flex">
                      <div className="flex w-full flex-col [&>a]:flex-1">
                        <CircleCard c={c} />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

// ---------- What's coming ----------
type ComingFilter = "all" | "pay" | "receive";

/** Every payment and pot ahead: the next 30 days in two figures, a filter, and clear groups by when. */
export function Calendar() {
  const { t } = useLang();
  const rows = useQuery<{ rows: UpcomingRowDto[] }>("/me/upcoming");
  const me = useMe();
  const masked = useAmountsHidden();
  const money = (m: number) => (masked ? "₦ ••••••" : naira(m));
  const [show, setShow] = useState<ComingFilter>("all");
  return (
    <Page title={t("What's coming")} sub={t("Every payment and every pot, in order.")}>
      <Loaded query={rows}>
        {({ rows: raw }) => {
          const all = ownTurnsMerged(raw, me.name).filter((r) => r.kind !== "paid");
          if (!all.length)
            return (
              <p className="paper p-4 text-[14px] text-muted md:p-5">
                {t("Nothing coming up. When a circle starts, its dates appear here.")}
              </p>
            );
          const today = todayInLagos();
          const soon = all.filter((r) => daysUntil(r.date) <= 30);
          const out = soon.filter((r) => r.kind === "pay" || r.kind === "autopay");
          const into = soon.filter((r) => r.kind === "pot");
          const list = all.filter((r) =>
            show === "pay" ? r.kind === "pay" || r.kind === "autopay" : show === "receive" ? r.kind === "pot" : true,
          );
          // this week, next week, later this month, then month by month
          const groupOf = (date: string) => {
            const days = daysUntil(date);
            if (days < 0) return t("Overdue");
            if (days < 7) return t("This week");
            if (days < 14) return t("Next week");
            if (date.slice(0, 7) === today.slice(0, 7)) return t("Later this month");
            return monthName(date);
          };
          const groups = new Map<string, MergedRow[]>();
          for (const r of list) groups.set(groupOf(r.date), [...(groups.get(groupOf(r.date)) ?? []), r]);
          return (
            <div className="grid gap-4 lg:gap-5">
              <div className="grid grid-cols-2 gap-3 md:gap-4">
                <div className="paper p-4 md:p-5">
                  <p className="tiny-caps text-muted">{t("You pay, next 30 days")}</p>
                  <p className="amount mt-1.5 text-[24px] text-ink md:text-[30px]">
                    {money(out.reduce((a, r) => a + r.amountMinor, 0))}
                  </p>
                  <p className="mt-0.5 text-[13px] text-ink-2">
                    {out.length === 1 ? t("1 payment") : t("{n} payments", { n: out.length })}
                  </p>
                </div>
                <div className="paper p-4 md:p-5">
                  <p className="tiny-caps text-muted">{t("You receive, next 30 days")}</p>
                  <p className="amount mt-1.5 text-[24px] text-hot md:text-[30px]">
                    {money(into.reduce((a, r) => a + r.amountMinor, 0))}
                  </p>
                  <p className="mt-0.5 text-[13px] text-ink-2">
                    {into.length === 1 ? t("1 pot") : t("{n} pots", { n: into.length })}
                  </p>
                </div>
              </div>
              <div
                role="tablist"
                aria-label={t("Show")}
                className="segmented"
                style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}
              >
                {(
                  [
                    ["all", t("Everything")],
                    ["pay", t("To pay")],
                    ["receive", t("To receive")],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={show === k}
                    onClick={() => setShow(k)}
                    className={`segmented-item ${show === k ? "on" : ""}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {!list.length ? (
                <p className="paper p-4 text-[14px] text-muted md:p-5">{t("Nothing here yet.")}</p>
              ) : (
                [...groups].map(([name, items]) => (
                  <Paper
                    key={name}
                    title={name}
                    right={
                      <span className="text-[12.5px] text-muted">
                        {items.length === 1 ? t("1 date") : t("{n} dates", { n: items.length })}
                      </span>
                    }
                  >
                    <ul>
                      {items.map((r) => (
                        <CalendarRow key={`${r.circleId}-${r.number}-${r.kind}`} r={r} />
                      ))}
                    </ul>
                  </Paper>
                ))
              )}
            </div>
          );
        }}
      </Loaded>
    </Page>
  );
}

function CalendarRow({ r }: { r: MergedRow }) {
  const { t } = useLang();
  const masked = useAmountsHidden();
  const owes = r.kind === "pay";
  const pot = r.kind === "pot";
  const days = daysUntil(r.date);
  const note = {
    paid: t("You paid"),
    autopay: t("Autopay will pay"),
    pay: r.recipientName ? t("You owe. {name} receives.", { name: r.recipientName }) : t("You owe"),
    pot: r.alsoPay
      ? t("Your turn: you pay {amount} and receive {pot}.", { amount: naira(r.alsoPay), pot: naira(r.amountMinor) })
      : t("Your turn. The pot comes to you."),
  }[r.kind];
  const g = monogram(r.circleId, r.circle);
  return (
    <li className="border-line border-b last:border-b-0">
      <Link
        to={`/circles/${r.circleId}`}
        className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-sunk md:px-5"
      >
        <span className="date-chip">
          <span className="date-chip-month">{monthShort(r.date)}</span>
          <span className="date-chip-day">{dayOfMonth(r.date)}</span>
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: g.colour }} />
            <span className="truncate font-semibold text-[14.5px]">{r.circle}</span>
          </span>
          <span className={`block truncate text-[13px] ${owes && days < 0 ? "text-hot" : "text-ink-2"}`}>{note}</span>
        </span>
        <span className="flex flex-col items-end">
          <span className={`num font-semibold text-[15px] ${pot ? "text-hot" : "text-ink"}`}>
            {pot ? "+" : ""}
            {masked ? "₦ ••••••" : naira(r.amountMinor)}
          </span>
          <span className={`text-[12px] ${owes && days < 0 ? "font-semibold text-hot" : "text-muted"}`}>
            {days < 0
              ? t("{n} days late", { n: -days })
              : days === 0
                ? t("Today")
                : days === 1
                  ? t("Tomorrow")
                  : t("In {n} days", { n: days })}
          </span>
        </span>
      </Link>
    </li>
  );
}

// ---------- Payments ----------
export function Payments() {
  const { t } = useLang();
  const payments = useQuery<PaymentsDto>("/me/payments");
  const [open, setOpen] = useState<PaymentRowDto | null>(null);
  const exportCsv = (rows: PaymentRowDto[]) => {
    const lines = rows.map((r) =>
      [
        csvCell(r.at),
        csvCell(r.kind),
        csvCell(r.circle),
        r.number,
        (r.amountMinor / 100).toFixed(2),
        csvCell(r.reference),
      ].join(","),
    );
    saveText(["date,type,circle,cycle,amount_ngn,reference", ...lines].join("\r\n"), "ajo-payments.csv");
  };
  return (
    <Loaded query={payments}>
      {(p) => (
        <Page
          title={t("Payments")}
          sub={t("Everything you've paid and received.")}
          right={
            p.rows.length > 0 && (
              <Button kind="line" size="s" onClick={() => exportCsv(p.rows)}>
                <Icon name="down" size={15} />
                {t("Export")}
              </Button>
            )
          }
        >
          <Paper className="mb-3.5 md:mb-5">
            <div className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="px-4 py-3 md:px-5 md:py-3.5">
                <Stat label={t("Paid this year")} value={naira(p.paidThisYearMinor)} icon="up" />
              </div>
              <div className="px-4 py-3 md:px-5 md:py-3.5">
                <Stat label={t("Received this year")} value={naira(p.receivedThisYearMinor)} icon="bank" />
              </div>
              <div className="px-4 py-3 md:px-5 md:py-3.5">
                <Stat
                  label={t("Paid on time")}
                  value={p.total ? `${Math.round((p.onTime / p.total) * 100)}%` : "–"}
                  note={t("{a} of {b} payments", { a: p.onTime, b: p.total })}
                  icon="check"
                />
              </div>
            </div>
          </Paper>
          {!p.rows.length ? (
            <Card>
              <p className="py-4 text-[14px] text-muted">{t("No payments yet.")}</p>
            </Card>
          ) : (
            <section className="paper overflow-hidden">
              {(() => {
                const months: [string, PaymentRowDto[]][] = [];
                for (const r of p.rows) {
                  const label = monthName(lagosDay(r.at));
                  const last = months[months.length - 1];
                  if (last && last[0] === label) last[1].push(r);
                  else months.push([label, [r]]);
                }
                return months.map(([label, rows]) => {
                  const paid = rows.filter((r) => r.kind === "paid").reduce((a, r) => a + r.amountMinor, 0);
                  const got = rows.filter((r) => r.kind === "received").reduce((a, r) => a + r.amountMinor, 0);
                  return (
                    <div key={label}>
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-line border-b bg-head px-5 py-2.5 md:px-6">
                        <span className="font-semibold text-[13px] text-ink">{label}</span>
                        <span className="flex gap-3 text-[12.5px] text-muted">
                          {paid > 0 && (
                            <span>
                              {t("Paid")} <span className="num font-semibold text-ink">{naira(paid)}</span>
                            </span>
                          )}
                          {got > 0 && (
                            <span>
                              {t("Received")} <span className="num font-semibold text-hot">+{naira(got)}</span>
                            </span>
                          )}
                        </span>
                      </div>
                      <ul className="divide-y divide-line">
                        {rows.map((r) => {
                          const mark = monogram(r.circleId, r.circle);
                          const late = r.kind === "paid" && !r.onTime;
                          return (
                            <li key={r.reference + r.kind}>
                              <button
                                type="button"
                                onClick={() => setOpen(r)}
                                className="group grid w-full grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3.5 px-5 py-3.5 text-left transition-colors hover:bg-head md:px-6"
                              >
                                <span aria-hidden className="monogram monogram-sm" style={{ background: mark.colour }}>
                                  {mark.letters}
                                </span>
                                <span className="min-w-0">
                                  <span className="block truncate font-semibold text-[14.5px] text-ink group-hover:text-hot">
                                    {r.circle}
                                  </span>
                                  <span className="block truncate text-[13px] text-muted">
                                    {r.kind === "paid"
                                      ? t("Cycle {n} contribution", { n: r.number })
                                      : t("You received the pot")}{" "}
                                    · {moment(r.at)}
                                  </span>
                                </span>
                                <span className="text-right">
                                  <span
                                    className={`num block font-semibold text-[15px] ${r.kind === "received" ? "text-hot" : "text-ink"}`}
                                  >
                                    {r.kind === "received" ? "+" : ""}
                                    {naira(r.amountMinor)}
                                  </span>
                                  <span
                                    className={`block text-[12px] ${late ? "font-semibold text-warn" : "text-muted"}`}
                                  >
                                    {r.kind === "received" ? t("Received") : late ? t("Paid late") : t("Paid")}
                                  </span>
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                });
              })()}
            </section>
          )}
          {open && <Receipt row={open} onClose={() => setOpen(null)} />}
        </Page>
      )}
    </Loaded>
  );
}

function Receipt({ row, onClose }: { row: PaymentRowDto; onClose: () => void }) {
  const { t } = useLang();
  const received = row.kind === "received";
  return createPortal(
    <Dialog
      label={t("Receipt")}
      onClose={onClose}
      closeOnBackdrop
      className="grid place-items-center overflow-y-auto bg-ink/60 p-4"
      panelClass="w-full max-w-[400px]"
    >
      <div className="paper sheet p-5 shadow-xl">
        <div className="flex items-center justify-between border-line border-b pb-3.5">
          <Brand size={26} />
          <span className="font-mono text-[11.5px] text-muted">
            #{shortRef(row.reference).replace(/^ajo_/, "").slice(0, 8).toUpperCase()}
          </span>
        </div>
        <div className="mt-4 flex items-start justify-between gap-3 border-line border-b pb-4">
          <div>
            <p className="text-[12.5px] text-muted">
              {received ? t("You received the pot") : t("Cycle {n} contribution", { n: row.number })}
            </p>
            <p className="display mt-1.5 text-[28px]">{naira(row.amountMinor)}</p>
          </div>
          <Stamp size="m">{received ? "RECEIVED" : "PAID"}</Stamp>
        </div>
        <dl className="mt-3 divide-y divide-line text-[13px]">
          {[
            [t("Circle"), row.circle],
            [t("Date"), `${moment(row.at)}, ${dayFull(row.at.slice(0, 10)).slice(-4)}`],
            [t("Through"), t("Paystack, test mode")],
            [t("Reference"), row.reference],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-2">
              <dt className="text-muted">{k}</dt>
              <dd className="text-right font-medium [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
        <Suspense fallback={null}>
          <ReceiptProof reference={row.reference} />
        </Suspense>
      </div>
      <div className="no-print mt-2.5 grid grid-cols-2 gap-2">
        <Button kind="line" className="bg-white" onClick={() => window.print()}>
          <Icon name="down" size={15} />
          {t("Print")}
        </Button>
        <Button kind="ink" onClick={onClose}>
          {t("Close")}
        </Button>
      </div>
    </Dialog>,
    document.body,
  );
}

// ---------- Activity ----------
export function Activity() {
  const { t } = useLang();
  const activity = useQuery<ActivityDto>("/me/activity");
  const markRead = () => void api.post("/me/activity/seen").then(() => activity.reload());
  return (
    <Page
      title={t("Activity")}
      sub={t("What's happened across your circles.")}
      right={
        <Button kind="line" size="s" onClick={markRead}>
          {t("Mark all read")}
        </Button>
      }
    >
      <Loaded query={activity}>
        {(a) => (
          <div className={`grid items-start gap-4 lg:gap-5 ${a.needsYou.length ? "lg:grid-cols-[1fr_1.5fr]" : ""}`}>
            {a.needsYou.length > 0 && (
              <Paper title={t("Needs you")}>
                <ul className="divide-y divide-line">
                  {a.needsYou.map((o) => {
                    const days = daysUntil(o.dueOn);
                    return (
                      <li key={o.cycleId} className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-5">
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-warn-tint text-warn">
                          <Icon name="calendar" size={18} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-[14px] leading-snug">
                            {days < 0
                              ? t("Your {amount} to {name} is {n} days late", {
                                  amount: naira(o.amountMinor),
                                  name: o.circle,
                                  n: -days,
                                })
                              : t("Your {amount} to {name} is due in {n} days", {
                                  amount: naira(o.amountMinor),
                                  name: o.circle,
                                  n: days,
                                })}
                          </span>
                          <span className="block text-[12.5px] text-muted">{dayLong(o.dueOn)}</span>
                        </span>
                        <LinkButton to={`/circles/${o.circleId}`} kind="hot" size="s">
                          {t("Pay now")}
                        </LinkButton>
                      </li>
                    );
                  })}
                </ul>
              </Paper>
            )}
            <section aria-labelledby="what-happened" className="paper overflow-hidden">
              <h2 id="what-happened" className="border-line border-b px-5 py-3.5 font-semibold text-[15px] md:px-6">
                {t("What happened")}
              </h2>
              {!a.rows.length ? (
                <Empty art="notify-heart">{t("Nothing yet.")}</Empty>
              ) : (
                (() => {
                  const today = lagosDay(new Date().toISOString());
                  const yesterday = lagosDay(new Date(Date.now() - 86_400_000).toISOString());
                  const days: [string, typeof a.rows][] = [];
                  for (const r of a.rows) {
                    const d = lagosDay(r.at);
                    const label = d === today ? t("Today") : d === yesterday ? t("Yesterday") : weekdayLong(r.at);
                    const last = days[days.length - 1];
                    if (last && last[0] === label) last[1].push(r);
                    else days.push([label, [r]]);
                  }
                  return days.map(([label, list]) => (
                    <div key={label}>
                      <p className="border-line border-b bg-head px-5 py-2 font-semibold text-[12.5px] text-muted md:px-6">
                        {label}
                      </p>
                      <ul className="divide-y divide-line">
                        {list.map((r) => {
                          const fresh = !a.seenAt || r.at > a.seenAt;
                          const badge = activityBadge(r.kind);
                          const money = r.kind === "paid" || r.kind === "received" || r.kind === "nudge";
                          return (
                            <li key={r.at + r.title}>
                              <Link
                                to={activityLink(r)}
                                aria-label={activityTitle(r, t)}
                                className="group grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-3.5 px-5 py-3.5 transition-colors hover:bg-head md:px-6"
                              >
                                <span className="relative">
                                  <Avatar name={r.who} size={40} />
                                  <span
                                    aria-hidden
                                    className={`absolute -right-1 -bottom-1 grid size-[19px] place-items-center rounded-full ring-2 ring-card ${badge.tone}`}
                                  >
                                    <Icon name={badge.icon as never} size={11} />
                                  </span>
                                </span>
                                <span className="min-w-0">
                                  <span className="flex items-center gap-2">
                                    <span className="truncate font-semibold text-[14.5px] text-ink group-hover:text-hot">
                                      {r.who}
                                    </span>
                                    {fresh && (
                                      <span aria-label={t("New")} className="size-2 shrink-0 rounded-full bg-hot" />
                                    )}
                                  </span>
                                  <span className="block truncate text-[13px] text-muted">
                                    {activityAction(r, t)} · {r.circle}
                                  </span>
                                </span>
                                <span className="text-right">
                                  {money && (
                                    <span
                                      className={`num block font-semibold text-[14.5px] ${r.kind === "received" ? "text-hot" : "text-ink"}`}
                                    >
                                      {naira(r.amountMinor)}
                                    </span>
                                  )}
                                  <span className="num block text-[12.5px] text-muted">{clock(r.at)}</span>
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ));
                })()
              )}
            </section>
          </div>
        )}
      </Loaded>
    </Page>
  );
}

export { circleMeter, circleState };
