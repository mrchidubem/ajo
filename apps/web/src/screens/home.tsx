import type {
  ActivityDto,
  CircleSummaryDto,
  HomeDto,
  OwedDto,
  PaymentRowDto,
  PaymentsDto,
  UpcomingRowDto,
} from "@ajo/shared";
import { type FormEvent, lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { activityIcon, activityLink, activityTitle } from "../lib/activity";
import { api, csvCell, saveText } from "../lib/api";
import { dayLong, dayOfMonth, dayFull, daysUntil, firstName, moment, monthName, naira, shortRef } from "../lib/format";
import { inked, useLang } from "../lib/lang";
import { useMe } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { Seal, SealMeter } from "../ui/seal";
import { InstallBand } from "../ui/phone";
import { DebtsBand, PotBand, ReadAloud } from "./bits";

const ReceiptProof = lazy(() => import("./tools").then((m) => ({ default: m.ReceiptProof })));
import {
  Art,
  Badge,
  Button,
  Card,
  Cover,
  Dialog,
  Field,
  Icon,
  ICON_ART,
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

export function circleState(c: CircleSummaryDto, t: ReturnType<typeof useLang>["t"]) {
  if (c.status === "forming") return { label: t("Forming"), tone: "none" as const };
  if (c.status === "finished") return { label: t("Finished"), tone: "none" as const };
  if (c.iPaid) return { label: t("You paid"), tone: "good" as const };
  if (c.cycle && daysUntil(c.cycle.dueOn) < 0) return { label: t("Late"), tone: "danger" as const };
  return { label: t("You owe"), tone: "hot" as const };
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

function Headline({ owed, first }: { owed: OwedDto | undefined; first: string }) {
  const { t } = useLang();
  if (!owed) return <>{inked(t("{name}, you're *all paid up.*", { name: first }))}</>;
  const days = daysUntil(owed.dueOn);
  if (days < 0)
    return (
      <>
        {inked(
          t("{name}, your *{amount}* is {n} days late.", { name: first, amount: naira(owed.amountMinor), n: -days }),
        )}
      </>
    );
  return (
    <>
      {inked(
        t("{name}, you owe *{amount}* by {date}.", {
          name: first,
          amount: naira(owed.amountMinor),
          date: dayLong(owed.dueOn),
        }),
      )}
    </>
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

export function Home() {
  const { t } = useLang();
  const me = useMe();
  const masked = useAmountsHidden();
  const home = useQuery<HomeDto>("/me/home");
  const activity = useQuery<ActivityDto>("/me/activity");
  const shownNaira = (minor: number) => (masked ? "₦ ••••••" : naira(minor));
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
        const seal = owed?.circleId ?? h.circles[0]?.id ?? me.name;
        const activeCircle = (owed ? h.circles.find((c) => c.id === owed.circleId) : undefined) ?? h.circles[0];
        const heroMeter = activeCircle ? circleMeter(activeCircle, t) : { total: 5, done: 5, hot: undefined, word: "" };
        const kpis = [
          [
            t("Saved this year"),
            shownNaira(h.savedThisYearMinor),
            h.savedCircles === 1 ? t("Across 1 circle") : t("Across {n} circles", { n: h.savedCircles }),
            "wallet",
          ],
          [
            t("Your next pot"),
            h.nextPot ? shownNaira(h.nextPot.amountMinor) : shownNaira(0),
            h.nextPot ? `${h.nextPot.circle}, ${dayLong(h.nextPot.date)}` : t("None coming up"),
            "calendar",
          ],
          [
            t("Received so far"),
            shownNaira(h.receivedMinor),
            h.receivedCount === 1 ? t("1 pot") : t("{n} pots", { n: h.receivedCount }),
            "bank",
          ],
        ] as const;

        const quickActions = [
          ["/circles/new", t("New circle"), "plus"],
          ["/calendar", t("Coming up"), "calendar"],
          ["/payments", t("Payments"), "card"],
          ["/activity", t("Activity"), "bell"],
        ] as const;

        return (
          <div className="rise desk">
            {/* MOBILE (< 768px): Compact Solid Obsidian-Slate Balance Card + Monochrome Action Grid */}
            <div className="md:hidden">
              <section className="vault-card p-4">
                <Art name="money-bag" size={68} className="pointer-events-none absolute top-11 right-3 opacity-95" />
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[12px] text-white/70">
                    <span>{t("Saved this year")}</span>
                    <MaskToggle onVault />
                  </span>
                  <span className="text-[12px] text-white/65">
                    {h.savedCircles === 1 ? t("Across 1 circle") : t("Across {n} circles", { n: h.savedCircles })}
                  </span>
                </div>
                <h1 className="display mt-1.5 text-[26px] text-white tabular-nums leading-none">
                  {shownNaira(h.savedThisYearMinor)}
                </h1>
                <p className="mt-2 truncate text-[12.5px] text-white/75">
                  {owed
                    ? `${owed.circle} · ${shownNaira(owed.amountMinor)} · ${dayLong(owed.dueOn)}`
                    : h.nextPot
                      ? `${h.nextPot.circle} · ${shownNaira(h.nextPot.amountMinor)} · ${dayLong(h.nextPot.date)}`
                      : t("{name}, you're *all paid up.*", { name: firstName(me.name) }).replace(/\*/g, "")}
                </p>
                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  {owed ? (
                    <>
                      <Link
                        to={`/circles/${owed.circleId}`}
                        className="vault-cta min-h-[34px] px-3.5 font-semibold text-[12.5px]"
                      >
                        {t("Pay {name}", { name: owed.circle })} <Icon name="arrow" size={14} />
                      </Link>
                      <ReadAloud text={ownedSentence(owed, t)} onVault />
                    </>
                  ) : (
                    <>
                      <Link to="/circles/new" className="vault-cta min-h-[34px] px-3.5 font-semibold text-[12.5px]">
                        <Icon name="plus" size={14} /> {t("New circle")}
                      </Link>
                      <Link to="/circles" className="vault-pill min-h-[34px] px-3 font-medium text-[12.5px]">
                        {t("Circles")}
                      </Link>
                    </>
                  )}
                </div>
              </section>

              <nav aria-label={t("Your circles")} className="mt-2.5 grid grid-cols-4 gap-2">
                {quickActions.map(([to, label, icon]) => (
                  <Link key={to} to={to} className="quick-tile">
                    <Art name={ICON_ART[icon] ?? "plus"} size={34} />
                    <span className="max-w-full truncate font-medium text-[11.5px]">{label}</span>
                  </Link>
                ))}
              </nav>
            </div>

            {/* DESKTOP (>= 768px): Calm Institutional <Cover> Stage + Signature Ring Payout Pod */}
            <Cover top className="hidden md:block">
              <div className="relative grid items-center gap-6 py-7 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,400px)] lg:gap-10">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="tiny-caps inline-flex items-center gap-1.5 rounded-[5px] border border-line bg-sunk px-2.5 py-1 text-ink-2">
                      <span aria-hidden className={`size-1.5 rounded-full ${owed ? "bg-hot" : "bg-good"}`} />
                      {owed ? owed.circle : t("Your circles")}
                    </span>
                    <MaskToggle />
                  </div>
                  <h1 className="display mt-2.5 max-w-[22ch] text-[26px] leading-[1.18]">
                    <Headline owed={owed} first={firstName(me.name)} />
                  </h1>
                  {owed && (
                    <>
                      <p className="mt-2 max-w-[50ch] text-[14.5px] text-ink-2 leading-relaxed">
                        {ownedSentence(owed, t)}
                      </p>
                      <div className="mt-5 flex flex-wrap items-center gap-2.5">
                        <LinkButton to={`/circles/${owed.circleId}`} kind="ink" size="l" className="px-6">
                          {t("Pay {name}", { name: owed.circle })} <Icon name="arrow" size={15} />
                        </LinkButton>
                        <ReadAloud text={ownedSentence(owed, t)} />
                      </div>
                    </>
                  )}
                </div>

                <div className="cover-pod overflow-hidden">
                  <div className="flex items-center gap-4 px-5 py-4">
                    <SealMeter
                      seed={seal}
                      total={heroMeter.total}
                      done={heroMeter.done}
                      hot={heroMeter.hot}
                      hero
                      label={heroMeter.word || t("Your circles")}
                      className="size-[72px]"
                    />
                    <div className="min-w-0 flex-1">
                      {owed ? (
                        <>
                          <p className="tiny-caps text-muted">
                            {owed.recipientIsMe
                              ? t("You receive")
                              : t("{name} receives", { name: firstName(owed.recipientName) })}
                          </p>
                          <p className="display mt-1 text-[24px] tabular-nums">{shownNaira(owed.potMinor)}</p>
                          <p className="type mt-0.5 truncate text-[12px] text-muted">{dayLong(owed.dueOn)}</p>
                        </>
                      ) : (
                        <>
                          <p className="tiny-caps text-muted">{t("Your next pot")}</p>
                          <p className="display mt-1 text-[24px] tabular-nums">
                            {h.nextPot ? shownNaira(h.nextPot.amountMinor) : shownNaira(0)}
                          </p>
                          {h.nextPot && (
                            <p className="type mt-0.5 truncate text-[12px] text-muted">{dayLong(h.nextPot.date)}</p>
                          )}
                        </>
                      )}
                    </div>
                    <Art name="money-bag" size={84} className="-my-3 hidden lg:block" />
                  </div>
                  {activeCircle && (
                    <div className="flex items-center justify-between gap-3 border-line border-t bg-sunk/60 px-5 py-2 text-[12px]">
                      <span className="truncate font-medium text-ink-2">
                        {activeCircle.name}
                        {activeCircle.cycle
                          ? ` · ${t("Cycle {a} of {b}", { a: activeCircle.cycle.number, b: activeCircle.members })}`
                          : ""}
                      </span>
                      {heroMeter.word && (
                        <span className="type inline-flex shrink-0 items-center gap-1.5 text-muted">
                          <span aria-hidden className={`size-1.5 rounded-full ${owed ? "bg-hot" : "bg-good"}`} />
                          {heroMeter.word}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </Cover>

            <div className="mx-auto mt-2.5 max-w-[1240px] md:mt-6">
              {/* Mobile: Compact 2-Column Side-by-Side Pots */}
              <div className="mb-2.5 grid grid-cols-2 gap-2 sm:hidden">
                {kpis.slice(1).map(([label, value, note, icon]) => (
                  <div key={label} className="paper px-3.5 py-2.5">
                    <Stat label={label} value={value} note={note} icon={icon} />
                  </div>
                ))}
              </div>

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

              {/* Tablet & Desktop: Calm Monochrome 3-Column KPI Strip */}
              <Paper className="mb-4 hidden sm:block md:mb-5">
                <div className="grid grid-cols-3 divide-x divide-line">
                  {kpis.map(([label, value, note, icon]) => (
                    <div key={label} className="px-4 py-4 md:px-5">
                      <Stat label={label} value={value} note={note} icon={icon} />
                    </div>
                  ))}
                </div>
              </Paper>

              <div className="grid items-start gap-4 lg:grid-cols-[1.65fr_1fr] lg:gap-5">
                <Paper
                  title={t("Your circles")}
                  right={
                    <span className="flex flex-wrap gap-3.5">
                      <TextLink to="/goals">{t("What are you saving for?")}</TextLink>
                      <TextLink to="/circles/new">{t("Start a new one")}</TextLink>
                    </span>
                  }
                >
                  <ul>
                    {h.circles.slice(0, 4).map((c) => {
                      const state = circleState(c, t);
                      const meter = circleMeter(c, t);
                      const places = c.maxMembers - c.members;
                      return (
                        <li key={c.id} className="border-line border-b last:border-b-0">
                          <Link
                            to={`/circles/${c.id}`}
                            className="group grid grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 transition-colors hover:bg-sunk md:grid-cols-[40px_minmax(0,1fr)_auto] md:gap-x-3.5 md:px-5"
                          >
                            <SealMeter
                              seed={c.id}
                              total={meter.total}
                              done={meter.done}
                              hot={meter.hot}
                              label={meter.word}
                              className="size-9 md:size-10"
                            />
                            <span className="min-w-0">
                              <span className="block truncate font-semibold text-[14.5px] tracking-[-0.01em] group-hover:text-hot">
                                {c.name}
                              </span>
                              <span className="block line-clamp-2 text-[12.5px] text-muted md:text-[13px]">
                                {c.cycle
                                  ? t("{name} receives this cycle", { name: c.cycle.recipientName })
                                  : c.status === "forming"
                                    ? places
                                      ? t("{n} places left", { n: places })
                                      : t("The circle is full")
                                    : t("Every member has received")}
                                {" · "}
                                {meter.word}
                              </span>
                            </span>
                            <span className="text-right">
                              <span className="num block font-semibold text-[14px] md:text-[14.5px]">
                                {naira(c.contributionMinor)}
                                <span className="font-normal text-[12px] text-muted">
                                  {" / "}
                                  {c.frequency === "weekly" ? t("wk") : t("mo")}
                                </span>
                              </span>
                              <span className="mt-1 block">
                                <Badge tone={state.tone}>{state.label}</Badge>
                              </span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </Paper>

                <Paper title={t("Lately")} right={<TextLink to="/activity">{t("Everything")}</TextLink>}>
                  <ul className="divide-y divide-line">
                    {(activity.data?.rows ?? []).slice(0, 5).map((a) => (
                      <li key={a.at + a.title}>
                        <Link
                          to={activityLink(a)}
                          className="group flex items-start gap-3 px-4 py-2.5 transition-colors hover:bg-sunk md:px-5"
                        >
                          <span aria-hidden className="mt-0.5 shrink-0 text-muted">
                            <Icon name={activityIcon(a.kind)} size={16} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium text-[13.5px] leading-snug group-hover:text-hot">
                              {activityTitle(a, t)}
                            </span>
                            <span className="type mt-0.5 block text-[11.5px] text-muted">
                              {a.circle} · {moment(a.at)}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                    {activity.data && !activity.data.rows.length && (
                      <li className="px-4 py-4 text-[13.5px] text-muted md:px-5">{t("Nothing yet.")}</li>
                    )}
                  </ul>
                </Paper>
              </div>
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

// ---------- What's coming ----------
export function Calendar() {
  const { t } = useLang();
  const rows = useQuery<{ rows: UpcomingRowDto[] }>("/me/upcoming");
  return (
    <Page title={t("What's coming")} sub={t("Every payment and every pot, in order.")} art="calendar">
      <Loaded query={rows}>
        {({ rows: all }) => {
          if (!all.length)
            return (
              <p className="paper p-4 text-[14px] text-muted md:p-5">
                {t("Nothing coming up. When a circle starts, its dates appear here.")}
              </p>
            );
          const months = new Map<string, UpcomingRowDto[]>();
          for (const r of all) months.set(monthName(r.date), [...(months.get(monthName(r.date)) ?? []), r]);
          return (
            <div className="grid gap-4 lg:gap-5">
              {[...months].map(([month, list]) => (
                <Paper key={month} title={month}>
                  <ul>
                    {list.map((r) => (
                      <CalendarRow key={`${r.circleId}-${r.number}-${r.kind}`} r={r} />
                    ))}
                  </ul>
                </Paper>
              ))}
            </div>
          );
        }}
      </Loaded>
    </Page>
  );
}

function CalendarRow({ r }: { r: UpcomingRowDto }) {
  const { t } = useLang();
  const owes = r.kind === "pay";
  const pot = r.kind === "pot";
  const note = {
    paid: t("You paid"),
    autopay: t("Autopay"),
    pay: r.recipientName ? t("You owe. {name} receives.", { name: r.recipientName }) : t("You owe"),
    pot: t("Your turn. The pot comes to you."),
  }[r.kind];
  return (
    <li className={`border-line border-b last:border-b-0 ${pot ? "bg-good-tint/50" : ""}`}>
      <Link
        to={`/circles/${r.circleId}`}
        className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-sunk md:grid-cols-[48px_minmax(0,1fr)_auto] md:px-5"
      >
        <span className={`num font-semibold text-[18px] tabular-nums md:text-[20px] ${owes ? "text-hot" : ""}`}>
          {dayOfMonth(r.date)}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-semibold text-[14.5px]">{r.circle}</span>
          <span className={`block text-[13px] ${pot ? "text-good" : owes ? "text-hot" : "text-muted"}`}>{note}</span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <span className="num font-semibold text-[14.5px]">
            {pot ? "+" : ""}
            {naira(r.amountMinor)}
          </span>
          {r.kind === "paid" && <Stamp r={-5}>PAID</Stamp>}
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
          art="card"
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
          <Card>
            {!p.rows.length ? (
              <p className="py-4 text-[14px] text-muted">{t("No payments yet.")}</p>
            ) : (
              <Scroll>
                <table className="ledger w-full text-[13.5px]">
                  <thead>
                    <tr className="border-line border-b">
                      <th className={th}>{t("Date")}</th>
                      <th className={th}>{t("Circle")}</th>
                      <th className={th}>{t("Details")}</th>
                      <th className={th}>{t("Status")}</th>
                      <th className={`${th} text-right`}>{t("Amount")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {p.rows.map((r) => (
                      <tr
                        key={r.reference + r.kind}
                        onClick={() => setOpen(r)}
                        className="cursor-pointer hover:bg-sunk"
                      >
                        <td className={`${td} whitespace-nowrap text-ink-2`} data-c="sub">
                          {moment(r.at)}
                        </td>
                        <td className={`${td} font-medium`} data-c="lead">
                          <button
                            type="button"
                            className="text-left underline-offset-4 hover:underline"
                            onClick={() => setOpen(r)}
                          >
                            {r.circle}
                          </button>
                        </td>
                        <td className={`${td} text-ink-2`} data-c="sub">
                          {r.kind === "paid" ? t("Cycle {n} contribution", { n: r.number }) : t("You received the pot")}
                        </td>
                        <td className={td} data-c="end2">
                          {r.kind === "paid" ? (
                            <Badge tone={r.onTime ? "good" : "warn"}>{r.onTime ? t("Paid") : t("Paid late")}</Badge>
                          ) : (
                            <Badge tone="good">{t("Received")}</Badge>
                          )}
                        </td>
                        <td
                          className={`${td} num text-right font-medium ${r.kind === "received" ? "text-good" : ""}`}
                          data-c="end"
                        >
                          {r.kind === "received" ? "+" : ""}
                          {naira(r.amountMinor)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            )}
          </Card>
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
          <span className="display text-[20px]">
            ajo<span className="text-hot">.</span>
          </span>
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
      art="notify-heart"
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
                        <span className="grid size-8 shrink-0 place-items-center rounded-[5px] bg-hot-tint text-hot">
                          <Icon name="alert" size={15} />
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
            <Paper title={t("What happened")}>
              {!a.rows.length ? (
                <p className="px-4 py-4 text-[14px] text-muted md:px-5">{t("Nothing yet.")}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {a.rows.map((r) => {
                    const fresh = !a.seenAt || r.at > a.seenAt;
                    return (
                      <li key={r.at + r.title}>
                        <Link
                          to={activityLink(r)}
                          className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-sunk md:px-5"
                        >
                          <span
                            className={`grid size-8 shrink-0 place-items-center rounded-[5px] ${r.kind === "joined" || r.kind === "left" ? "bg-sunk text-ink-2" : "bg-good-tint text-good"}`}
                          >
                            <Icon name={activityIcon(r.kind)} size={15} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className={`block text-[14px] leading-snug group-hover:text-hot ${fresh ? "font-semibold" : ""}`}
                            >
                              {activityTitle(r, t)}
                            </span>
                            <span className="block text-[12.5px] text-muted">
                              {r.circle} · {moment(r.at)}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Paper>
          </div>
        )}
      </Loaded>
    </Page>
  );
}
