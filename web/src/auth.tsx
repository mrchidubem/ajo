import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError } from "./api";
import { useAuth } from "./main";
import { Alert, Avatar, Button, errorText, Field, Logo, TestMode } from "./ui";

// a local path only: never bounce a signed-in person to another site
const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/circles");

export function Landing() {
  const people = [["Ada Obi", true], ["Bola Ade", true], ["Chi Eze", true], ["Dayo Musa", true], ["Efe Okon", false]] as const;
  return (
    <div className="min-h-svh bg-white">
      <header className="mx-auto flex h-16 max-w-[1120px] items-center justify-between px-4 md:px-6">
        <Logo />
        <div className="flex items-center gap-2">
          <Link to="/signin" className="rounded-full px-4 py-2 text-[15px] text-ink-2 hover:bg-tile">Sign in</Link>
          <Link to="/signup" className="rounded-full bg-brand px-4 py-2 text-[15px] font-medium text-white hover:bg-brand-2">Get started</Link>
        </div>
      </header>
      <main className="mx-auto grid max-w-[1120px] items-center gap-12 px-4 pt-8 pb-16 md:grid-cols-[1.1fr_0.9fr] md:gap-16 md:px-6 md:pt-16 md:pb-24">
        <div className="rise">
          <TestMode />
          <h1 className="mt-5 text-[44px] leading-[1.03] tracking-[-0.045em] md:text-[72px]">Group savings you can <span className="serif">check.</span></h1>
          <p className="mt-5 max-w-[46ch] text-[17px] leading-relaxed text-ink-2 md:text-[19px]">Ajo has always run on trust, chat messages and memory. Here every member pays the same amount, one member takes the pot each cycle, and every naira can be proven.</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link to="/signup" className="inline-flex min-h-12 items-center rounded-full bg-brand px-6 text-[16px] font-medium text-white hover:bg-brand-2">Start a circle</Link>
            <Link to="/signin" className="inline-flex min-h-12 items-center rounded-full border border-line-strong px-6 text-[16px] hover:bg-tile">I have an account</Link>
          </div>
          <dl className="mt-12 grid max-w-[520px] gap-5 border-t border-line pt-6 sm:grid-cols-3">
            {[["A shared ledger", "Every member sees every kobo in and out."], ["Paid exactly once", "A retry can never pay anyone twice."], ["Reminders", "Sent 3 days and 1 day before the due date."]].map(([t, d]) => (
              <div key={t}><dt className="text-[14px] font-medium">{t}</dt><dd className="mt-1 text-[13px] leading-relaxed text-muted">{d}</dd></div>
            ))}
          </dl>
        </div>
        <div className="rise [animation-delay:120ms]" aria-hidden>
          <div className="pot rounded-[28px] p-6 md:p-8">
            <div className="flex items-center justify-between text-[14px] text-white/80"><span>Office circle · Cycle 3</span><span>Due 28 Mar</span></div>
            <p className="num mt-6 text-[52px] leading-none font-medium tracking-[-0.04em] md:text-[64px]">₦50,000</p>
            <p className="mt-2 text-[15px] text-white/85">goes to Chi Eze when everyone has paid</p>
            <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-white/20"><div className="h-full w-4/5 rounded-full bg-white" /></div>
            <p className="mt-2 text-[13px] text-white/80">4 of 5 paid</p>
          </div>
          <ul className="mx-3 -mt-3 rounded-b-[22px] border border-t-0 border-line bg-white px-5 pt-6 pb-2 shadow-[0_24px_50px_-34px_rgb(0_0_0/0.3)]">
            {people.map(([n, paid]) => (
              <li key={n} className="flex items-center gap-3 border-b border-line py-2.5 text-[14px] last:border-0">
                <Avatar name={n} size={30} /><span className="flex-1">{n}</span>
                <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${paid ? "bg-brand-tint text-brand-ink" : "bg-tile-2 text-ink-2"}`}>{paid ? "Paid" : "Due"}</span>
              </li>
            ))}
          </ul>
        </div>
      </main>
    </div>
  );
}

function AuthFrame({ title, sub, children, foot }: { title: string; sub: string; children: ReactNode; foot: ReactNode }) {
  return (
    <div className="grid min-h-svh place-items-center bg-tile px-4 py-8">
      <div className="rise w-full max-w-[420px]">
        <Link to="/" className="mb-6 inline-block" aria-label="Ajo home"><Logo /></Link>
        <div className="rounded-[24px] bg-white p-6 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_24px_50px_-34px_rgb(0_0_0/0.25)] md:p-8">
          <h1 className="text-[28px] leading-tight">{title}</h1>
          <p className="mt-1.5 mb-6 text-[15px] text-ink-2">{sub}</p>
          {children}
        </div>
        <p className="mt-5 text-center text-[14px] text-ink-2">{foot}</p>
      </div>
    </div>
  );
}

export function SignUp() {
  const { refresh } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [ticket, setTicket] = useState<string | null>(null);
  const [f, setF] = useState({ name: "", email: "", password: "", code: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | Error | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const fieldErr = (k: string) => (err instanceof ApiError ? err.field(k) : undefined);
  const next = safeNext(params.get("next"));

  const start = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ ticket: string }>("/auth/signup", { method: "POST", body: { name: f.name, email: f.email, password: f.password } });
      setTicket(r.ticket);
    } catch (x) {
      setErr(x as Error);
    } finally {
      setBusy(false);
    }
  };
  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/auth/verify", { method: "POST", body: { ticket, code: f.code } });
      await refresh();
      nav(next, { replace: true });
    } catch (x) {
      setErr(x as Error);
      setBusy(false);
    }
  };
  const inline = err instanceof ApiError && err.fields.length > 0;

  if (ticket)
    return (
      <AuthFrame title="Check your email" sub={`We sent a 6-digit code to ${f.email}. It expires in 10 minutes.`} foot={<button className="underline" onClick={() => setTicket(null)}>Use a different email</button>}>
        <form onSubmit={verify} className="grid gap-4" noValidate>
          <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={f.code} onChange={set("code")} error={fieldErr("code")} className="tracking-[0.3em]" />
          {err && !inline && <Alert>{errorText(err)}</Alert>}
          <Button busy={busy} full>Verify and continue</Button>
        </form>
      </AuthFrame>
    );

  return (
    <AuthFrame title="Create your account" sub="Start a savings circle or join one you were invited to." foot={<>Already have an account? <Link to={`/signin?next=${encodeURIComponent(next)}`} className="font-medium text-brand underline">Sign in</Link></>}>
      <form onSubmit={start} className="grid gap-4" noValidate>
        <Field label="Your name" name="name" autoComplete="name" value={f.name} onChange={set("name")} error={fieldErr("name")} />
        <Field label="Email" name="email" type="email" autoComplete="email" value={f.email} onChange={set("email")} error={fieldErr("email")} />
        <Field label="Password" name="password" type="password" autoComplete="new-password" hint="At least 10 characters" value={f.password} onChange={set("password")} error={fieldErr("password")} />
        {err && !inline && <Alert>{errorText(err)}</Alert>}
        <Button busy={busy} full>Send my code</Button>
      </form>
    </AuthFrame>
  );
}

export function SignIn() {
  const { refresh } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [f, setF] = useState({ email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  const next = safeNext(params.get("next"));
  const go = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/auth/signin", { method: "POST", body: f });
      await refresh();
      nav(next, { replace: true });
    } catch (x) {
      setErr(x as Error);
      setBusy(false);
    }
  };
  return (
    <AuthFrame title="Welcome back" sub="Sign in to see your circles." foot={<>New to Ajo? <Link to={`/signup?next=${encodeURIComponent(next)}`} className="font-medium text-brand underline">Create an account</Link></>}>
      <form onSubmit={go} className="grid gap-4" noValidate>
        <Field label="Email" name="email" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        {err && <Alert>{errorText(err)}</Alert>}
        <Button busy={busy} full>Sign in</Button>
      </form>
    </AuthFrame>
  );
}
