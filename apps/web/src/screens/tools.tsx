import {
  AskEmergency,
  AskReplaceOwner,
  type BookDto,
  type CashRecordDto,
  type CircleDetailDto,
  type CircleTurnsDto,
  contributionForPot,
  type DebtDto,
  type DisputeDto,
  FileDispute,
  type GoalDto,
  type MessageDto,
  type PublicReceiptDto,
  type ReceiptDto,
  type RecordDto,
  SaveGoal,
  SendMessage,
  type StartPaymentDto,
  type StatusDto,
  paymentFeeMinor,
  type WallPostDto,
  WallPost as WallPostSchema,
} from "@ajo/shared";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import {
  dayFull,
  dayLong,
  daysUntil,
  firstName,
  koboFromText,
  moment,
  monthYear,
  naira,
  todayInLagos,
} from "../lib/format";
import { inked, useLang } from "../lib/lang";
import {
  type BookCheck,
  checkBook,
  compareWithLastSeen,
  ringCard,
  sharePicture,
  shrinkImage,
  stampSound,
  voiceFor,
  whatsAppLink,
} from "../lib/media";
import { useMe } from "../lib/session";
import { useQuery } from "../lib/use-query";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHead,
  Dialog,
  errorText,
  Failed,
  Field,
  fieldClass,
  Icon,
  LinkButton,
  Loaded,
  Loading,
  NameRing,
  Notice,
  Page,
  Paper,
  Scroll,
  Spinner,
  Stamp,
  Stat,
  td,
  th,
} from "../ui";
import { DateField, Picker } from "../ui/pickers";
import { Seal, SealedRing } from "../ui/seal";
import { Brand } from "../ui/shell";
import { check, useSubmit } from "./auth";

// ---------- How a member chooses to pay, and what it costs ----------

const METHODS = [
  ["bank_transfer", "Bank transfer"],
  ["ussd", "USSD"],
  ["card", "Card"],
] as const;
export type PayMethod = (typeof METHODS)[number][0];

export function PayMethodPicker({ value, onChange }: { value: PayMethod; onChange: (m: PayMethod) => void }) {
  const { t } = useLang();
  return (
    <fieldset>
      <legend className="font-semibold text-[14px]">{t("How you'll pay")}</legend>
      <div className="mt-1.5 grid grid-cols-3 gap-1 bg-sunk p-1">
        {METHODS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={value === id}
            onClick={() => onChange(id)}
            className={`min-h-11 px-1 text-[13.5px] ${value === id ? "bg-ink font-semibold text-white" : "text-ink-2"}`}
          >
            {t(label)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Every kobo of the fee, before anyone pays. Nothing is added later. */
export function FeeLines({ amountMinor }: { amountMinor: number }) {
  const { t } = useLang();
  const fee = paymentFeeMinor(amountMinor);
  return (
    <dl className="type mt-3 text-[14px]">
      <div className="flex justify-between gap-4 py-1.5">
        <dt className="text-muted">{t("Goes to the circle")}</dt>
        <dd>{naira(amountMinor)}</dd>
      </div>
      <div className="flex justify-between gap-4 py-1.5">
        <dt className="text-muted">{t("Payment fee")}</dt>
        <dd>{naira(fee)}</dd>
      </div>
      <div className="flex justify-between gap-4 border-ink border-t-2 py-1.5 font-bold">
        <dt>{t("You pay in all")}</dt>
        <dd>{naira(amountMinor + fee)}</dd>
      </div>
    </dl>
  );
}

// ---------- If someone stops paying ----------

const HOW: Record<string, string> = {
  holdback: "Covered from what was held back",
  paid_late: "Paid late",
  from_pot: "Taken from their own pot",
  own_pot: "It was their own pot",
  holdback_end: "Paid from what was held back",
};

export function ProtectionPanel({
  d,
  onPay,
}: { d: CircleDetailDto; onPay: (cycleId: string, amount: number) => void }) {
  const { t } = useLang();
  const p = d.protection;
  const mine = p.missed.filter((m) => m.isMe && m.status === "open");
  const c = d.circle;
  return (
    <div className="grid gap-6">
      {mine.map((m) => (
        <div key={m.id} role="alert" className="border-hot border-t-4 pt-4">
          <h2 className="display text-[28px] md:text-[38px]">
            {inked(t("You owe *{amount}* from cycle {n}.", { amount: naira(m.owedMinor), n: m.number }))}
          </h2>
          <p className="mt-2 max-w-[52ch] text-[15px] text-ink-2">
            {t("It goes straight to {name}, who was short. Until it's paid, you can't join or start another circle.", {
              name: m.creditorName,
            })}
          </p>
          <Button kind="hot" size="l" className="mt-4" onClick={() => onPay(m.cycleId, m.owedMinor)}>
            {t("Pay {amount}", { amount: naira(m.owedMinor) })}
          </Button>
        </div>
      ))}
      {p.heldFromMeMinor > 0 && (
        <div className="border-ink border-t-2 pt-4">
          <p className="tiny-caps text-muted">{t("Held back from your pot")}</p>
          <p className="display mt-1 text-[34px]">{naira(p.heldFromMeMinor)}</p>
          <p className="mt-1 max-w-[52ch] text-[14px] text-ink-2">
            {t("It comes home to your bank as you finish paying. It only protects the people still to collect.")}
          </p>
        </div>
      )}
      {p.comingToMe.length > 0 && (
        <div className="border-ink border-t-2 pt-3">
          <h3 className="text-[15px]">{t("Other money coming to you")}</h3>
          <ul className="mt-1 divide-y divide-line">
            {p.comingToMe.map((o) => (
              <li key={o.id} className="flex items-baseline justify-between gap-3 py-2 text-[14px]">
                <span>{o.reason === "makeup" ? t("Money you were short") : t("Your held-back money")}</span>
                <span className="num font-medium">
                  {naira(o.amountMinor)}{" "}
                  <Badge tone={o.status === "sent" ? "good" : "none"}>
                    {o.status === "sent" ? t("Sent") : t("On its way")}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.missed.length > 0 && (
        <div className="border-ink border-t-2 pt-3">
          <h3 className="text-[15px]">{t("Missed payments in this circle")}</h3>
          <Scroll>
            <table className="ledger mt-1 w-full min-w-[520px] text-[14px]">
              <thead>
                <tr className="border-line border-b">
                  <th className={th}>{t("Member")}</th>
                  <th className={th}>{t("Cycle")}</th>
                  <th className={`${th} text-right`}>{t("Still owed")}</th>
                  <th className={th}>{t("What happened")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {p.missed.map((m) => (
                  <tr key={m.id}>
                    <td className={td} data-c="lead">
                      {m.name}
                    </td>
                    <td className={`${td} num`} data-c="sub" data-label={t("Cycle")}>
                      {m.number}
                    </td>
                    <td className={`${td} num text-right`} data-c="end">
                      {m.owedMinor ? naira(m.owedMinor) : "-"}
                    </td>
                    <td className={`${td} text-ink-2`} data-c="sub">
                      {m.how ? t(HOW[m.how] ?? m.how) : t("Owes {name}", { name: m.creditorName })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        </div>
      )}
      <details className="border-line border-t pt-3 text-[14px]">
        <summary className="cursor-pointer font-semibold">{t("What happens if someone stops paying?")}</summary>
        <ol className="mt-2 grid list-decimal gap-1.5 pl-5 text-ink-2">
          <li>{t("Everyone gets {n} days of grace after the due date.", { n: c.graceDays })}</li>
          {c.holdbackPct > 0 && (
            <li>
              {t("{pct}% of an early pot waits behind until that person has finished paying, then it comes home.", {
                pct: c.holdbackPct,
              })}
            </li>
          )}
          <li>
            {t("If they stop, that money covers them first. Anything more is a debt to the person who was short.")}
          </li>
          <li>{t("The pot goes out with what is really there, so nobody waits for ever.")}</li>
          <li>{t("Someone who hasn't collected moves to the back, and the debt comes out of their pot first.")}</li>
        </ol>
      </details>
    </div>
  );
}

// ---------- The sealed book (F5) ----------

const short = (hash: string) => `${hash.slice(0, 8)}…${hash.slice(-6)}`;

export function BookTab({ id }: { id: string }) {
  const { t } = useLang();
  const book = useQuery<BookDto>(`/circles/${id}/book`);
  const [result, setResult] = useState<BookCheck | null>(null);
  const [rewound, setRewound] = useState<ReturnType<typeof compareWithLastSeen> | null>(null);
  const [tamper, setTamper] = useState<BookCheck | null>(null);
  const data = book.data;
  useEffect(() => {
    if (!data) return;
    void checkBook(data).then(setResult);
    setRewound(compareWithLastSeen(id, data));
  }, [data, id]);
  const tryTampering = () => {
    if (!data?.lines.length) return;
    const pick = Math.floor(data.lines.length / 2);
    const lines = data.lines.map((l, i) =>
      i === pick ? { ...l, canon: l.canon.replace(/"pool":-?\d+/, '"pool":99900') } : l,
    );
    void checkBook({ genesis: data.genesis, lines }).then(setTamper);
  };
  return (
    <Loaded query={book}>
      {(b) => {
        const sound = result?.ok && rewound?.same;
        return (
          <div className="grid gap-5">
            <Card className="py-5 md:py-7">
              <div className="flex flex-wrap items-center gap-5">
                {result ? (
                  <Stamp size="l" r={-5} land>
                    {sound ? t("SEALED") : t("BROKEN")}
                  </Stamp>
                ) : (
                  <Spinner />
                )}
                <div className="min-w-0 flex-1 basis-[280px]">
                  <h2 className="display text-[26px] md:text-[34px]">
                    {!result
                      ? t("Checking every line, here on your device")
                      : sound
                        ? t("Your phone checked all {n} lines. Nothing has been changed.", { n: result.lines })
                        : t("This book doesn't add up. Tell Ajo now, and keep this page.")}
                  </h2>
                  <p className="mt-2 max-w-[60ch] text-[14px] text-ink-2">
                    {t(
                      "Each line is locked to the one before it. Change one figure and every line after it stops matching. Your browser did this check itself, so you don't have to take Ajo's word for it.",
                    )}
                  </p>
                  {result?.brokenAt && (
                    <p className="mt-2 font-bold text-[14px] text-hot">
                      {t("It breaks at line {n}.", { n: result.brokenAt })}
                    </p>
                  )}
                  {rewound && !rewound.same && (
                    <p className="mt-2 font-bold text-[14px] text-hot">
                      {t("Line {n} no longer reads as it did when this phone last saw it.", {
                        n: rewound.seen?.seq ?? 0,
                      })}
                    </p>
                  )}
                </div>
              </div>
              {b.tip && (
                <p className="type mt-4 break-all text-[13px] text-muted">
                  {t("Today's seal")}: {b.tip}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button kind="line" size="s" onClick={tryTampering} disabled={!b.lines.length}>
                  {t("See what tampering looks like")}
                </Button>
                {tamper && (
                  <p role="status" className="text-[14px] text-hot">
                    {t("We changed one figure in a copy on your phone. The check caught it at line {n}.", {
                      n: tamper.brokenAt ?? 0,
                    })}
                  </p>
                )}
              </div>
            </Card>
            <Card>
              <CardHead title={t("Every sealed line")} sub={t("Oldest first.")} />
              {!b.lines.length ? (
                <p className="py-5 text-[15px] text-muted">
                  {t("Nothing yet. The first payment will be the first line.")}
                </p>
              ) : (
                <Scroll>
                  <table className="ledger w-full min-w-[680px] text-[13.5px]">
                    <thead>
                      <tr className="border-line border-b">
                        <th className={th}>{t("Line")}</th>
                        <th className={th}>{t("Date")}</th>
                        <th className={th}>{t("Description")}</th>
                        <th className={`${th} text-right`}>{t("Amount")}</th>
                        <th className={th}>{t("Seal")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {b.lines.map((l) => {
                        const c = JSON.parse(l.canon) as { at: string; memo: string; pool: number };
                        return (
                          <tr key={l.seq}>
                            <td className={`${td} num`} data-c="sub" data-label={t("Line")}>
                              {l.seq}
                            </td>
                            <td className={`${td} whitespace-nowrap text-ink-2`} data-c="sub">
                              {moment(c.at)}
                            </td>
                            <td className={td} data-c="lead">
                              {c.memo}
                            </td>
                            <td className={`${td} num text-right ${c.pool > 0 ? "text-good" : ""}`} data-c="end">
                              {c.pool === 0 ? "-" : `${c.pool > 0 ? "+" : "−"}${naira(Math.abs(c.pool))}`}
                            </td>
                            <td className={`${td} font-mono text-[12.5px] text-muted`} title={l.hash} data-c="sub">
                              {short(l.hash)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </Scroll>
              )}
            </Card>
          </div>
        );
      }}
    </Loaded>
  );
}

// ---------- Turns: swap, emergency, and who runs the circle (F3, F4, F15) ----------

function MemberSelect({
  label,
  value,
  onChange,
  people,
}: { label: string; value: string; onChange: (v: string) => void; people: { userId: string; name: string }[] }) {
  const { t } = useLang();
  return (
    <Picker
      label={label}
      value={value}
      onChange={onChange}
      placeholder={t("Choose a member")}
      options={people.map((p) => ({ value: p.userId, label: p.name }))}
    />
  );
}

const SWAP_WORD: Record<string, string> = {
  asked: "Waiting for an answer",
  agreed: "Agreed",
  declined: "Declined",
  cancelled: "Taken back",
  expired: "Ran out of time",
};
const VOTE_WORD: Record<string, string> = {
  open: "Voting now",
  passed: "Passed",
  failed: "Didn't pass",
  expired: "Ran out of time",
};

export function TurnsTab({ d, id, reload }: { d: CircleDetailDto; id: string; reload: () => Promise<void> }) {
  const { t } = useLang();
  const turns = useQuery<CircleTurnsDto>(`/circles/${id}/turns`);
  const [swapWith, setSwapWith] = useState("");
  const [swapWhy, setSwapWhy] = useState("");
  const [why, setWhy] = useState("");
  const [newOwner, setNewOwner] = useState("");
  const [ownerWhy, setOwnerWhy] = useState("");
  const [handTo, setHandTo] = useState("");
  const f = useSubmit();
  const others = d.members.filter((m) => !m.isMe);
  const stillToCollect = d.members.filter((m) => !m.receivedAt && !m.isMe);
  const iHaveCollected = d.members.some((m) => m.isMe && m.receivedAt);
  const act = (path: string, body?: unknown, then?: () => void) =>
    void f.run(async () => {
      await api.post(path, body);
      then?.();
      await Promise.all([turns.reload(), reload()]);
    });
  return (
    <Loaded query={turns}>
      {(v) => {
        const open = v.votes.find((x) => x.status === "open");
        return (
          <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6 [&>[role=alert]]:lg:col-span-2">
            {f.error && <Notice tone="hot">{f.error}</Notice>}

            {open && v.openVote && (
              <Card className="py-5">
                <p className="tiny-caps text-hot">{t("Voting now")}</p>
                <h2 className="display mt-2 text-[28px] md:text-[38px]">
                  {open.kind === "emergency_turn"
                    ? t("{name} asks to go next.", { name: open.subjectName })
                    : t("{name} proposed as the new owner.", { name: open.subjectName })}
                </h2>
                <p className="mt-2 text-[15px] text-ink-2">"{open.reason}"</p>
                <p className="type mt-2 text-[14px] text-muted">
                  {t("{yes} yes, {no} no, out of {all}. Closes {date}.", {
                    yes: open.yes,
                    no: open.no,
                    all: open.eligible,
                    date: moment(open.expiresAt),
                  })}
                </p>
                {v.openVote.canVote && v.openVote.myBallot === null && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button kind="ink" disabled={f.busy} onClick={() => act(`/votes/${open.id}/ballot`, { yes: true })}>
                      {t("Vote yes")}
                    </Button>
                    <Button
                      kind="line"
                      disabled={f.busy}
                      onClick={() => act(`/votes/${open.id}/ballot`, { yes: false })}
                    >
                      {t("Vote no")}
                    </Button>
                  </div>
                )}
                {v.openVote.myBallot !== null && (
                  <p className="mt-3 text-[14px] font-medium">
                    {v.openVote.myBallot ? t("You voted yes.") : t("You voted no.")}
                  </p>
                )}
              </Card>
            )}

            {v.handover?.forMe && (
              <Card className="py-5">
                <h2 className="text-[20px]">
                  {t("{name} wants you to run this circle.", { name: d.circle.ownerName })}
                </h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    kind="ink"
                    disabled={f.busy}
                    onClick={() => act(`/circles/${id}/handover/decide`, { yes: true })}
                  >
                    {t("Accept")}
                  </Button>
                  <Button
                    kind="line"
                    disabled={f.busy}
                    onClick={() => act(`/circles/${id}/handover/decide`, { yes: false })}
                  >
                    {t("Decline")}
                  </Button>
                </div>
              </Card>
            )}

            <Card>
              <CardHead
                title={t("Swap turns")}
                sub={t("Both of you agree, and everyone is told. No money changes hands.")}
              />
              <ul className="divide-y divide-line">
                {v.swaps.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-[14px]">
                    <span className="min-w-0 flex-1 basis-[240px]">
                      <b>{s.fromName}</b> {t("and")} <b>{s.toName}</b>
                      {s.reason && <span className="block text-[13.5px] text-ink-2">"{s.reason}"</span>}
                      <span className="type block text-[13px] text-muted">{moment(s.at)}</span>
                    </span>
                    {s.forMe ? (
                      <span className="flex gap-2">
                        <Button
                          kind="ink"
                          size="s"
                          disabled={f.busy}
                          onClick={() => act(`/swaps/${s.id}/decide`, { yes: true })}
                        >
                          {t("Agree")}
                        </Button>
                        <Button
                          kind="line"
                          size="s"
                          disabled={f.busy}
                          onClick={() => act(`/swaps/${s.id}/decide`, { yes: false })}
                        >
                          {t("Decline")}
                        </Button>
                      </span>
                    ) : s.fromMe ? (
                      <Button
                        kind="line"
                        size="s"
                        disabled={f.busy}
                        onClick={() => act(`/swaps/${s.id}/decide`, { yes: false })}
                      >
                        {t("Take it back")}
                      </Button>
                    ) : (
                      <Badge tone={s.status === "agreed" ? "good" : "none"}>{t(SWAP_WORD[s.status] ?? s.status)}</Badge>
                    )}
                  </li>
                ))}
              </ul>
              {d.circle.status === "running" && !iHaveCollected && (
                <form
                  className="mt-3 grid gap-3 sm:grid-cols-2"
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!swapWith) return f.setError(t("Choose a member"));
                    act(`/circles/${id}/swaps`, { toUserId: swapWith, reason: swapWhy.trim() || undefined }, () => {
                      setSwapWith("");
                      setSwapWhy("");
                    });
                  }}
                >
                  <MemberSelect
                    label={t("Swap with")}
                    value={swapWith}
                    onChange={setSwapWith}
                    people={stillToCollect}
                  />
                  <Field
                    label={t("Why (they'll see this)")}
                    value={swapWhy}
                    maxLength={300}
                    onChange={(e) => setSwapWhy(e.target.value)}
                  />
                  <div>
                    <Button kind="ink" type="submit" disabled={f.busy}>
                      {t("Ask to swap")}
                    </Button>
                  </div>
                </form>
              )}
            </Card>

            {d.circle.status === "running" && !iHaveCollected && !open && (
              <Card className="pb-2">
                <CardHead
                  title={t("Need your turn sooner?")}
                  sub={t("Over half the circle must agree within 3 days.")}
                />
                <form
                  className="mt-3 grid gap-3"
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    const c = check(AskEmergency, { reason: why });
                    if (!c.ok) return f.invalid(c.fields);
                    act(`/circles/${id}/votes/emergency`, c.data, () => setWhy(""));
                  }}
                >
                  <Field
                    label={t("Tell the circle why")}
                    value={why}
                    onChange={(e) => setWhy(e.target.value)}
                    error={f.fields.reason}
                  />
                  <div>
                    <Button kind="line" type="submit" disabled={f.busy}>
                      {t("Ask the circle")}
                    </Button>
                  </div>
                </form>
              </Card>
            )}

            {v.votes.filter((x) => x.status !== "open").length > 0 && (
              <Card>
                <CardHead title={t("Past votes")} />
                <ul className="divide-y divide-line">
                  {v.votes
                    .filter((x) => x.status !== "open")
                    .map((x) => (
                      <li key={x.id} className="flex flex-wrap items-baseline justify-between gap-3 py-2.5 text-[14px]">
                        <span>
                          {x.kind === "emergency_turn" ? t("Emergency turn") : t("New owner")}: <b>{x.subjectName}</b>
                        </span>
                        <span className="type text-[13px] text-muted">
                          {t(VOTE_WORD[x.status] ?? x.status)} · {x.yes}/{x.no}
                        </span>
                      </li>
                    ))}
                </ul>
              </Card>
            )}

            <Card>
              <CardHead title={t("Who runs this circle")} sub={t("Owner: {name}", { name: d.circle.ownerName })} />
              {d.circle.isOwner ? (
                <div className="mt-3 grid gap-5">
                  <ul className="divide-y divide-line">
                    {others.map((m) => {
                      const co = v.coOwnerIds.includes(m.userId);
                      return (
                        <li key={m.userId} className="flex items-center justify-between gap-3 py-2 text-[14px]">
                          <span>
                            {m.name} {co && <Badge tone="good">{t("Co-owner")}</Badge>}
                          </span>
                          <Button
                            kind="line"
                            size="s"
                            disabled={f.busy}
                            onClick={() =>
                              void f.run(async () => {
                                await api.put(`/circles/${id}/co-owner`, { userId: m.userId, on: !co });
                                await Promise.all([turns.reload(), reload()]);
                              })
                            }
                          >
                            {co ? t("Remove co-owner") : t("Make co-owner")}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                  {v.handover ? (
                    <p className="text-[14px]">
                      {t("You offered this circle to {name}.", { name: v.handover.toName })}{" "}
                      <button
                        type="button"
                        className="font-semibold underline underline-offset-4"
                        onClick={() => act(`/circles/${id}/handover/decide`, { yes: false })}
                      >
                        {t("Take it back")}
                      </button>
                    </p>
                  ) : (
                    <form
                      className="grid gap-3"
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!handTo) return f.setError(t("Choose a member"));
                        act(`/circles/${id}/handover`, { userId: handTo }, () => setHandTo(""));
                      }}
                    >
                      <MemberSelect
                        label={t("Hand this circle to")}
                        value={handTo}
                        onChange={setHandTo}
                        people={others}
                      />
                      <div>
                        <Button kind="line" type="submit" disabled={f.busy}>
                          {t("Offer it")}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                !open && (
                  <form
                    className="mt-3 grid gap-3"
                    noValidate
                    onSubmit={(e) => {
                      e.preventDefault();
                      const c = check(AskReplaceOwner, { newOwnerId: newOwner, reason: ownerWhy });
                      if (!c.ok) return f.invalid(c.fields);
                      act(`/circles/${id}/votes/replace-owner`, c.data, () => {
                        setNewOwner("");
                        setOwnerWhy("");
                      });
                    }}
                  >
                    <p className="text-[14px] text-ink-2">
                      {t(
                        "If the owner has gone quiet, two thirds of the circle can vote in someone else. The money rules don't change.",
                      )}
                    </p>
                    <MemberSelect
                      label={t("New owner")}
                      value={newOwner}
                      onChange={setNewOwner}
                      people={d.members.filter((m) => m.userId !== d.circle.ownerId)}
                    />
                    <Field
                      label={t("Tell the circle why")}
                      value={ownerWhy}
                      onChange={(e) => setOwnerWhy(e.target.value)}
                      error={f.fields.reason}
                    />
                    <div>
                      <Button kind="line" type="submit" disabled={f.busy}>
                        {t("Start the vote")}
                      </Button>
                    </div>
                  </form>
                )
              )}
            </Card>
          </div>
        );
      }}
    </Loaded>
  );
}

// ---------- A pot on its way, with nowhere to land ----------

/** Asked when it's near, not on the first day: a person's bank details are the last thing they should have to give. */
export function PotBand({
  circle,
  date,
  potMinor,
  moneyMode,
}: { circle: string; date: string; potMinor: number; moneyMode: string }) {
  const { t } = useLang();
  const me = useMe();
  const days = daysUntil(date);
  if (me.payoutAccount || moneyMode === "cash" || days > 21) return null;
  return (
    <div className="paper mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 md:px-6">
      <span className="grid size-10 shrink-0 place-items-center bg-warn-tint text-warn">
        <Icon name="bank" />
      </span>
      <span className="min-w-0 flex-1 basis-[240px]">
        <span className="block font-bold text-[16px] [font-stretch:112%]">{t("Where should your pot land?")}</span>
        <span className="block text-[14px] text-muted">
          {t("{amount} from {circle} is yours on {date}.", {
            amount: naira(potMinor),
            circle,
            date: dayLong(date),
          })}
        </span>
      </span>
      <LinkButton to="/settings?tab=Payout+account" kind="hot" size="s">
        {t("Add my bank account")}
      </LinkButton>
    </div>
  );
}

// ---------- The wall, and a private word with the owner ----------

function Wall({ id }: { id: string }) {
  const { t } = useLang();
  const wall = useQuery<{ posts: WallPostDto[] }>(`/circles/${id}/wall`);
  const [body, setBody] = useState("");
  const f = useSubmit();
  const post = (e: FormEvent) => {
    e.preventDefault();
    const v = check(WallPostSchema, { body });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post(`/circles/${id}/wall`, v.data);
      setBody("");
      await wall.reload();
    });
  };
  const remove = (postId: string) =>
    void f.run(async () => {
      await api.post(`/circles/${id}/wall/${postId}/remove`);
      await wall.reload();
    });
  return (
    <Paper
      title={t("The wall")}
      right={<span className="text-[14px] text-muted">{t("Everyone in the circle sees this.")}</span>}
    >
      <form className="border-line border-b px-4 py-4 md:px-6" onSubmit={post} noValidate>
        <label htmlFor="wall-post" className="font-semibold text-[14px]">
          {t("Write to everyone")}
        </label>
        <textarea
          id="wall-post"
          value={body}
          maxLength={1000}
          rows={2}
          onChange={(e) => setBody(e.target.value)}
          aria-invalid={!!f.fields.body || undefined}
          placeholder={t("Say something to the circle")}
          className={`${fieldClass} min-h-[76px] resize-y py-3 text-[16px]`}
        />
        {f.fields.body && <p className="mt-1.5 text-[13.5px] text-hot">{f.fields.body}</p>}
        {f.error && <Notice tone="hot">{f.error}</Notice>}
        <Button kind="ink" type="submit" className="mt-2" disabled={f.busy}>
          {t("Post")}
        </Button>
      </form>
      <Loaded query={wall}>
        {({ posts }) =>
          !posts.length ? (
            <p className="px-4 py-6 text-[15px] text-muted md:px-6">{t("Nothing yet. Say hello.")}</p>
          ) : (
            <ul>
              {posts.map((p) => (
                <li key={p.id} className="flex gap-3 border-line border-b px-4 py-4 last:border-b-0 md:px-6">
                  <Avatar name={p.fromName} photoOf={p.hasPhoto ? p.fromId : null} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-[14px]">
                      <b className="font-semibold">{p.mine ? t("You") : p.fromName}</b>
                      <span className="text-[13px] text-muted">{moment(p.at)}</span>
                      {p.canRemove && (
                        <button
                          type="button"
                          onClick={() => remove(p.id)}
                          disabled={f.busy}
                          className="ml-auto text-[13px] text-muted underline underline-offset-2 hover:text-hot"
                        >
                          {t("Remove")}
                        </button>
                      )}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-[16px]">{p.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </Paper>
  );
}

export function MessagesTab({ d, id }: { d: CircleDetailDto; id: string }) {
  const { t } = useLang();
  const messages = useQuery<{ messages: MessageDto[] }>(`/circles/${id}/messages`);
  const [body, setBody] = useState("");
  const [to, setTo] = useState("");
  const f = useSubmit();
  const isOwner = d.circle.isOwner;
  const send = (e: FormEvent) => {
    e.preventDefault();
    const v = check(SendMessage, { body, toUserId: isOwner ? to || undefined : undefined });
    if (!v.ok) return f.invalid(v.fields);
    if (isOwner && !to) return f.setError(t("Choose a member"));
    void f.run(async () => {
      await api.post(`/circles/${id}/messages`, v.data);
      setBody("");
      await messages.reload();
    });
  };
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1.5fr_1fr] lg:gap-6">
      <Wall id={id} />
      <div className="grid gap-5 lg:gap-6">
        <Card>
          <CardHead
            title={isOwner ? t("Messages from your members") : t("Message the owner")}
            sub={
              isOwner ? t("Each conversation is private.") : t("Only {name} sees this.", { name: d.circle.ownerName })
            }
          />
          <Loaded query={messages}>
            {({ messages: rows }) =>
              !rows.length ? (
                <p className="py-5 text-[15px] text-muted">{t("Nothing yet.")}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {rows.map((m) => (
                    <li key={m.id} className="py-3">
                      <p className="type text-[13px] text-muted">
                        {m.mine ? t("You to {name}", { name: m.toName }) : m.fromName} · {moment(m.at)}
                      </p>
                      <p className="mt-0.5 whitespace-pre-wrap text-[15px]">{m.body}</p>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
        <form className="paper grid gap-3 p-4 md:p-6" onSubmit={send} noValidate>
          {isOwner && (
            <MemberSelect label={t("Write to")} value={to} onChange={setTo} people={d.members.filter((m) => !m.isMe)} />
          )}
          <Field
            label={t("Your message")}
            value={body}
            maxLength={1000}
            onChange={(e) => setBody(e.target.value)}
            error={f.fields.body}
          />
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div>
            <Button kind="ink" type="submit" disabled={f.busy}>
              {t("Send")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------- Cash circles (F12) ----------

export function CashTab({ d, id, reload }: { d: CircleDetailDto; id: string; reload: () => Promise<void> }) {
  const { t } = useLang();
  const me = useMe();
  const records = useQuery<{ records: CashRecordDto[] }>(`/circles/${id}/cash`);
  const f = useSubmit();
  const manage = d.circle.canManage;
  const cur = d.current;
  const after = async () => {
    await Promise.all([records.reload(), reload()]);
  };
  const record = (userId: string) =>
    void f.run(async () => {
      await api.post(`/circles/${id}/cash/contribution`, { userId });
      await after();
    });
  const answer = (rid: string, yes: boolean) =>
    void f.run(async () => {
      await api.post(`/cash/${rid}/decide`, { yes });
      await after();
    });
  const KIND: Record<string, string> = {
    contribution: "Paid in cash",
    pot: "Pot handed over",
    makeup: "Owed money handed over",
  };
  const STATE: Record<string, string> = { waiting: "Waiting for an answer", confirmed: "Confirmed", denied: "Said no" };
  const unpaid = d.members.filter((m) => m.status !== "paid");
  return (
    <div className="grid gap-5 lg:gap-6">
      <p className="max-w-[60ch] text-[15px] text-ink-2">
        {t(
          "Ajo never holds this cash. It keeps the record, and nothing goes in the book until the other person says it happened.",
        )}
      </p>
      {f.error && <Notice tone="hot">{f.error}</Notice>}
      <Loaded query={records}>
        {({ records: rows }) => {
          const forMe = rows.filter((r) => r.canAnswer);
          return (
            <>
              {forMe.map((r) => (
                <Card key={r.id} className="py-4">
                  <h2 className="text-[19px]">{t("Did this happen?")}</h2>
                  <p className="mt-1 text-[15px]">
                    {t(KIND[r.kind] ?? r.kind)}: <b className="num">{naira(r.amountMinor)}</b>, {r.userName}.{" "}
                    {t("Recorded by {name}.", { name: r.recordedByName })}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button kind="ink" disabled={f.busy} onClick={() => answer(r.id, true)}>
                      {t("Yes, it happened")}
                    </Button>
                    <Button kind="line" disabled={f.busy} onClick={() => answer(r.id, false)}>
                      {t("No, it didn't")}
                    </Button>
                  </div>
                </Card>
              ))}
              {cur && (
                <Card>
                  <CardHead
                    title={t("Cycle {n}: who has handed in cash", { n: cur.number })}
                    sub={t("{a} of {b}", { a: cur.paidCount, b: cur.memberCount })}
                  />
                  <ul className="divide-y divide-line">
                    {d.members.map((m) => (
                      <li key={m.userId} className="flex items-center justify-between gap-3 py-2.5 text-[15px]">
                        <span>
                          {m.name} {m.isMe && <span className="text-muted">({t("you")})</span>}
                        </span>
                        {m.status === "paid" ? (
                          <Stamp>PAID</Stamp>
                        ) : (manage || m.userId === me.id) &&
                          !rows.some(
                            (r) => r.status === "waiting" && r.kind === "contribution" && r.userName === m.name,
                          ) ? (
                          <Button kind="line" size="s" disabled={f.busy} onClick={() => record(m.userId)}>
                            {m.userId === me.id ? t("I gave my cash") : t("Got their cash")}
                          </Button>
                        ) : (
                          <Badge>{t("Waiting")}</Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                  {manage && unpaid.length === 0 && cur.status === "open" && (
                    <Button
                      kind="hot"
                      size="l"
                      className="mt-4"
                      disabled={f.busy}
                      onClick={() =>
                        void f.run(async () => {
                          await api.post(`/circles/${id}/cash/pot`);
                          await after();
                        })
                      }
                    >
                      {t("I handed the pot to {name}", { name: firstName(cur.recipientName) })}
                    </Button>
                  )}
                </Card>
              )}
              <Card>
                <CardHead title={t("The cash record")} />
                {!rows.length ? (
                  <p className="py-5 text-[15px] text-muted">{t("Nothing yet.")}</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {rows.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-3 py-2.5 text-[14px]">
                        <span>
                          {t(KIND[r.kind] ?? r.kind)}, {r.userName}
                          <span className="type block text-[13px] text-muted">
                            {t("Cycle {n}", { n: r.number })} · {moment(r.at)}
                          </span>
                        </span>
                        <span className="num font-medium">
                          {naira(r.amountMinor)}{" "}
                          <Badge tone={r.status === "confirmed" ? "good" : r.status === "denied" ? "hot" : "none"}>
                            {t(STATE[r.status] ?? r.status)}
                          </Badge>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

// ---------- I paid but it doesn't show (F8) ----------

export function DisputesTab({ d, id }: { d: CircleDetailDto; id: string }) {
  const { t } = useLang();
  const list = useQuery<{ disputes: DisputeDto[] }>(`/circles/${id}/disputes`);
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState("");
  const [proof, setProof] = useState<string | null>(null);
  const [proofError, setProofError] = useState("");
  const f = useSubmit();
  const unpaid = d.current && d.current.myStatus !== "paid" ? d.current : null;
  const pick = async (file: File | undefined) => {
    setProofError("");
    setProof(null);
    if (!file) return;
    try {
      setProof(await shrinkImage(file, 1200, 280_000));
    } catch {
      setProofError(t("We couldn't read that picture. Try a screenshot."));
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!unpaid) return;
    const v = check(FileDispute, {
      reference: reference.trim() || undefined,
      message,
      proofBase64: proof ?? undefined,
    });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post(`/cycles/${unpaid.id}/disputes`, v.data);
      setReference("");
      setMessage("");
      setProof(null);
      await list.reload();
    });
  };
  const WORD: Record<string, [string, "good" | "hot" | "none"]> = {
    open: ["Being checked", "none"],
    found: ["Found", "good"],
    not_found: ["Not found", "hot"],
  };
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
      <Loaded query={list}>
        {({ disputes }) => (
          <Card>
            <CardHead
              title={t("Paid, but it doesn't show?")}
              sub={t("We check with Paystack, and you see every step.")}
            />
            {!disputes.length ? (
              <p className="py-5 text-[15px] text-muted">{t("Nothing open. That's how it should be.")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {disputes.map((x) => {
                  const word = WORD[x.status]!;
                  return (
                    <li key={x.id} className="py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-3">
                        <span className="font-semibold text-[15px]">
                          {t("Cycle {n}", { n: x.number })}
                          {!x.isMine && `, ${x.name}`}
                        </span>
                        <Badge tone={word[1]}>{t(word[0])}</Badge>
                      </div>
                      {x.status === "open" && (
                        <p className="type mt-1 text-[13px] text-muted">
                          {t("Answer by {date}", { date: moment(x.answerBy) })}
                        </p>
                      )}
                      {x.isMine && (
                        <ol className="mt-2 grid gap-1.5 border-ink border-l-2 pl-3 text-[14px]">
                          {x.events.map((ev, i) => (
                            <li key={i}>
                              <span className="type block text-[12.5px] text-muted">{moment(ev.at)}</span>
                              {t(ev.what)}
                            </li>
                          ))}
                        </ol>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}
      </Loaded>
      {unpaid ? (
        <form className="paper grid gap-4 p-4 md:p-6" onSubmit={submit} noValidate>
          <h2 className="text-[19px]">{t("Tell us what happened")}</h2>
          <p className="text-[14px] text-ink-2">
            {t("While we check, nobody can mark this payment as missed. We answer within 48 hours.")}
          </p>
          <Field
            label={t("Payment reference, if you have it")}
            placeholder="ajo_8f2c41"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            error={f.fields.reference}
          />
          <Field
            label={t("What happened?")}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            error={f.fields.message}
          />
          <div>
            <label htmlFor="proof" className="font-semibold text-[14px] text-ink">
              {t("A screenshot, if you have one")}
            </label>
            <input
              id="proof"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void pick(e.target.files?.[0])}
              className="mt-1.5 block w-full text-[14px] text-muted file:mr-3 file:min-h-11 file:cursor-pointer file:border-2 file:border-ink file:bg-white file:px-4 file:font-semibold file:text-[14px] file:text-ink"
            />
            {proofError && <p className="mt-1 text-[13px] text-hot">{proofError}</p>}
            {proof && <p className="mt-1 text-[13px] text-good">{t("Picture ready.")}</p>}
          </div>
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div>
            <Button kind="ink" type="submit" disabled={f.busy}>
              {t("Send it")}
            </Button>
          </div>
        </form>
      ) : (
        <p className="paper p-4 text-[14px] text-muted md:p-6">
          {t("You've paid this cycle, so there's nothing to report.")}
        </p>
      )}
    </div>
  );
}

// ---------- Paying a debt from any screen ----------

export function PayDebtSheet({
  circleName,
  cycleId,
  amountMinor,
  onClose,
}: { circleName: string; cycleId: string; amountMinor: number; onClose: () => void }) {
  const { t } = useLang();
  const key = useRef(crypto.randomUUID());
  const [method, setMethod] = useState<PayMethod>("bank_transfer");
  const f = useSubmit();
  const go = () =>
    void f.run(async () => {
      const r = await api.post<StartPaymentDto>(
        `/cycles/${cycleId}/contributions`,
        { method },
        { "idempotency-key": key.current },
      );
      window.location.assign(r.authorizationUrl);
      await new Promise(() => {});
    });
  return createPortal(
    <Dialog
      label={t("Pay what you owe")}
      onClose={onClose}
      className="flex items-end justify-end bg-ink/60 md:items-stretch"
      panelClass="sheet flex max-h-[92svh] w-full flex-col overflow-y-auto bg-white md:max-h-none md:w-[460px]"
    >
      <div className="cover torn relative shrink-0 overflow-hidden px-5 pt-4 md:px-7 md:pt-6">
        <Seal
          seed={circleName}
          fine
          className="pointer-events-none absolute -top-16 -right-28 w-[340px] max-w-none opacity-20"
        />
        <div className="relative flex items-center justify-between gap-3">
          <h2 className="text-[17px]">{t("Pay what you owe")}</h2>
          <button
            type="button"
            aria-label={t("Close")}
            onClick={onClose}
            className="-mr-2 grid size-11 place-items-center hover:bg-white/10"
          >
            <Icon name="x" />
          </button>
        </div>
        <p className="tiny-caps relative mt-6 text-muted md:mt-8">{circleName}</p>
        <p className="display relative mt-2 mb-5 text-[46px] md:mb-7 md:text-[56px]">
          {naira(amountMinor + paymentFeeMinor(amountMinor))}
        </p>
      </div>
      <div className="grid flex-1 gap-4 px-5 pb-5 md:px-7">
        <FeeLines amountMinor={amountMinor} />
        <PayMethodPicker value={method} onChange={setMethod} />
        {f.error && <Notice tone="hot">{f.error}</Notice>}
      </div>
      <div className="border-line border-t p-5">
        <Button kind="hot" size="l" className="w-full" disabled={f.busy} onClick={go}>
          {f.busy ? <Spinner /> : t("Continue to Paystack")}
        </Button>
      </div>
    </Dialog>,
    document.body,
  );
}

export function DebtsBand({ debts }: { debts: DebtDto[] }) {
  const { t } = useLang();
  const [open, setOpen] = useState<DebtDto | null>(null);
  if (!debts.length) return null;
  return (
    <div className="mt-6 border-hot border-t-4 pt-4" role="alert">
      <ul className="grid gap-3">
        {debts.map((x) => (
          <li key={x.cycleId} className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[16px]">
              {inked(
                t("You owe *{amount}* in {circle}, from cycle {n}.", {
                  amount: naira(x.amountMinor),
                  circle: x.circle,
                  n: x.number,
                }),
              )}
            </span>
            <Button kind="hot" onClick={() => setOpen(x)}>
              {t("Pay {amount}", { amount: naira(x.amountMinor) })}
            </Button>
          </li>
        ))}
      </ul>
      {open && (
        <PayDebtSheet
          circleName={open.circle}
          cycleId={open.cycleId}
          amountMinor={open.amountMinor}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

// ---------- Receipts: QR, download, and checking one (F6) ----------

export function ReceiptProof({ reference }: { reference: string }) {
  const { t } = useLang();
  const receipt = useQuery<ReceiptDto>(`/payments/${encodeURIComponent(reference)}/receipt`);
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");
  const url = receipt.data?.verifyUrl;
  useEffect(() => {
    if (!url) return;
    void import("qrcode").then((Q) => Q.default.toDataURL(url, { margin: 1, width: 180 }).then(setQr));
  }, [url]);
  if (!receipt.data) return null;
  const r = receipt.data;
  const download = () => {
    setError("");
    void api
      .download(`/payments/${encodeURIComponent(reference)}/receipt.pdf`, "ajo-receipt.pdf")
      .catch((e) => setError(t(errorText(e))));
  };
  return (
    <div className="mt-3 border-line border-t border-dashed pt-3">
      {(r.heldBackMinor > 0 || r.deductedMinor > 0 || r.feeMinor > 0) && (
        <dl className="type mb-3 text-[14px]">
          {r.feeMinor > 0 && (
            <div className="flex justify-between gap-4 py-1">
              <dt className="text-muted">{t("Payment fee")}</dt>
              <dd>{naira(r.feeMinor)}</dd>
            </div>
          )}
          {r.heldBackMinor > 0 && (
            <div className="flex justify-between gap-4 py-1">
              <dt className="text-muted">{t("Held back from your pot")}</dt>
              <dd>{naira(r.heldBackMinor)}</dd>
            </div>
          )}
          {r.deductedMinor > 0 && (
            <div className="flex justify-between gap-4 py-1">
              <dt className="text-muted">{t("Paid towards what you owed")}</dt>
              <dd>{naira(r.deductedMinor)}</dd>
            </div>
          )}
        </dl>
      )}
      <div className="flex items-center gap-4">
        {qr ? (
          <img src={qr} alt={t("QR code to check this receipt")} width={104} height={104} />
        ) : (
          <span className="block size-[104px] bg-sunk" />
        )}
        <p className="text-[13px] text-ink-2 leading-snug">
          {t("Anyone can scan this to check it's genuine. They see the amount and your first name only.")}
          {r.seal && (
            <span className="type mt-1 block text-[12px] text-muted">
              {t("Sealed in the book, line {n}", { n: r.seal.seq })}
            </span>
          )}
        </p>
      </div>
      <Button kind="line" size="s" className="no-print mt-3 w-full" onClick={download}>
        <Icon name="down" size={15} />
        {t("Download")}
      </Button>
      {error && <Notice tone="hot">{error}</Notice>}
    </div>
  );
}

/** What someone sees when they scan a receipt: no account needed. */
export function ReceiptCheck() {
  const { t } = useLang();
  const { token = "" } = useParams();
  const q = useQuery<PublicReceiptDto>(`/receipts/${encodeURIComponent(token)}`);
  const notFound = q.error instanceof ApiError && q.error.status === 404;
  return (
    // clipped sideways: the stamp lands at 2.4x its size and would widen the page while it settles
    <main className="relative grid min-h-svh place-items-center overflow-hidden bg-ink px-4 py-8">
      <Seal
        seed={token}
        fine
        className="seal-in pointer-events-none absolute top-1/2 left-1/2 w-[max(120vw,900px)] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-25 md:w-[1100px]"
      />
      <div className="rise relative w-full max-w-[460px]">
        <div className="torn bg-white p-6 md:p-8">
          <Brand />
          {q.loading && !q.data && !q.error && (
            <div className="mt-6">
              <Loading />
            </div>
          )}
          {notFound && (
            <div role="alert" className="mt-6">
              <Stamp size="wide" r={-4} land>
                {t("NOT GENUINE")}
              </Stamp>
              <h1 className="mt-5 text-[24px]">{t("Ajo has no receipt like this.")}</h1>
              <p className="mt-1 text-[15px] text-ink-2">
                {t(
                  "Don't release goods or money on this receipt. Ask the person to pay again, or to show you the real one.",
                )}
              </p>
            </div>
          )}
          {q.error && !notFound && <Failed error={q.error} retry={() => void q.reload()} />}
          {q.data && (
            <div className="mt-6">
              <Stamp size="l" r={-6} land>
                {t("GENUINE")}
              </Stamp>
              <h1 className="display mt-5 text-[52px]">{naira(q.data.amountMinor)}</h1>
              <dl className="type mt-4 border-ink border-t-2 text-[14px]">
                {[
                  [q.data.kind === "paid" ? t("Paid by") : t("Received by"), q.data.name],
                  [t("Circle"), q.data.circle],
                  [t("Cycle"), String(q.data.number)],
                  [t("Date"), moment(q.data.at)],
                  ...(q.data.seal ? [[t("Sealed in the book"), t("Line {n}", { n: q.data.seal.seq })]] : []),
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 border-line border-b border-dashed py-2">
                    <dt className="text-muted">{k}</dt>
                    <dd className="text-right">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-[13px] text-muted">{t("Test mode: no real money moved.")}</p>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

// ---------- Your record, by your own link (F7) ----------

export function RecordFigures({ r }: { r: RecordDto }) {
  const { t } = useLang();
  return (
    <>
      <div className="grid grid-cols-2 gap-5 border-ink border-y-2 py-5 md:grid-cols-4">
        <Stat label={t("On time")} value={String(r.onTime)} />
        <Stat label={t("Late")} value={String(r.late)} />
        <Stat label={t("Missed")} value={String(r.missed)} hot={r.missed > 0} />
        <Stat label={t("Circles finished")} value={String(r.circlesFinished)} />
      </div>
      <dl className="mt-3 text-[14px]">
        {[
          [t("Pots received"), String(r.potsReceived)],
          [t("With Ajo since"), monthYear(r.since)],
          [t("Owes money right now"), r.owesNow ? t("Yes") : t("No")],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-line border-b py-2">
            <dt className="text-muted">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function SharedRecord() {
  const { t } = useLang();
  const { token = "" } = useParams();
  const q = useQuery<RecordDto>(`/records/${encodeURIComponent(token)}`);
  const notFound = q.error instanceof ApiError && q.error.status === 404;
  return (
    <main className="flex min-h-svh flex-col bg-sunk">
      <div className="cover flex h-16 shrink-0 items-center px-4 md:px-10">
        <Brand light />
      </div>
      <div className="rise paper mx-auto my-6 w-[calc(100%-32px)] max-w-[760px] p-5 md:my-10 md:p-10">
        {q.loading && !q.data && !q.error && (
          <div className="mt-8">
            <Loading />
          </div>
        )}
        {notFound && (
          <div role="alert" className="mt-8">
            <h1 className="display text-[38px]">{t("This link has stopped working.")}</h1>
            <p className="mt-2 text-[15px] text-ink-2">
              {t("Its owner may have taken it back. Ask them for a new one.")}
            </p>
          </div>
        )}
        {q.error && !notFound && <Failed error={q.error} retry={() => void q.reload()} />}
        {q.data && (
          <>
            <p className="tiny-caps mt-8 text-muted">{t("Payment record, as Ajo's books show it")}</p>
            <h1 className="display mt-2 text-[44px] md:text-[72px]">{q.data.name}</h1>
            <div className="mt-6">
              <RecordFigures r={q.data} />
            </div>
            <p className="mt-5 max-w-[60ch] text-[14px] text-muted">
              {t("{name} chose to share this. It names no circle and no other member. This link stops on {date}.", {
                name: firstName(q.data.name),
                date: q.data.expiresAt ? dayFull(q.data.expiresAt.slice(0, 10)) : "",
              })}
            </p>
          </>
        )}
      </div>
    </main>
  );
}

// ---------- The pot planner (F13) ----------

export function Goals() {
  const { t } = useLang();
  const goals = useQuery<{ goals: GoalDto[] }>("/me/goals");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("300,000");
  const [byDate, setByDate] = useState("");
  const [people, setPeople] = useState(6);
  const f = useSubmit();
  const target = koboFromText(amount);
  const count = Math.min(Math.max(people || 2, 2), 50);
  const each = target > 0 ? contributionForPot(target, count) : 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(SaveGoal, { name, targetMinor: target, byDate });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post("/me/goals", v.data);
      setName("");
      await goals.reload();
    });
  };
  const remove = (id: string) =>
    void f.run(async () => {
      await api.post(`/me/goals/${id}/remove`);
      await goals.reload();
    });
  return (
    <Page
      title={t("What are you saving for?")}
      sub={t("Rent, school fees, a shop. Name it, and see which pots get you there in time.")}
    >
      <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_1fr] lg:gap-6">
        <div className="grid gap-5">
          <Loaded query={goals}>
            {({ goals: list }) =>
              !list.length ? (
                <p className="paper p-4 text-[15px] text-muted md:p-6">{t("Nothing yet. Add your first one.")}</p>
              ) : (
                <ul className="paper px-4 md:px-6">
                  {list.map((g) => {
                    const short2 = Math.max(0, g.targetMinor - g.expectedMinor);
                    return (
                      <li key={g.id} className="border-line border-b py-5 last:border-b-0">
                        <div className="flex flex-wrap items-baseline justify-between gap-3">
                          <h2 className="display text-[26px] md:text-[34px]">{g.name}</h2>
                          <p className="type text-[14px] text-muted">
                            {naira(g.targetMinor)} · {t("by {date}", { date: dayLong(g.byDate) })}
                          </p>
                        </div>
                        <div
                          className="mt-3 h-3 bg-sunk"
                          role="img"
                          aria-label={t("{a} of {b} is coming", { a: naira(g.expectedMinor), b: naira(g.targetMinor) })}
                        >
                          <div
                            className="h-full bg-ink"
                            style={{ width: `${Math.min(100, (g.expectedMinor / g.targetMinor) * 100)}%` }}
                          />
                        </div>
                        <p className={`mt-2 text-[15px] ${short2 ? "text-hot" : "text-good"}`}>
                          {short2
                            ? t("Your pots bring {a}. You're {b} short.", {
                                a: naira(g.expectedMinor),
                                b: naira(short2),
                              })
                            : t("Your pots cover it, in time.")}
                        </p>
                        {g.pots.length > 0 && (
                          <ul className="type mt-2 text-[13.5px] text-ink-2">
                            {g.pots.map((p) => (
                              <li key={p.circleId + p.date}>
                                {dayLong(p.date)}: {naira(p.amountMinor)}, {p.circle}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="mt-3 flex flex-wrap gap-3">
                          {short2 > 0 && (
                            <LinkButton
                              to={`/circles/new?goal=${encodeURIComponent(g.name)}&target=${short2}&by=${g.byDate}`}
                              kind="ink"
                              size="s"
                            >
                              {t("Start a circle for the rest")}
                            </LinkButton>
                          )}
                          <Button kind="ghost" size="s" onClick={() => remove(g.id)}>
                            {t("Remove")}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )
            }
          </Loaded>
        </div>
        <Card className="py-5">
          <form className="grid gap-4" onSubmit={submit} noValidate>
            <Field
              label={t("What it's for")}
              placeholder={t("School fees")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={f.fields.name}
            />
            <Field
              label={t("How much (₦)")}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              error={f.fields.targetMinor}
            />
            <DateField
              label={t("By when")}
              min={todayInLagos()}
              value={byDate}
              onChange={setByDate}
              error={f.fields.byDate}
            />
            <Field
              label={t("If you started a circle with this many people")}
              type="number"
              min={2}
              max={50}
              value={people || ""}
              onChange={(e) => setPeople(Number(e.target.value))}
            />
            <p className="border-ink border-y-2 py-3 text-[15px]">
              {inked(t("Each person would pay *{amount}* a cycle.", { amount: naira(each) }))}
            </p>
            {f.error && <Notice tone="hot">{f.error}</Notice>}
            <div>
              <Button kind="ink" type="submit" disabled={f.busy}>
                {t("Add it")}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </Page>
  );
}

// ---------- The ring as a picture, for the group (F9) ----------

export function ShareRing({ d }: { d: CircleDetailDto }) {
  const { t } = useLang();
  const [note, setNote] = useState("");
  const cur = d.current;
  const paid = cur?.paidCount ?? d.members.length;
  const total = cur?.memberCount ?? d.members.length;
  const line = cur
    ? t("{circle}: {a} of {b} have paid. {name} receives this cycle.", {
        circle: d.circle.name,
        a: paid,
        b: total,
        name: firstName(cur.recipientName),
      })
    : t("{circle}: every member has received. The ring is closed.", { circle: d.circle.name });
  const share = () => {
    setNote("");
    void ringCard({
      circle: d.circle.name,
      headline: cur ? t("Cycle {n}", { n: cur.number }) : t("Finished"),
      amount: naira(cur?.potMinor ?? d.circle.contributionMinor * d.members.length),
      footer: t("{a} of {b} have paid", { a: paid, b: total }),
      names: d.members.map((m) => ({
        name: d.members.length > 8 ? firstName(m.name) : m.name,
        paid: !cur || m.status === "paid",
      })),
    })
      .then((blob) => sharePicture(blob, "ajo-ring.png", line))
      .then((how) => {
        if (how === "saved") setNote(t("Saved. Post the picture in your group."));
      })
      .catch(() => setNote(t("We couldn't make the picture. Try again.")));
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button kind="line" size="s" onClick={share}>
        {t("Share the ring")}
      </Button>
      <a
        href={whatsAppLink(line)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-h-9 items-center px-3 font-semibold text-[13px] underline underline-offset-4 hover:text-hot"
      >
        {t("Send to WhatsApp")}
      </a>
      {note && (
        <span role="status" className="text-[13px] text-ink-2">
          {note}
        </span>
      )}
    </div>
  );
}

// ---------- Read it to me (F11) ----------

export function ReadAloud({ text }: { text: string }) {
  const { t, lang } = useLang();
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const find = () => setVoice(voiceFor(lang));
    find();
    speechSynthesis.addEventListener("voiceschanged", find);
    return () => speechSynthesis.removeEventListener("voiceschanged", find);
  }, [lang]);
  // no voice for this language on this phone: no button, rather than one that reads it wrongly
  if (!voice) return null;
  return (
    <button
      type="button"
      onClick={() => {
        speechSynthesis.cancel();
        const say = new SpeechSynthesisUtterance(text);
        say.voice = voice;
        say.lang = voice.lang;
        speechSynthesis.speak(say);
      }}
      className="font-semibold text-[14px] underline underline-offset-4 hover:text-hot"
    >
      {t("Read this to me")}
    </button>
  );
}

// ---------- Pot day (F16) ----------

const seenPotDay = (cycleId: string) => {
  try {
    return localStorage.getItem(`ajo-potday-${cycleId}`) === "1";
  } catch {
    return true;
  }
};
const markPotDay = (cycleId: string) => {
  try {
    localStorage.setItem(`ajo-potday-${cycleId}`, "1");
  } catch {
    // it just shows again
  }
};

/** Your pot has landed. Once, for a few days, the whole screen says so. */
export function PotDay({ d }: { d: CircleDetailDto }) {
  const { t } = useLang();
  const me = useMe();
  const mine = [...d.cycles]
    .reverse()
    .find(
      (y) =>
        y.status === "paid_out" &&
        y.recipientId === me.id &&
        y.paidOutAt &&
        Date.now() - new Date(y.paidOutAt).getTime() < 7 * 86_400_000,
    );
  const [open, setOpen] = useState(() => !!mine && !seenPotDay(mine.id));
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) stampSound();
  }, [open]);
  if (!open || !mine) return null;
  const close = () => {
    markPotDay(mine.id);
    setOpen(false);
  };
  const amount = naira(mine.netMinor ?? 0);
  const names = d.members.map((m) => (d.members.length > 8 ? firstName(m.name) : m.name));
  const share = () =>
    void ringCard({
      circle: d.circle.name,
      headline: t("It's my turn"),
      amount,
      footer: t("Cycle {n}", { n: mine.number }),
      names: d.members.map((m, i) => ({ name: names[i]!, paid: true })),
    })
      .then((blob) =>
        sharePicture(blob, "ajo-pot-day.png", t("My pot from {circle} just landed.", { circle: d.circle.name })),
      )
      .then((how) => {
        if (how === "saved") setNote(t("Saved. Post the picture in your group."));
      })
      .catch(() => setNote(t("We couldn't make the picture. Try again.")));
  return createPortal(
    <Dialog
      label={t("Your pot has landed")}
      onClose={close}
      className="cover overflow-y-auto"
      panelClass="flex min-h-svh flex-col items-center justify-center px-5 py-8 text-white"
    >
      {/* never taller than half the screen, so the words and buttons below it stay in view */}
      <div className="w-full max-w-[52svh]">
        <SealedRing seed={d.circle.id}>
          <NameRing names={names} light label={t("Every name is solid. Your pot has been sent.")}>
            <p className="tiny-caps text-white/70">{t("Your pot")}</p>
            <p className="display my-2 text-[length:min(10.5cqi,56px)] text-white">{amount}</p>
            <Stamp size="m" r={-9} land>
              {t("SENT")}
            </Stamp>
          </NameRing>
        </SealedRing>
      </div>
      <h2 className="display mt-6 text-center text-[38px] text-white md:text-[64px]">
        {t("Your turn came. It's on its way.")}
      </h2>
      {mine.holdbackMinor > 0 && (
        <p className="mt-3 max-w-[50ch] text-center text-[15px] text-white/80">
          {t("{held} waits behind and comes home as you finish paying.", { held: naira(mine.holdbackMinor) })}
        </p>
      )}
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button kind="hot" size="l" onClick={share}>
          {t("Share this")}
        </Button>
        <Button kind="line" size="l" onClick={close}>
          {t("Continue")}
        </Button>
      </div>
      {note && (
        <p role="status" className="mt-3 text-[14px] text-white/80">
          {note}
        </p>
      )}
      <Link
        to={`/circles/${d.circle.id}/book`}
        onClick={close}
        className="mt-4 text-[14px] text-white underline underline-offset-4"
      >
        {t("See it in the sealed book")}
      </Link>
    </Dialog>,
    document.body,
  );
}

// ---------- Is Ajo working? ----------

/** Public, and in plain English: it's what you read when something feels wrong, so it needs no account. */
export function Status() {
  const q = useQuery<StatusDto>("/status");
  const rows: [string, boolean | null, string][] = q.data
    ? [
        ["Ajo itself", q.data.database, q.data.database ? "Working" : "Having trouble"],
        [
          "Payments and emails",
          q.data.jobs,
          q.data.jobs ? "Working" : "Delayed. Nothing is lost, and they will catch up.",
        ],
        [
          "The books",
          q.data.books ? q.data.books.balanced : null,
          q.data.books
            ? `${q.data.books.balanced ? "Balanced" : "Being looked at"}, last checked ${moment(q.data.books.checkedAt)}`
            : "Not checked yet",
        ],
      ]
    : [];
  return (
    <main className="flex min-h-svh flex-col bg-sunk">
      <div className="cover flex h-16 shrink-0 items-center px-4 md:px-10">
        <Brand light />
      </div>
      <div className="rise paper mx-auto my-6 w-[calc(100%-32px)] max-w-[760px] p-5 md:my-10 md:p-10">
        <h1 className="display text-[40px] md:text-[60px]">
          {q.error ? "We can't reach Ajo." : q.data?.status === "degraded" ? "Something is slow." : "Ajo is working."}
        </h1>
        {q.error && <p className="mt-3 text-[16px] text-ink-2">Your money is safe. Try again in a few minutes.</p>}
        <ul className="mt-8 border-ink border-t-2">
          {rows.map(([name, good, note]) => (
            <li key={name} className="flex flex-wrap items-baseline justify-between gap-3 border-line border-b py-4">
              <span className="font-bold text-[17px]">{name}</span>
              <Badge tone={good === null ? "none" : good ? "good" : "hot"}>{note}</Badge>
            </li>
          ))}
        </ul>
        {q.data && <p className="type mt-4 text-[13px] text-muted">Checked {moment(q.data.at)}</p>}
      </div>
    </main>
  );
}
