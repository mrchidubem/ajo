import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, longDate, naira, statementCsvUrl } from "./api";
import { useAuth } from "./main";
import { Alert, Avatar, Button, errorText, Skeleton, StatusPill, useLoad } from "./ui";

type Member = { userId: string; name: string; position: number; status: string; overdue: boolean };
type Cycle = { id: string; number: number; due_on: string; status: string; recipient_id: string; recipient_name: string; paid_out_at: string | null };
type Detail = {
  circle: { id: string; name: string; status: string; contribution_minor: number; frequency: string; max_members: number; starts_on: string; poolBalanceMinor: number; isOwner: boolean };
  members: Member[];
  cycles: Cycle[];
  current: (Cycle & { paidCount: number; memberCount: number; potMinor: number; myStatus: string }) | null;
};

/** One key per member per cycle, kept across reloads, so pressing Pay again can never start a second payment. */
function payKey(cycleId: string) {
  const k = `ajo:pay:${cycleId}`;
  try {
    let v = sessionStorage.getItem(k);
    if (!v) {
      v = crypto.randomUUID();
      sessionStorage.setItem(k, v);
    }
    return v;
  } catch {
    return crypto.randomUUID();
  }
}

export function CirclePage() {
  const { id = "" } = useParams();
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const returning = params.get("paid");
  const { data, error, reload } = useLoad(() => api<Detail>(`/circles/${id}`), [id]);
  const [confirming, setConfirming] = useState(!!returning);
  const [timedOut, setTimedOut] = useState(false);
  const tries = useRef(0);

  // back from Paystack: the URL proves nothing, so wait for the server to confirm through the webhook
  useEffect(() => {
    if (!returning || !data) return;
    if (data.current?.myStatus === "paid" || data.circle.status === "finished" || !data.current || data.current.status !== "open") {
      setConfirming(false);
      return;
    }
    if (tries.current >= 15) {
      setConfirming(false);
      setTimedOut(true);
      return;
    }
    const t = setTimeout(() => {
      tries.current += 1;
      reload();
    }, 2000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returning, data]);

  if (error) return <div className="mx-auto mt-6 grid max-w-md gap-3"><Alert>{errorText(error)}</Alert><Link to="/circles" className="text-brand underline">Back to your circles</Link></div>;
  if (!data) return <div className="grid gap-4 md:grid-cols-[1.15fr_0.85fr]"><Skeleton className="h-80" /><Skeleton className="h-80" /></div>;
  const { circle, members, cycles, current } = data;
  const forming = circle.status === "forming";

  return (
    <div className="rise">
      <Link to="/circles" className="inline-flex min-h-10 items-center gap-1.5 text-[14px] text-ink-2 hover:text-ink"><span aria-hidden>←</span> Your circles</Link>
      <div className="mt-1 mb-5 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[32px] leading-tight md:text-[40px]">{circle.name}</h1>
        <p className="text-[14px] text-ink-2">{naira(circle.contribution_minor)} / {circle.frequency === "weekly" ? "week" : "month"} · {members.length} {members.length === 1 ? "member" : "members"}</p>
      </div>
      {returning && confirming && <div className="mb-4"><Alert tone="warn">Confirming your payment with Paystack…</Alert></div>}
      {returning && !confirming && !timedOut && current?.myStatus === "paid" && <div className="mb-4"><Alert tone="good">Payment confirmed. Your receipt is on its way.</Alert></div>}
      {returning && !confirming && !timedOut && current?.myStatus !== "paid" && current?.status !== "open" && <div className="mb-4"><Alert tone="good">Payment confirmed.</Alert></div>}
      {timedOut && <div className="mb-4"><Alert tone="warn">Paystack has not confirmed this payment yet. If you paid, it will show here shortly. Nothing is lost, and you will not be charged twice.</Alert></div>}

      <div className="grid items-start gap-5 md:grid-cols-[1.15fr_0.85fr]">
        <div className="grid gap-5">
          {forming ? <FormingPanel d={data} onChange={reload} /> : <PotCard d={data} meId={me!.id} onPaidReturn={() => setParams({})} />}
          {!forming && <Schedule cycles={cycles} members={members} current={current} amount={circle.contribution_minor} />}
        </div>
        <div className="grid gap-5">
          <section className="rounded-[24px] bg-tile p-5 md:p-6" aria-label="Members">
            <h2 className="text-[20px]">Members</h2>
            <ul className="mt-2">
              {members.map((m) => (
                <li key={m.userId} className="flex items-center gap-3 border-b border-line py-3 last:border-0">
                  <Avatar name={m.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">{m.name}{m.userId === me!.id && <span className="font-normal text-muted"> (you)</span>}</p>
                    <p className="text-[13px] text-muted">{forming ? `Turn ${m.position}` : current?.recipient_id === m.userId && circle.status !== "finished" ? "Receives this cycle" : `Turn ${m.position}`}</p>
                  </div>
                  {!forming && circle.status !== "finished" && <StatusPill status={m.status} overdue={m.overdue} />}
                </li>
              ))}
            </ul>
          </section>
          {!forming && (
            <Link to={`/circles/${id}/statement`} className="group flex items-center justify-between rounded-[24px] bg-tile p-5 transition-colors hover:bg-tile-2 md:p-6">
              <span>
                <span className="block text-[14px] text-ink-2">In the pool now</span>
                <span className="num mt-1 block text-[28px] leading-none font-medium tracking-[-0.03em]">{naira(circle.poolBalanceMinor)}</span>
                <span className="mt-2 block text-[14px] font-medium text-brand">See every naira in the statement</span>
              </span>
              <span aria-hidden className="text-[22px] text-muted transition-transform group-hover:translate-x-1">→</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function PotCard({ d, meId, onPaidReturn }: { d: Detail; meId: string; onPaidReturn: () => void }) {
  const { circle, current } = d;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  if (!current) return null;
  const finished = circle.status === "finished";
  const pct = current.memberCount ? (current.paidCount / current.memberCount) * 100 : 0;
  const mine = current.recipient_id === meId;
  const pay = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ authorizationUrl: string }>(`/cycles/${current.id}/contributions`, { method: "POST", headers: { "idempotency-key": payKey(current.id) } });
      onPaidReturn();
      window.location.assign(r.authorizationUrl);
    } catch (x) {
      setErr(x as Error);
      setBusy(false);
    }
  };
  return (
    <section className="pot rounded-[28px] p-6 md:p-8" aria-label="This cycle">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-white/85">
        <span>{finished ? "Circle complete" : `Cycle ${current.number} of ${current.memberCount}`}</span>
        {!finished && <span>Due {longDate(current.due_on)}</span>}
      </div>
      {finished ? (
        <>
          <p className="mt-6 text-[34px] leading-tight tracking-[-0.03em]">Everyone has received the pot.</p>
          <p className="mt-2 text-[15px] text-white/85">The statement shows every naira, from the first payment to the last payout.</p>
        </>
      ) : (
        <>
          <p className="num mt-6 text-[52px] leading-none font-medium tracking-[-0.04em] md:text-[68px]">{naira(current.potMinor)}</p>
          <p className="mt-3 text-[16px] text-white/90">{current.status === "paid_out" ? "paid" : "goes"} to {mine ? "you" : current.recipient_name}{current.status === "open" ? " when everyone has paid" : current.status === "paying" ? ": sending now" : ""}</p>
          <div className="mt-7 h-1.5 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-valuenow={current.paidCount} aria-valuemin={0} aria-valuemax={current.memberCount} aria-label="Members paid">
            <div className="h-full rounded-full bg-white transition-[width] duration-700" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-[14px] text-white/85">{current.paidCount} of {current.memberCount} paid</p>
          <div className="mt-6">
            {current.status === "open" && current.myStatus !== "paid" && (
              <button onClick={pay} disabled={busy} aria-busy={busy} className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-[16px] font-semibold text-brand-ink transition-colors hover:bg-white/90 disabled:opacity-70 sm:w-auto">
                {busy && <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />}
                Pay {naira(circle.contribution_minor)}
              </button>
            )}
            {current.status === "open" && current.myStatus === "paid" && <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2.5 text-[15px] font-medium"><span aria-hidden>✓</span> You have paid this cycle</p>}
          </div>
          {err && <div className="mt-4"><Alert>{errorText(err)}</Alert></div>}
        </>
      )}
    </section>
  );
}

function FormingPanel({ d, onChange }: { d: Detail; onChange: () => void }) {
  const { circle, members } = d;
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<Error | null>(null);
  const [copied, setCopied] = useState(false);
  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setErr(null);
    try {
      await fn();
    } catch (x) {
      setErr(x as Error);
    } finally {
      setBusy(null);
    }
  };
  const invite = () => run("invite", async () => {
    const r = await api<{ url: string }>(`/circles/${circle.id}/invites`, { method: "POST" });
    setLink(r.url);
  });
  const copy = async () => {
    await navigator.clipboard.writeText(link!).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  const move = (i: number, by: -1 | 1) => run("order", async () => {
    const ids = members.map((m) => m.userId);
    const [x] = ids.splice(i, 1);
    ids.splice(i + by, 0, x!);
    await api(`/circles/${circle.id}/order`, { method: "PUT", body: { userIds: ids } });
    onChange();
  });
  const start = () => run("start", async () => {
    await api(`/circles/${circle.id}/start`, { method: "POST" });
    onChange();
  });
  return (
    <section className="rounded-[28px] bg-tile p-6 md:p-8">
      <p className="text-[14px] text-ink-2">Forming · {members.length} of {circle.max_members} members</p>
      <p className="num mt-3 text-[44px] leading-none font-medium tracking-[-0.04em]">{naira(circle.contribution_minor * members.length)}</p>
      <p className="mt-2 text-[15px] text-ink-2">pot per cycle at the current size · first payment {longDate(circle.starts_on)}</p>
      {!circle.isOwner ? (
        <p className="mt-6 text-[14px] text-ink-2">The owner starts the circle when everyone has joined. The payout order is fixed at the start.</p>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button kind="ghost" busy={busy === "invite"} onClick={invite}>Create invite link</Button>
            <Button busy={busy === "start"} disabled={members.length < 2} onClick={start}>Start circle</Button>
          </div>
          {members.length < 2 && <p className="mt-2 text-[13px] text-muted">Invite at least one more member to start.</p>}
          {link && (
            <div className="mt-4 rounded-xl bg-white p-3">
              <p className="text-[13px] text-muted">Valid for 7 days. Share it with the people you trust.</p>
              <div className="mt-2 flex items-center gap-2">
                <input readOnly aria-label="Invite link" value={link} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded-lg bg-tile px-3 py-2 font-mono text-[13px]" />
                <Button kind="quiet" onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
              </div>
            </div>
          )}
          {members.length > 1 && (
            <div className="mt-6">
              <h2 className="text-[17px]">Payout order</h2>
              <ol className="mt-2">
                {members.map((m, i) => (
                  <li key={m.userId} className="flex items-center gap-2 border-b border-line py-2 last:border-0">
                    <span className="num w-6 text-[14px] text-muted">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-[15px]">{m.name}</span>
                    <button aria-label={`Move ${m.name} up`} disabled={i === 0 || !!busy} onClick={() => move(i, -1)} className="grid size-10 place-items-center rounded-full hover:bg-tile-2 disabled:opacity-30">↑</button>
                    <button aria-label={`Move ${m.name} down`} disabled={i === members.length - 1 || !!busy} onClick={() => move(i, 1)} className="grid size-10 place-items-center rounded-full hover:bg-tile-2 disabled:opacity-30">↓</button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
      {err && <div className="mt-4"><Alert>{errorText(err)}</Alert></div>}
    </section>
  );
}

function Schedule({ cycles, members, current, amount }: { cycles: Cycle[]; members: Member[]; current: Detail["current"]; amount: number }) {
  const rows = members.map((m, i) => ({ m, cycle: cycles[i] ?? null, n: i + 1 }));
  return (
    <section className="rounded-[24px] border border-line p-5 md:p-6" aria-label="Payout schedule">
      <h2 className="text-[20px]">Who receives when</h2>
      <ol className="mt-3">
        {rows.map(({ m, cycle, n }) => {
          const done = cycle?.status === "paid_out";
          const now = cycle && current?.id === cycle.id && !done;
          return (
            <li key={m.userId} className="flex items-center gap-3 border-b border-line py-3 last:border-0">
              <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold ${done ? "bg-brand text-white" : now ? "bg-brand-tint text-brand-ink ring-2 ring-brand" : "bg-tile-2 text-ink-2"}`}>{done ? "✓" : n}</span>
              <span className="min-w-0 flex-1 truncate text-[15px]">{m.name}</span>
              <span className="num text-right text-[13px] text-ink-2">{done ? `Paid ${longDate(cycle!.paid_out_at!)}` : now ? `Now · due ${longDate(cycle!.due_on)}` : "Later"}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-[13px] text-muted">Each member pays {naira(amount)} every cycle and receives once.</p>
    </section>
  );
}

type Line = { created_at: string; kind: string; memo: string; reference: string; amount_minor: number; balance_minor: number };
export function Statement() {
  const { id = "" } = useParams();
  const circle = useLoad(() => api<Detail>(`/circles/${id}`), [id]);
  const { data, error } = useLoad(() => api<{ lines: Line[]; balanceMinor: number }>(`/circles/${id}/statement`), [id]);
  if (error) return <div className="mx-auto mt-6 max-w-md"><Alert>{errorText(error)}</Alert></div>;
  if (!data) return <Skeleton className="h-96" />;
  const money = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${naira(Math.abs(n))}`;
  return (
    <div className="rise mx-auto max-w-[860px]">
      <Link to={`/circles/${id}`} className="inline-flex min-h-10 items-center gap-1.5 text-[14px] text-ink-2 hover:text-ink"><span aria-hidden>←</span> {circle.data?.circle.name ?? "Back"}</Link>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight">Statement</h1>
          <p className="mt-1 text-[15px] text-ink-2">Every movement in and out of the pool, from the ledger.</p>
        </div>
        <div className="sm:text-right">
          <p className="text-[13px] text-muted">In the pool</p>
          <p className="num text-[28px] leading-none font-medium tracking-[-0.03em]">{naira(data.balanceMinor)}</p>
        </div>
      </div>
      {data.lines.length === 0 ? (
        <div className="mt-6 rounded-[24px] bg-tile px-6 py-12 text-center text-[15px] text-ink-2">Nothing yet. The first payment will appear here.</div>
      ) : (
        <>
          <table className="mt-6 w-full border-collapse text-[14px]">
            <caption className="sr-only">Ledger lines for this circle</caption>
            <thead className="hidden sm:table-header-group">
              <tr className="border-b border-line-strong text-left text-[13px] text-muted">
                <th scope="col" className="py-2 pr-3 font-medium">Date</th><th scope="col" className="py-2 pr-3 font-medium">Description</th><th scope="col" className="py-2 pr-3 text-right font-medium">Amount</th><th scope="col" className="py-2 text-right font-medium">Balance</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l) => (
                <tr key={`${l.reference}`} className="grid grid-cols-[1fr_auto] gap-x-3 border-b border-line py-3 sm:table-row">
                  <td className="col-start-1 row-start-2 text-[13px] text-muted sm:py-3 sm:pr-3 sm:text-[14px]">{longDate(l.created_at)}</td>
                  <td className="col-start-1 row-start-1 font-medium sm:py-3 sm:pr-3 sm:font-normal">{l.memo}</td>
                  <td className={`num col-start-2 row-start-1 text-right font-medium sm:py-3 sm:pr-3 ${l.amount_minor > 0 ? "text-brand" : ""}`}>{money(l.amount_minor)}</td>
                  <td className="num col-start-2 row-start-2 text-right text-[13px] text-muted sm:py-3 sm:text-[14px] sm:text-ink-2">{naira(l.balance_minor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <a href={statementCsvUrl(id)} download className="mt-5 inline-flex min-h-11 items-center rounded-full border border-line-strong px-5 text-[15px] hover:bg-tile">Download CSV</a>
        </>
      )}
    </div>
  );
}
