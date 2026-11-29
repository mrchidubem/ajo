import { type AdminDisputeDto, type AdminOverviewDto, SupportReport, type ReviewItemDto } from "@ajo/shared";
import { type FormEvent, useState } from "react";
import { api, csvCell, saveText } from "../lib/api";
import { moment, naira } from "../lib/format";
import { useLang } from "../lib/lang";
import { faqs } from "../lib/faqs";
import { useQuery } from "../lib/use-query";
import {
  Art,
  Avatar,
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
  Stamp,
  Stat,
  td,
  th,
} from "../ui";
import { check, useSubmit } from "./auth";
import { SealMeter } from "../ui/seal";

export function Help() {
  const { t } = useLang();
  const answers = faqs(t);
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
      <div className="grid items-start gap-4 lg:grid-cols-[1.5fr_1fr] lg:gap-5">
        <div className="paper px-4 md:px-5 [&>details:last-child]:border-b-0">
          {answers.map(([q, a], i) => (
            <details key={q} open={i === 0} className="group border-line border-b">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-2.5 font-semibold text-[15px] group-open:text-hot [&::-webkit-details-marker]:hidden">
                {q}
                <Icon name="plus" size={16} className="transition-transform group-open:rotate-45" />
              </summary>
              <p className="max-w-[60ch] pb-3.5 text-[14px] text-ink-2 leading-relaxed">{a}</p>
            </details>
          ))}
        </div>
        <section className="paper p-4 md:p-5">
          <h2 className="font-semibold text-[17px] tracking-[-0.015em]">{t("Something wrong with a payment?")}</h2>
          {sent ? (
            <div className="mt-4" role="status">
              <Stamp size="m" r={-5} land>
                RECEIVED
              </Stamp>
              <p className="mt-3 text-[14px] text-ink-2">{t("We've logged it. We'll reply by email.")}</p>
            </div>
          ) : (
            <form className="mt-4 grid gap-4" onSubmit={submit} noValidate>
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
                    <span className="type block text-[12px] text-muted">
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
            <section className="paper grid grid-cols-2 divide-y divide-line md:grid-cols-4 md:divide-x md:divide-y-0">
              <div className="p-4 md:px-5">
                <Stat label="Circles" value={String(o.circles)} note={`${o.members} members`} icon="ring" />
              </div>
              <div className="border-line border-l p-4 md:px-5">
                <Stat
                  label="In all pools"
                  value={naira(o.poolsMinor)}
                  note={`Paystack ${naira(o.feesMinor)}, Ajo ${naira(o.ajoFeesMinor)}`}
                  icon="bank"
                />
              </div>
              <div className="p-4 md:px-5">
                <Stat
                  label="Overdue cycles"
                  value={String(o.overdue.length)}
                  note={o.overdue.length ? "Needs a look" : "None"}
                  hot={o.overdue.length > 0}
                  icon="alert"
                />
              </div>
              <div className="border-line border-l p-4 md:px-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="tiny-caps text-muted">Books, last check</p>
                  <span
                    aria-hidden
                    className={`grid size-[26px] shrink-0 place-items-center rounded-[5px] border ${
                      problems ? "border-hot/25 bg-hot-tint text-hot" : "border-good/25 bg-good-tint text-good"
                    }`}
                  >
                    <Icon name={problems ? "alert" : "check"} size={13} />
                  </span>
                </div>
                {o.lastRun ? (
                  <>
                    <p
                      className={`mt-1.5 flex items-center gap-1.5 font-semibold text-[14.5px] ${problems ? "text-hot" : "text-good"}`}
                    >
                      <Icon name={problems ? "alert" : "check"} size={16} />
                      {problems} problems
                    </p>
                    <p className="mt-1 text-[12.5px] text-muted">{moment(o.lastRun.at)}</p>
                  </>
                ) : (
                  <p className="mt-1.5 text-[14px] text-muted">Not run yet</p>
                )}
              </div>
            </section>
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
                        <SealMeter
                          seed={c.id}
                          total={c.members}
                          done={c.paid}
                          label={`${c.paid}/${c.members}`}
                          className="size-11"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-[14px]">{c.name}</span>
                          <span className="block text-[13px] text-hot">
                            Cycle {c.number} · {c.daysLate} {c.daysLate === 1 ? "day" : "days"} late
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
                          <span className="block text-[13px] text-muted [overflow-wrap:anywhere]">{reviewNote(r)}</span>
                          <span className="type block text-[12px] text-muted">{moment(r.at)}</span>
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
            <AuditLog rows={o.audit} onExport={() => exportAudit(o)} />
          </Page>
        );
      }}
    </Loaded>
  );
}

// ---------- Audit log ----------
type AuditKind = "Money" | "Circles" | "Account" | "Security" | "System";
const AUDIT_KINDS: AuditKind[] = ["Money", "Circles", "Account", "Security", "System"];
const auditKind = (action: string, actor: string | null): AuditKind => {
  const head = action.split(".")[0] ?? "";
  if (["payment", "payout", "contribution", "money_out", "cash", "card", "direct_debit", "books"].includes(head))
    return "Money";
  if (["circle", "message", "nudge", "dispute", "record", "wall", "turn"].includes(head)) return "Circles";
  if (["session", "password", "identity", "email", "phone"].includes(head)) return "Security";
  if (!actor) return "System";
  return "Account";
};
const KIND_LOOK: Record<AuditKind, { icon: Parameters<typeof Icon>[0]["name"]; tone: string }> = {
  Money: { icon: "card", tone: "bg-brand-tint text-hot" },
  Circles: { icon: "ring", tone: "bg-[#ede9fe] text-[#5b21b6]" },
  Account: { icon: "user", tone: "bg-[#e0f2fe] text-[#075985]" },
  Security: { icon: "lock", tone: "bg-[#fef3c7] text-[#92400e]" },
  System: { icon: "sliders", tone: "bg-sunk text-ink-2" },
};
const PROBLEM = /failed|missed|mismatch|refund_due|deleted|disputed|late/;
/** "payment.duplicate_refund_due" reads as "Payment: duplicate refund due". */
const auditTitle = (action: string) => {
  const [head = "", ...rest] = action.split(".");
  const what = rest.join(" ").replace(/_/g, " ");
  const who = head.replace(/_/g, " ");
  return `${who.charAt(0).toUpperCase()}${who.slice(1)}${what ? `: ${what}` : ""}`;
};
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  const sameYear = d.getFullYear() === today.getFullYear();
  return d
    .toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(sameYear ? {} : { year: "numeric" }),
    })
    .replace(",", "");
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function AuditLog({ rows, onExport }: { rows: AdminOverviewDto["audit"]; onExport: () => void }) {
  const [kind, setKind] = useState<AuditKind | "All">("All");
  const [q, setQ] = useState("");
  const [since, setSince] = useState<"all" | "today" | "7" | "30">("all");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const cutoff =
    since === "all"
      ? 0
      : since === "today"
        ? new Date(new Date().setHours(0, 0, 0, 0)).getTime()
        : Date.now() - Number(since) * 86_400_000;
  const filtered = kind !== "All" || q.trim() !== "" || since !== "all" || onlyProblems;
  const [open, setOpen] = useState<number | null>(null);
  // newest first, whatever order the rows came in
  const shown = [...rows]
    .sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime())
    .filter((r) => {
      if (cutoff && new Date(r.at).getTime() < cutoff) return false;
      if (onlyProblems && !PROBLEM.test(r.action)) return false;
      if (kind !== "All" && auditKind(r.action, r.actor) !== kind) return false;
      if (!q.trim()) return true;
      const hay =
        `${r.action} ${r.actor ?? "system"} ${r.target} ${r.detail ? JSON.stringify(r.detail) : ""}`.toLowerCase();
      return hay.includes(q.trim().toLowerCase());
    });
  const days: [string, typeof shown][] = [];
  for (const r of shown) {
    const label = dayLabel(r.at);
    const last = days[days.length - 1];
    if (last && last[0] === label) last[1].push(r);
    else days.push([label, [r]]);
  }
  const problems = rows.filter((r) => PROBLEM.test(r.action)).length;
  return (
    <section className="paper mt-5 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-line border-b px-5 pt-5 pb-4 md:px-6">
        <div className="flex items-center gap-3.5">
          <span aria-hidden className="grid size-11 place-items-center rounded-[14px] bg-brand-tint text-hot">
            <Icon name="shield" size={20} />
          </span>
          <div>
            <h2 className="font-bold text-[17px] tracking-[-0.02em]">Audit log</h2>
            <p className="text-[13.5px] text-muted">
              Append-only. Nobody can edit it. {rows.length} events
              {problems ? (
                <>
                  {" · "}
                  <span className="font-semibold text-danger">{problems} need a look</span>
                </>
              ) : null}
            </p>
          </div>
        </div>
        <Button kind="line" size="s" onClick={onExport}>
          <Icon name="down" size={15} />
          Export CSV
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2.5 border-line border-b bg-head px-5 py-3 md:px-6">
        <label className="relative min-w-[200px] flex-1 md:max-w-[320px]">
          <span className="sr-only">Search the audit log</span>
          <span aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted">
            <Icon name="search" size={16} />
          </span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search actor, action, target"
            className="block min-h-10 w-full rounded-full border border-line bg-white pr-4 pl-10 text-[14px] outline-none transition-shadow focus:border-hot focus:shadow-[0_0_0_4px_rgb(33_63_145/0.12)]"
          />
        </label>
        <div role="group" aria-label="Kind of event" className="flex flex-wrap gap-1.5">
          {(["All", ...AUDIT_KINDS] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={`min-h-9 rounded-full px-3.5 font-semibold text-[13px] transition-colors ${
                kind === k
                  ? "bg-ink text-card"
                  : "border border-line bg-white text-ink-2 hover:border-ink/25 hover:text-ink"
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-line border-b px-5 py-2.5 md:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="When" className="audit-seg">
            {(
              [
                ["all", "All time"],
                ["today", "Today"],
                ["7", "7 days"],
                ["30", "30 days"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={since === k} onClick={() => setSince(k)}>
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={onlyProblems}
            onClick={() => setOnlyProblems((x) => !x)}
            className={`audit-flag ${onlyProblems ? "on" : ""}`}
          >
            <Icon name="alert" size={14} />
            Needs a look{problems ? ` (${problems})` : ""}
          </button>
        </div>
        <p className="text-[12.5px] text-muted">
          Showing {shown.length} of {rows.length}
          {filtered && (
            <>
              {" · "}
              <button
                type="button"
                className="font-semibold text-hot underline-offset-4 hover:underline"
                onClick={() => {
                  setKind("All");
                  setQ("");
                  setSince("all");
                  setOnlyProblems(false);
                }}
              >
                Clear filters
              </button>
            </>
          )}
        </p>
      </div>
      {!shown.length ? (
        <div className="grid place-items-center gap-2 px-6 py-12 text-center">
          <Art name="target" size={72} />
          <p className="font-semibold text-[15px]">Nothing matches</p>
          <p className="text-[13.5px] text-muted">Try another word, or show every kind of event.</p>
        </div>
      ) : (
        days.map(([label, list]) => (
          <div key={label}>
            <p className="sticky top-0 z-[1] border-line border-b bg-card/95 px-5 py-2 font-semibold text-[12.5px] text-muted backdrop-blur md:px-6">
              {label}
            </p>
            <ul className="divide-y divide-line">
              {list.map((r) => {
                const k = auditKind(r.action, r.actor);
                const look = KIND_LOOK[k];
                const bad = PROBLEM.test(r.action);
                const isOpen = open === r.id;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? null : r.id)}
                      className="grid w-full grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3.5 px-5 py-3.5 text-left transition-colors hover:bg-head md:grid-cols-[40px_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:px-6"
                    >
                      <span
                        aria-hidden
                        className={`grid size-10 place-items-center rounded-[12px] ${bad ? "bg-danger-tint text-danger" : look.tone}`}
                      >
                        <Icon name={bad ? "alert" : look.icon} size={18} />
                      </span>
                      <span className="min-w-0">
                        <span
                          className={`block truncate font-semibold text-[14.5px] ${bad ? "text-danger" : "text-ink"}`}
                        >
                          {auditTitle(r.action)}
                        </span>
                        <span className="block truncate text-[12.5px] text-muted md:hidden">
                          {r.actor ?? "System"} · {r.target}
                        </span>
                      </span>
                      <span className="hidden min-w-0 items-center gap-2 md:flex">
                        {r.actor ? (
                          <>
                            <Avatar name={r.actor} size={24} />
                            <span className="truncate text-[13.5px] text-ink-2">{r.actor}</span>
                          </>
                        ) : (
                          <Badge>System</Badge>
                        )}
                      </span>
                      <span className="hidden truncate text-[13.5px] text-ink-2 md:block">{r.target}</span>
                      <span className="flex items-center gap-2.5">
                        <time
                          dateTime={r.at}
                          title={new Date(r.at).toLocaleString("en-GB")}
                          className="num text-[13px] text-muted"
                        >
                          {clock(r.at)}
                        </time>
                        <span aria-hidden className={`text-muted transition-transform ${isOpen ? "rotate-90" : ""}`}>
                          <Icon name="right" size={15} />
                        </span>
                      </span>
                    </button>
                    {isOpen && (
                      <div className="grid gap-3 bg-head px-5 pt-1 pb-4 text-[13.5px] md:grid-cols-[repeat(3,minmax(0,auto))_1fr] md:gap-8 md:px-6 md:pl-[78px]">
                        <p>
                          <span className="block text-[12px] text-muted">Kind</span>
                          {k}
                        </p>
                        <p>
                          <span className="block text-[12px] text-muted">Code</span>
                          <code className="num">{r.action}</code>
                        </p>
                        <p>
                          <span className="block text-[12px] text-muted">When</span>
                          {new Date(r.at).toLocaleString("en-GB")}
                        </p>
                        {r.detail ? (
                          <pre className="num max-h-48 overflow-auto rounded-[12px] border border-line bg-card p-3 text-[12.5px] leading-relaxed md:col-span-4">
                            {JSON.stringify(r.detail, null, 2)}
                          </pre>
                        ) : null}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
