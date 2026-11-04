import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, clearCsrf, longDate, naira, toKobo } from "./api";
import { useAuth } from "./main";
import { Alert, Button, errorText, Field, Select, Skeleton, useLoad } from "./ui";

type CircleRow = {
  id: string; name: string; contribution_minor: number; frequency: string; max_members: number; status: string; members: number;
  cycle_number: number | null; due_on: string | null; recipient_name: string | null; paid_count: number; i_paid: boolean; starts_on: string;
};

export function Dashboard() {
  const { me } = useAuth();
  const { data, error, reload } = useLoad(() => api<{ circles: CircleRow[] }>("/circles"), []);
  return (
    <div className="rise">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[15px] text-ink-2">Hello, {me?.name.split(" ")[0]}</p>
          <h1 className="mt-1 text-[34px] leading-tight md:text-[44px]">Your <span className="serif">circles</span></h1>
        </div>
        <Link to="/circles/new" className="inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-[15px] font-medium text-white hover:bg-brand-2">New circle</Link>
      </div>
      <div className="mt-7">
        {error ? (
          <div className="grid max-w-md gap-3"><Alert>{errorText(error)}</Alert><Button kind="quiet" onClick={reload}>Try again</Button></div>
        ) : !data ? (
          <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-52" /><Skeleton className="h-52" /></div>
        ) : data.circles.length === 0 ? (
          <div className="rounded-[24px] bg-tile px-6 py-12 text-center">
            <h2 className="text-[24px]">No circles yet</h2>
            <p className="mx-auto mt-2 max-w-[42ch] text-[15px] text-ink-2">Create one and invite your people, or open the invite link someone sent you.</p>
            <Link to="/circles/new" className="mt-5 inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-[15px] font-medium text-white hover:bg-brand-2">Create a circle</Link>
          </div>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {data.circles.map((c) => {
              const running = c.status === "running";
              const pct = running && c.members ? (c.paid_count / c.members) * 100 : 0;
              return (
                <li key={c.id}>
                  <Link to={`/circles/${c.id}`} className="group block h-full rounded-[24px] bg-tile p-5 transition-colors hover:bg-tile-2 md:p-6">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-[21px] leading-tight">{c.name}</h2>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium ${running ? (c.i_paid ? "bg-brand-tint text-brand-ink" : "bg-warn-tint text-warn") : "bg-tile-2 text-ink-2"}`}>
                        {c.status === "forming" ? "Forming" : c.status === "finished" ? "Finished" : c.i_paid ? "You paid" : "You owe"}
                      </span>
                    </div>
                    <p className="num mt-5 text-[32px] leading-none font-medium tracking-[-0.03em]">{naira(c.contribution_minor)}<span className="ml-1.5 text-[14px] font-normal tracking-normal text-muted">/ {c.frequency === "weekly" ? "week" : "month"}</span></p>
                    {running ? (
                      <>
                        <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></div>
                        <p className="mt-2 text-[13px] text-ink-2">Cycle {c.cycle_number}: {c.paid_count} of {c.members} paid · {c.recipient_name} receives · due {longDate(c.due_on!)}</p>
                      </>
                    ) : (
                      <p className="mt-5 text-[13px] text-ink-2">{c.status === "forming" ? `${c.members} of ${c.max_members} members · starts ${longDate(c.starts_on)}` : `${c.members} members · every member has received`}</p>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export function NewCircle() {
  const nav = useNavigate();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ name: "", amount: "", frequency: "monthly", maxMembers: "5", startsOn: today });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | Error | null>(null);
  const [local, setLocal] = useState<string | undefined>();
  const kobo = toKobo(f.amount);
  const n = Number(f.maxMembers);
  const go = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!kobo) return setLocal("Enter an amount, like 10,000");
    setLocal(undefined);
    setBusy(true);
    try {
      const r = await api<{ id: string }>("/circles", { method: "POST", body: { name: f.name, contributionMinor: kobo, frequency: f.frequency, maxMembers: n, startsOn: f.startsOn } });
      nav(`/circles/${r.id}`, { replace: true });
    } catch (x) {
      setErr(x as Error);
      setBusy(false);
    }
  };
  const fe = (k: string) => (err instanceof ApiError ? err.field(k) : undefined);
  const inline = err instanceof ApiError && err.fields.length > 0;
  return (
    <div className="rise mx-auto grid max-w-[920px] gap-8 md:grid-cols-[1.2fr_0.8fr]">
      <div>
        <h1 className="text-[34px] leading-tight">New <span className="serif">circle</span></h1>
        <p className="mt-1.5 text-[15px] text-ink-2">Everyone pays the same amount. One member takes the pot each cycle.</p>
        <form onSubmit={go} className="mt-6 grid gap-4" noValidate>
          <Field label="Circle name" placeholder="Office circle" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={fe("name")} />
          <Field label="Each member pays (₦)" inputMode="decimal" placeholder="10,000" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} error={local ?? fe("contributionMinor")} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="How often" value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })}><option value="monthly">Monthly</option><option value="weekly">Weekly</option></Select>
            <Field label="Members" type="number" min={2} max={50} value={f.maxMembers} onChange={(e) => setF({ ...f, maxMembers: e.target.value })} error={fe("maxMembers")} />
          </div>
          <Field label="First payment due" type="date" min={today} value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} error={fe("startsOn")} />
          {err && !inline && <Alert>{errorText(err)}</Alert>}
          <div className="mt-1 flex gap-3"><Button busy={busy}>Create circle</Button><Link to="/circles" className="inline-flex min-h-11 items-center rounded-full px-4 text-[15px] text-ink-2 hover:bg-tile">Cancel</Link></div>
        </form>
      </div>
      <aside className="pot self-start rounded-[24px] p-6" aria-live="polite">
        <p className="text-[14px] text-white/80">Each cycle's pot</p>
        <p className="num mt-3 text-[40px] leading-none font-medium tracking-[-0.03em]">{kobo && n >= 2 ? naira(kobo * n) : "₦0"}</p>
        <p className="mt-3 text-[14px] leading-relaxed text-white/85">{kobo && n >= 2 ? `${n} members × ${naira(kobo)}. The circle runs for ${n} ${f.frequency === "weekly" ? "weeks" : "months"}, and each member receives once.` : "Enter the amount and the number of members."}</p>
      </aside>
    </div>
  );
}

export function Join() {
  const { token = "" } = useParams();
  const nav = useNavigate();
  const { data, error } = useLoad(() => api(`/invites/${encodeURIComponent(token)}`), [token]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  const accept = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ id: string }>(`/invites/${encodeURIComponent(token)}/accept`, { method: "POST" });
      nav(`/circles/${r.id}`, { replace: true });
    } catch (x) {
      setErr(x as Error);
      setBusy(false);
    }
  };
  if (error) return <div className="mx-auto mt-8 grid max-w-md gap-4"><Alert>{errorText(error)}</Alert><Link to="/circles" className="text-brand underline">Go to your circles</Link></div>;
  if (!data) return <Skeleton className="mx-auto h-64 max-w-md" />;
  const c = data.circle;
  const closed = c.status !== "forming" || c.members >= c.max_members;
  return (
    <div className="rise mx-auto max-w-md">
      <div className="pot rounded-[24px] p-6">
        <p className="text-[14px] text-white/80">{c.owner_name} invited you to</p>
        <h1 className="mt-1 text-[30px] leading-tight">{c.name}</h1>
        <p className="num mt-5 text-[40px] leading-none font-medium tracking-[-0.03em]">{naira(c.contribution_minor)}<span className="ml-1.5 text-[15px] font-normal tracking-normal text-white/80">/ {c.frequency === "weekly" ? "week" : "month"}</span></p>
        <p className="mt-3 text-[14px] text-white/85">{c.members} of {c.max_members} members · first payment {longDate(c.starts_on)}</p>
      </div>
      <p className="mt-5 text-[14px] leading-relaxed text-ink-2">By joining you agree to pay {naira(c.contribution_minor)} every {c.frequency === "weekly" ? "week" : "month"} until every member has received the pot once.</p>
      <div className="mt-5 grid gap-3">
        {err && <Alert>{errorText(err)}</Alert>}
        {c.already_member ? <Link to={`/circles/${c.id}`} className="inline-flex min-h-11 items-center justify-center rounded-full bg-brand px-5 font-medium text-white">Open the circle</Link> : closed ? <Alert tone="warn">This circle is no longer taking members.</Alert> : <Button busy={busy} full onClick={accept}>Join this circle</Button>}
      </div>
    </div>
  );
}

const BANKS = [["044", "Access Bank"], ["011", "First Bank"], ["058", "GTBank"], ["50211", "Kuda"], ["50515", "Moniepoint"], ["999992", "OPay"], ["033", "UBA"], ["057", "Zenith Bank"]];

export function Settings() {
  const { me, refresh } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ bankCode: me?.payoutAccount?.bankCode ?? "", accountNumber: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | Error | null>(null);
  const [saved, setSaved] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setSaved(false);
    try {
      await api("/users/me/payout-account", { method: "PUT", body: f });
      await refresh();
      setSaved(true);
      setF({ ...f, accountNumber: "" });
    } catch (x) {
      setErr(x as Error);
    } finally {
      setBusy(false);
    }
  };
  const out = async () => {
    await api("/auth/signout", { method: "POST" }).catch(() => {});
    clearCsrf();
    await refresh();
    nav("/");
  };
  const fe = (k: string) => (err instanceof ApiError ? err.field(k) : undefined);
  return (
    <div className="rise mx-auto max-w-[560px]">
      <h1 className="text-[34px] leading-tight">Settings</h1>
      <section className="mt-6 rounded-[24px] bg-tile p-5 md:p-6">
        <h2 className="text-[20px]">Your account</h2>
        <p className="mt-2 text-[15px]">{me?.name}</p>
        <p className="text-[14px] text-ink-2">{me?.email}</p>
      </section>
      <section className="mt-4 rounded-[24px] bg-tile p-5 md:p-6">
        <h2 className="text-[20px]">Where your payout goes</h2>
        <p className="mt-1 text-[14px] text-ink-2">{me?.payoutAccount ? `Currently the account ending ${me.payoutAccount.last4}.` : "Add the account your turn in a circle is paid to."}</p>
        <form onSubmit={save} className="mt-4 grid gap-4" noValidate>
          <Select label="Bank" value={f.bankCode} onChange={(e) => setF({ ...f, bankCode: e.target.value })} error={fe("bankCode")}>
            <option value="">Choose a bank</option>
            {BANKS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </Select>
          <Field label="Account number" inputMode="numeric" maxLength={10} value={f.accountNumber} onChange={(e) => setF({ ...f, accountNumber: e.target.value })} error={fe("accountNumber")} />
          {err && !(err instanceof ApiError && err.fields.length) && <Alert>{errorText(err)}</Alert>}
          {saved && <Alert tone="good">Saved.</Alert>}
          <div><Button busy={busy}>Save account</Button></div>
        </form>
      </section>
      <div className="mt-6"><Button kind="ghost" onClick={out}>Sign out</Button></div>
    </div>
  );
}
