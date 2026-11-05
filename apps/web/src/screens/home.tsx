import type {
  ActivityDto,
  CircleSummaryDto,
  HomeDto,
  OwedDto,
  PaymentRowDto,
  PaymentsDto,
  UpcomingRowDto,
} from "@ajo/shared";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { api, csvCell, saveText } from "../lib/api";
import { dayLong, dayOfMonth, dayFull, daysUntil, firstName, moment, monthName, naira, shortRef } from "../lib/format";
import { inked, useLang } from "../lib/lang";
import { useMe } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { DebtsBand, ReadAloud, ReceiptProof } from "./tools";
import {
  Badge,
  Button,
  Card,
  Dialog,
  Icon,
  Loaded,
  LinkButton,
  Page,
  Scroll,
  Seats,
  Stamp,
  Stat,
  TextLink,
  td,
  th,
} from "../ui";

export function circleState(c: CircleSummaryDto, t: ReturnType<typeof useLang>["t"]) {
  if (c.status === "forming") return { label: t("Forming"), tone: "none" as const };
  if (c.status === "finished") return { label: t("Finished"), tone: "none" as const };
  if (c.iPaid) return { label: t("You paid"), tone: "good" as const };
  if (c.cycle && daysUntil(c.cycle.dueOn) < 0) return { label: t("Late"), tone: "hot" as const };
  return { label: t("You owe"), tone: "hot" as const };
}
const paidBoxes = (c: CircleSummaryDto) =>
  c.status === "forming" ? c.members : c.status === "finished" ? c.maxMembers : (c.cycle?.paidCount ?? 0);
const hotBox = (c: CircleSummaryDto) => (c.status === "running" && !c.iPaid ? paidBoxes(c) : undefined);
const seatTotal = (c: CircleSummaryDto) => (c.status === "forming" ? c.maxMembers : c.members);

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

export function Home() {
  const { t } = useLang();
  const me = useMe();
  const home = useQuery<HomeDto>("/me/home");
  const activity = useQuery<ActivityDto>("/me/activity");
  return (
    <Loaded query={home}>
      {(h) => {
        const owed = h.owed[0];
        if (!h.circles.length) {
          return (
            <div className="rise mx-auto max-w-[1240px]">
              <h1 className="display max-w-[16ch] text-[38px] md:text-[68px]">
                {t("{name}, start your first circle.", { name: firstName(me.name) })}
              </h1>
              <p className="mt-5 max-w-[46ch] text-[17px] text-ink-2">
                {t("Create one and invite your people, or open an invite link someone sent you.")}
              </p>
              <div className="mt-6">
                <Seats total={5} paid={0} />
              </div>
              <LinkButton to="/circles/new" kind="hot" size="l" className="mt-6">
                {t("Create a circle")} <Icon name="arrow" />
              </LinkButton>
            </div>
          );
        }
        return (
          <div className="rise mx-auto max-w-[1240px]">
            <h1 className="display max-w-[16ch] text-[38px] md:text-[68px]">
              <Headline owed={owed} first={firstName(me.name)} />
            </h1>
            {owed && (
              <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 md:mt-9">
                <LinkButton to={`/circles/${owed.circleId}`} kind="hot" size="l">
                  {t("Pay {name}", { name: owed.circle })} <Icon name="arrow" />
                </LinkButton>
                <p className="max-w-[46ch] text-[16px] text-ink-2 leading-snug">{ownedSentence(owed, t)}</p>
                <ReadAloud text={ownedSentence(owed, t)} />
              </div>
            )}
            <DebtsBand debts={h.debts} />
            <div className="mt-10 grid grid-cols-2 gap-x-6 gap-y-6 border-ink border-y-2 py-5 md:mt-16 md:grid-cols-3 md:py-7">
              <Stat
                label={t("Saved this year")}
                value={naira(h.savedThisYearMinor)}
                note={t("Across {n} circles", { n: h.savedCircles })}
              />
              <Stat
                label={t("Your next pot")}
                value={h.nextPot ? naira(h.nextPot.amountMinor) : "₦0"}
                note={h.nextPot ? `${h.nextPot.circle}, ${dayLong(h.nextPot.date)}` : t("None coming up")}
              />
              <Stat
                label={t("Received so far")}
                value={naira(h.receivedMinor)}
                note={t("{n} pots", { n: h.receivedCount })}
              />
            </div>
            <div className="mt-10 grid gap-10 md:mt-16 lg:grid-cols-[1.7fr_1fr] lg:gap-16">
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-[22px]">{t("Your circles")}</h2>
                  <span className="flex flex-wrap gap-4">
                    <TextLink to="/goals">{t("What are you saving for?")}</TextLink>
                    <TextLink to="/circles/new">{t("Start a new one")}</TextLink>
                  </span>
                </div>
                <ul className="mt-3 border-ink border-t-2">
                  {h.circles.slice(0, 4).map((c) => {
                    const state = circleState(c, t);
                    return (
                      <li key={c.id} className="border-line border-b">
                        <Link
                          to={`/circles/${c.id}`}
                          className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 py-4"
                        >
                          <span>
                            <span className="block font-bold text-[19px] [font-stretch:112%] group-hover:text-hot">
                              {c.name}
                            </span>
                            <span className="block text-[14px] text-muted">
                              {c.cycle
                                ? t("{name} receives this cycle", { name: c.cycle.recipientName })
                                : c.status === "forming"
                                  ? t("{a} of {b} joined", { a: c.members, b: c.maxMembers })
                                  : t("Every member has received")}
                            </span>
                          </span>
                          <span className="num text-right font-bold text-[18px]">
                            {naira(c.contributionMinor)}
                            <span className="block font-normal text-[12.5px] text-muted">
                              {c.frequency === "weekly" ? t("Weekly") : t("Monthly")}
                            </span>
                          </span>
                          <span className="col-span-2 flex items-center justify-between gap-3">
                            <Seats total={seatTotal(c)} paid={paidBoxes(c)} hot={hotBox(c)} />
                            <Badge tone={state.tone}>{state.label}</Badge>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-[22px]">{t("Lately")}</h2>
                  <TextLink to="/activity">{t("Everything")}</TextLink>
                </div>
                <ul className="mt-3 border-ink border-t-2">
                  {(activity.data?.rows ?? []).slice(0, 4).map((a) => (
                    <li key={a.at + a.title} className="border-line border-b py-3">
                      <span className="block text-[14.5px] leading-snug">{activityTitle(a, t)}</span>
                      <span className="type block text-[13px] text-muted">{moment(a.at)}</span>
                    </li>
                  ))}
                  {activity.data && !activity.data.rows.length && (
                    <li className="py-3 text-[14.5px] text-muted">{t("Nothing yet.")}</li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

function activityTitle(a: ActivityDto["rows"][number], t: ReturnType<typeof useLang>["t"]) {
  if (a.kind === "paid")
    return t("{who} paid {amount} for cycle {n}", { who: a.who, amount: naira(a.amountMinor), n: a.number });
  if (a.kind === "received") return t("{amount} sent to {who}", { who: a.who, amount: naira(a.amountMinor) });
  return t("{who} joined", { who: a.who });
}

// ---------- What's coming ----------
export function Calendar() {
  const { t } = useLang();
  const rows = useQuery<{ rows: UpcomingRowDto[] }>("/me/upcoming");
  return (
    <Page title={t("What's coming")} sub={t("Every payment and every pot, in order.")}>
      <Loaded query={rows}>
        {({ rows: all }) => {
          if (!all.length)
            return (
              <p className="border-ink border-t-2 py-5 text-[15px] text-muted">
                {t("Nothing coming up. When a circle starts, its dates appear here.")}
              </p>
            );
          const months = new Map<string, UpcomingRowDto[]>();
          for (const r of all) months.set(monthName(r.date), [...(months.get(monthName(r.date)) ?? []), r]);
          return (
            <div className="grid gap-10">
              {[...months].map(([month, list]) => (
                <section key={month}>
                  <h2 className="text-[22px]">{month}</h2>
                  <ul className="mt-3 border-ink border-t-2">
                    {list.map((r) => (
                      <CalendarRow key={`${r.circleId}-${r.number}-${r.kind}`} r={r} />
                    ))}
                  </ul>
                </section>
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
    <li className={`border-line border-b ${pot ? "bg-ink text-white" : ""}`}>
      <Link
        to={`/circles/${r.circleId}`}
        className={`grid grid-cols-[60px_minmax(0,1fr)_auto] items-center gap-3 py-3 md:grid-cols-[96px_minmax(0,1fr)_auto] ${pot ? "px-3 md:px-4" : ""}`}
      >
        <span className={`display text-[34px] md:text-[52px] ${owes ? "text-hot" : ""}`}>{dayOfMonth(r.date)}</span>
        <span className="min-w-0">
          <span className="block truncate font-bold text-[17px] [font-stretch:112%]">{r.circle}</span>
          <span className={`block text-[14px] ${pot ? "text-white/85" : owes ? "text-hot" : "text-muted"}`}>
            {note}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <span className="num font-bold text-[18px]">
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
          sub={t("Everything you've paid and received.")}
          right={
            p.rows.length > 0 && (
              <Button kind="line" onClick={() => exportCsv(p.rows)}>
                <Icon name="down" size={16} />
                {t("Export")}
              </Button>
            )
          }
        >
          <Card className="mb-5 grid grid-cols-2 gap-5 border-b-2 py-5 md:grid-cols-3 md:py-7">
            <Stat label={t("Paid this year")} value={naira(p.paidThisYearMinor)} />
            <Stat label={t("Received this year")} value={naira(p.receivedThisYearMinor)} />
            <Stat
              label={t("Paid on time")}
              value={p.total ? `${Math.round((p.onTime / p.total) * 100)}%` : "–"}
              note={t("{a} of {b} payments", { a: p.onTime, b: p.total })}
            />
          </Card>
          <Card>
            {!p.rows.length ? (
              <p className="py-5 text-[15px] text-muted">{t("No payments yet.")}</p>
            ) : (
              <Scroll>
                <table className="w-full min-w-[640px] text-[14px]">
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
                        <td className={`${td} whitespace-nowrap text-ink-2`}>{moment(r.at)}</td>
                        <td className={`${td} font-medium`}>
                          <button
                            type="button"
                            className="text-left underline-offset-4 hover:underline"
                            onClick={() => setOpen(r)}
                          >
                            {r.circle}
                          </button>
                        </td>
                        <td className={`${td} text-ink-2`}>
                          {r.kind === "paid" ? t("Cycle {n} contribution", { n: r.number }) : t("You received the pot")}
                        </td>
                        <td className={td}>
                          {r.kind === "paid" ? (
                            <Badge tone={r.onTime ? "good" : "warn"}>{r.onTime ? t("Paid") : t("Paid late")}</Badge>
                          ) : (
                            <Badge tone="good">{t("Received")}</Badge>
                          )}
                        </td>
                        <td className={`${td} num text-right font-medium ${r.kind === "received" ? "text-good" : ""}`}>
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
      className="grid place-items-center overflow-y-auto bg-ink/70 p-4"
      panelClass="w-full max-w-[400px]"
    >
      <div className="torn sheet bg-white p-6">
        <div className="flex items-center justify-between">
          <span className="display text-[24px]">
            ajo<span className="text-hot">.</span>
          </span>
          <span className="type text-[13px]">
            RECEIPT Nº {shortRef(row.reference).replace(/^ajo_/, "").slice(0, 8).toUpperCase()}
          </span>
        </div>
        <div className="relative mt-6 border-ink border-y-2 py-5">
          <p className="type text-[13px] text-muted">
            {received ? t("You received the pot") : t("Cycle {n} contribution", { n: row.number })}
          </p>
          <p className="display mt-2 text-[56px]">{naira(row.amountMinor)}</p>
          <div className="absolute right-0 bottom-3">
            <Stamp size="m" r={-12} land>
              {received ? "RECEIVED" : "PAID"}
            </Stamp>
          </div>
        </div>
        <dl className="type mt-3 text-[14px]">
          {[
            [t("Circle"), row.circle],
            [t("Date"), `${moment(row.at)}, ${dayFull(row.at.slice(0, 10)).slice(-4)}`],
            [t("Through"), t("Paystack, test mode")],
            [t("Reference"), row.reference],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-line border-b border-dashed py-2">
              <dt className="text-muted">{k}</dt>
              <dd className="break-all text-right">{v}</dd>
            </div>
          ))}
        </dl>
        <ReceiptProof reference={row.reference} />
      </div>
      <div className="no-print mt-3 grid grid-cols-2 gap-2">
        <Button kind="line" className="bg-white" onClick={() => window.print()}>
          <Icon name="down" size={16} />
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
        <Button kind="ghost" size="s" onClick={markRead}>
          {t("Mark all read")}
        </Button>
      }
    >
      <Loaded query={activity}>
        {(a) => (
          <div className="grid max-w-[780px] gap-8">
            {a.needsYou.length > 0 && (
              <Card>
                <h2 className="py-3 text-[17px]">{t("Needs you")}</h2>
                <ul className="divide-y divide-line border-line border-t">
                  {a.needsYou.map((o) => {
                    const days = daysUntil(o.dueOn);
                    return (
                      <li key={o.cycleId} className="flex flex-wrap items-center gap-3.5 py-4">
                        <span className="grid size-9 shrink-0 place-items-center bg-hot-tint text-hot">
                          <Icon name="alert" size={17} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-[15px] leading-snug">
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
                          <span className="block text-[13px] text-muted">{dayLong(o.dueOn)}</span>
                        </span>
                        <LinkButton to={`/circles/${o.circleId}`} kind="hot" size="s">
                          {t("Pay now")}
                        </LinkButton>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
            <Card>
              <h2 className="py-3 text-[17px]">{t("What happened")}</h2>
              {!a.rows.length ? (
                <p className="border-line border-t py-4 text-[15px] text-muted">{t("Nothing yet.")}</p>
              ) : (
                <ul className="divide-y divide-line border-line border-t">
                  {a.rows.map((r) => {
                    const fresh = !a.seenAt || r.at > a.seenAt;
                    return (
                      <li key={r.at + r.title}>
                        <Link to={`/circles/${r.circleId}`} className="group flex items-start gap-3.5 py-4">
                          <span
                            className={`grid size-9 shrink-0 place-items-center ${r.kind === "joined" ? "bg-sunk text-ink-2" : "bg-good-tint text-good"}`}
                          >
                            <Icon
                              name={r.kind === "joined" ? "plus" : r.kind === "received" ? "ring" : "check"}
                              size={17}
                            />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className={`block text-[15px] leading-snug group-hover:text-hot ${fresh ? "font-semibold" : ""}`}
                            >
                              {activityTitle(r, t)}
                            </span>
                            <span className="block text-[13px] text-muted">
                              {r.circle} · {moment(r.at)}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>
        )}
      </Loaded>
    </Page>
  );
}
