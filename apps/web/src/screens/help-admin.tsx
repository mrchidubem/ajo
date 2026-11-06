import { type AdminDisputeDto, type AdminOverviewDto, SupportReport, type ReviewItemDto } from "@ajo/shared";
import { type FormEvent, useState } from "react";
import { api, csvCell, saveText } from "../lib/api";
import { moment, naira } from "../lib/format";
import { useLang } from "../lib/lang";
import { useQuery } from "../lib/use-query";
import {
  Badge,
  Button,
  Card,
  CardHead,
  errorText,
  Field,
  Icon,
  Loaded,
  Notice,
  Page,
  Scroll,
  Seats,
  Stamp,
  Stat,
  td,
  th,
} from "../ui";
import { check, useSubmit } from "./auth";

export function Help() {
  const { t } = useLang();
  const faqs = [
    [
      t("What happens if someone doesn't pay?"),
      t(
        "Everyone gets a few days of grace. After that the pot goes out with what is really there. Part of each early pot is held back until that person finishes paying, and it covers them first if they stop. Anything more is a debt to whoever was short: it comes out of the debtor's own pot, and they can't join another circle until it's paid.",
      ),
    ],
    [
      t("Can I be charged twice by pressing Pay twice?"),
      t(
        "No. Pressing again brings back the same payment. If a charge ever does go through twice, it isn't counted in the circle, and it is flagged for a refund.",
      ),
    ],
    [
      t("Who holds the money?"),
      t(
        "In this version, nobody. Ajo runs in Paystack test mode, so no real money moves. A live launch would need a licensed payments partner.",
      ),
    ],
    [
      t("Can the owner change the rules after we start?"),
      t(
        "No. The amount and the rules are fixed once a circle starts. The order only changes if the people affected agree, or the circle votes, and everyone is told.",
      ),
    ],
    [
      t("What if a payout fails?"),
      t(
        "The money goes back to the pool, the owner is told, and Ajo tries again with the same reference, so it can't be paid twice.",
      ),
    ],
    [
      t("What does the fee pay for?"),
      t(
        "Paystack's charge for moving your money, and 0.5% for Ajo, never more than ₦500. You see the exact figure before you pay, and nothing is added later.",
      ),
    ],
    [
      t("Someone sent me a receipt. Is it real?"),
      t("Scan its QR code. Ajo's own page says GENUINE or NOT GENUINE, with no account needed."),
    ],
    [
      t("Can anyone change the statement?"),
      t(
        "No. The ledger only ever grows, and each line is locked to the one before it. Your own phone can check that, on the Sealed book tab.",
      ),
    ],
  ];
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const f = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(SupportReport, { reference: reference.trim() || undefined, message });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post("/support/reports", v.data);
      setSent(true);
    });
  };
  return (
    <Page title={t("Ask anything.")} sub={t("Straight answers about your money.")}>
      <div className="grid items-start gap-5 lg:grid-cols-[1.5fr_1fr] lg:gap-6">
        <div className="paper px-4 md:px-6 [&>details:last-child]:border-b-0">
          {faqs.map(([q, a], i) => (
            <details key={q} open={i === 0} className="group border-line border-b">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-bold text-[18px] [font-stretch:112%] group-open:text-hot [&::-webkit-details-marker]:hidden">
                {q}
                <Icon name="plus" className="transition-transform group-open:rotate-45" />
              </summary>
              <p className="max-w-[60ch] pb-4 text-[16px] text-ink-2 leading-relaxed">{a}</p>
            </details>
          ))}
        </div>
        <section className="paper p-4 md:p-6">
          <h2 className="text-[22px]">{t("Something wrong with a payment?")}</h2>
          {sent ? (
            <div className="mt-5" role="status">
              <Stamp size="m" r={-5} land>
                RECEIVED
              </Stamp>
              <p className="mt-4 text-[15px] text-ink-2">{t("We've logged it. We'll reply by email.")}</p>
            </div>
          ) : (
            <form className="mt-5 grid gap-5" onSubmit={submit} noValidate>
              <Field
                label={t("Payment reference")}
                placeholder="ajo_8f2c41"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                error={f.fields.reference}
              />
              <Field
                label={t("What happened?")}
                placeholder={t("In your own words")}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                error={f.fields.message}
              />
              {f.error && <Notice tone="hot">{f.error}</Notice>}
              <div>
                <Button kind="ink" size="l" type="submit" disabled={f.busy}>
                  {t("Report it")}
                </Button>
              </div>
            </form>
          )}
        </section>
      </div>
    </Page>
  );
}

// ---------- Admin console ----------
const REVIEW_TITLES: Record<string, string> = {
  "payout.failed": "Payout failed, retrying",
  "payout.stopped_retrying": "Payout stopped retrying",
  "payout.held_no_account": "Payout held: no bank account",
  "payout.held_no_identity": "Payout held: identity not checked",
  "money_out.held_no_account": "Money held: no bank account",
  "money_out.stopped_retrying": "Money out stopped retrying",
  "payout.unknown_reference": "Transfer we don't recognise",
  "payment.mismatch": "Wrong amount",
  "payment.duplicate_refund_due": "Charged twice, refund due",
  "payment.unknown_reference": "Payment we don't recognise",
  "autopay.failed": "Autopay failed",
  "support.reported": "Reported by a member",
};
function reviewNote(r: ReviewItemDto) {
  const d = r.detail ?? {};
  if (typeof d.message === "string") return d.message;
  if (typeof d.expectedMinor === "number" && typeof d.gotMinor === "number" && d.expectedMinor !== d.gotMinor) {
    return `${r.target} · expected ${naira(d.expectedMinor)}, got ${naira(d.gotMinor)}`;
  }
  return r.target;
}

/** Open "I paid but it doesn't show" reports. Found still has to pass Paystack on the server. */
function DisputesCard() {
  const list = useQuery<{ disputes: AdminDisputeDto[] }>("/admin/disputes");
  const [error, setError] = useState("");
  const answer = (id: string, found: boolean) => {
    setError("");
    api
      .post(`/admin/disputes/${id}/resolve`, { found })
      .then(() => list.reload())
      .catch((e) => setError(errorText(e)));
  };
  const proof = (id: string) => {
    void api.picture(`/admin/disputes/${id}/proof`).then((url) => {
      if (url) window.open(url, "_blank", "noopener");
    });
  };
  return (
    <Card className="mt-5">
      <CardHead
        title="Paid, but it doesn't show"
        sub="Soonest deadline first. Found has to be confirmed by Paystack."
      />
      {error && <Notice tone="hot">{error}</Notice>}
      <Loaded query={list}>
        {({ disputes }) =>
          !disputes.length ? (
            <p className="py-4 text-[15px] text-muted">Nothing open.</p>
          ) : (
            <ul className="divide-y divide-line">
              {disputes.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="min-w-[240px] flex-1 text-[14px]">
                    <b>{x.name}</b>, {x.circle}, round {x.number}
                    <span className="block text-ink-2">{x.message}</span>
                    <span className="type block text-[12.5px] text-muted">
                      {x.reference ?? "no reference"} · answer by {moment(x.answerBy)}
                    </span>
                  </span>
                  {x.hasProof && (
                    <Button kind="ghost" size="s" onClick={() => proof(x.id)}>
                      See the picture
                    </Button>
                  )}
                  <Button kind="ink" size="s" onClick={() => answer(x.id, true)}>
                    Found
                  </Button>
                  <Button kind="line" size="s" onClick={() => answer(x.id, false)}>
                    Not found
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </Card>
  );
}

export function Admin() {
  const overview = useQuery<AdminOverviewDto>("/admin/overview");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setError("");
    try {
      await api.post(path, body);
      await overview.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const exportAudit = (o: AdminOverviewDto) => {
    const rows = o.audit.map((a) =>
      [
        csvCell(a.at),
        csvCell(a.actor ?? "system"),
        csvCell(a.action),
        csvCell(a.target),
        csvCell(JSON.stringify(a.detail ?? {})),
      ].join(","),
    );
    saveText(["time,actor,action,target,detail", ...rows].join("\r\n"), "ajo-audit.csv");
  };
  return (
    <Loaded query={overview}>
      {(o) => {
        const problems = o.lastRun?.problems.length ?? 0;
        return (
          <Page
            title="Admin"
            sub="The health of every circle and every kobo."
            right={
              <Button kind="line" disabled={busy} onClick={() => void act("/admin/reconcile")}>
                Check the books now
              </Button>
            }
          >
            {error && <Notice tone="hot">{error}</Notice>}
            <Card className="grid grid-cols-2 gap-5 py-5 md:grid-cols-4 md:py-7">
              <Stat label="Circles" value={String(o.circles)} note={`${o.members} members`} />
              <Stat
                label="In all pools"
                value={naira(o.poolsMinor)}
                note={`Paystack ${naira(o.feesMinor)}, Ajo ${naira(o.ajoFeesMinor)}`}
              />
              <Stat
                label="Overdue cycles"
                value={String(o.overdue.length)}
                note={o.overdue.length ? "Needs a look" : "None"}
                hot={o.overdue.length > 0}
              />
              <div>
                <p className="tiny-caps text-muted">Books, last check</p>
                {o.lastRun ? (
                  <>
                    <p
                      className={`mt-2 flex items-center gap-1.5 font-medium text-[15px] ${problems ? "text-hot" : "text-good"}`}
                    >
                      <Icon name={problems ? "alert" : "check"} size={17} />
                      {problems} problems
                    </p>
                    <p className="text-[13px] text-muted">{moment(o.lastRun.at)}</p>
                  </>
                ) : (
                  <p className="mt-2 text-[15px] text-muted">Not run yet</p>
                )}
              </div>
            </Card>
            {problems > 0 && (
              <Card className="mt-5">
                <CardHead title="What the books found" sub="Each line is something that doesn't add up." />
                <ul className="divide-y divide-line">
                  {o.lastRun!.problems.map((p) => (
                    <li key={p.problem + p.target} className="flex flex-wrap justify-between gap-3 py-3 text-[14px]">
                      <span className="font-medium">{p.problem}</span>
                      <span className="type break-all text-muted">{p.target}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHead title="Overdue cycles" sub="Latest first" />
                {!o.overdue.length ? (
                  <p className="py-4 text-[15px] text-muted">Nothing overdue.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {o.overdue.map((c) => (
                      <li key={c.id} className="flex items-center gap-3 py-3">
                        <Seats total={c.members} paid={c.paid} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-[14px]">{c.name}</span>
                          <span className="block text-[13px] text-hot">
                            Cycle {c.number} · {c.daysLate} days late
                          </span>
                        </span>
                        <span className="num text-[13px] text-muted">
                          {c.paid}/{c.members} paid
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card>
                <CardHead title="Needs review" sub="Money that didn't go as planned" />
                {!o.review.length ? (
                  <p className="py-4 text-[15px] text-muted">Nothing to review.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {o.review.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                        <span className="min-w-[200px] flex-1">
                          <span className="block font-medium text-[14px]">{REVIEW_TITLES[r.action] ?? r.action}</span>
                          <span className="block break-all text-[13px] text-muted">{reviewNote(r)}</span>
                          <span className="type block text-[12.5px] text-muted">{moment(r.at)}</span>
                        </span>
                        {r.refundable && (
                          <Button
                            kind="hot"
                            size="s"
                            disabled={busy}
                            onClick={() => void act(`/admin/review/${r.id}/refund`)}
                          >
                            Refund
                          </Button>
                        )}
                        <Button
                          kind="line"
                          size="s"
                          disabled={busy}
                          onClick={() => void act(`/admin/review/${r.id}/resolve`, {})}
                        >
                          Dealt with
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
            <DisputesCard />
            <Card className="mt-5">
              <CardHead
                title="Audit log"
                sub="Append-only. Nobody can edit it."
                right={
                  <Button kind="line" size="s" onClick={() => exportAudit(o)}>
                    <Icon name="down" size={15} />
                    Export
                  </Button>
                }
              />
              <Scroll>
                <table className="ledger w-full min-w-[960px] text-[13.5px]">
                  <thead>
                    <tr className="border-line border-b">
                      <th className={th}>Time</th>
                      <th className={th}>Actor</th>
                      <th className={th}>Action</th>
                      <th className={th}>Target</th>
                      <th className={th}>Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {o.audit.map((a) => (
                      <tr key={a.id}>
                        <td className={`${td} whitespace-nowrap font-mono text-[12.5px] text-muted`}>{moment(a.at)}</td>
                        <td className={td}>{a.actor ?? <Badge>system</Badge>}</td>
                        <td className={`${td} font-mono text-[12.5px]`}>{a.action}</td>
                        <td className={`${td} break-all text-ink-2`}>{a.target}</td>
                        <td className={`${td} max-w-[320px] break-all font-mono text-[12px] text-muted`}>
                          {a.detail ? JSON.stringify(a.detail) : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            </Card>
          </Page>
        );
      }}
    </Loaded>
  );
}
