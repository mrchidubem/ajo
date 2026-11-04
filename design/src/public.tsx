import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Brand } from "./shell";
import { Avatar, Button, Field, Icon, LinkButton, Ring, naira } from "./ui";
import { members, ringNow } from "./data";

const Hero = () => (
  <div className="rounded-2xl border border-line bg-card p-5 shadow-[0_40px_80px_-48px_rgb(0_0_0/0.4)] md:p-7">
    <div className="flex items-center justify-between text-[13px]"><span className="font-medium">Office circle</span><span className="text-muted">Cycle 3 of 5 · Due 28 Mar</span></div>
    <div className="mt-5 flex justify-center">
      <Ring size={300} weight={38} segs={ringNow} hotIndex={4} label="Ring of five members. Four have paid.">
        <p className="text-[12.5px] text-muted">Chi Eze receives</p>
        <p className="num text-[42px] leading-tight font-medium tracking-[-0.035em]">₦50,000</p>
        <p className="text-[12.5px] text-muted">4 of 5 paid</p>
      </Ring>
    </div>
    <ul className="mt-5 divide-y divide-line">
      {members.slice(2).map((m) => (
        <li key={m.name} className="flex items-center gap-2.5 py-2 text-[13.5px]"><Avatar name={m.name} size={24} /><span className="flex-1">{m.name}</span><span className={m.status === "Paid" ? "text-good" : "font-medium text-hot"}>{m.status === "Paid" ? "Paid" : "Due in 3 days"}</span></li>
      ))}
    </ul>
  </div>
);

const steps = [
  ["Agree the rules", "Set the amount, how often, and the order everyone receives in. It is fixed once the circle starts, so nobody can quietly change their turn."],
  ["Everyone pays through Paystack", "Each member pays their share by card or transfer. Ajo decides the amount, so nobody can pay ₦1 and be marked as paid."],
  ["The pot pays out once", "When the last member pays, the whole pot goes to whoever's turn it is. A retry can never pay anyone twice."],
];
const proof = [
  ["card", "Money that adds up", "Every kobo is recorded twice in a ledger no one can edit. If the books do not balance, the database refuses the entry."],
  ["list", "A statement for everyone", "Every member sees the same record: who paid, when, and where the pot went. There is nothing to argue about."],
  ["bell", "Reminders so nobody chases", "Ajo reminds each unpaid member 3 days and 1 day before the due date, so nobody has to be the debt collector."],
  ["lock", "Built like a bank app", "Signed payment confirmations, two-step sign-in, and a log of every sensitive action."],
];

export function Landing() {
  return (
    <div className="bg-card">
      <header className="sticky top-0 z-30 border-b border-line bg-card/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-4 md:px-8">
          <Brand />
          <nav aria-label="Site" className="hidden items-center gap-6 text-[14px] text-ink-2 md:flex"><a href="#how" className="hover:text-ink">How it works</a><a href="#trust" className="hover:text-ink">Why trust it</a><Link to="/home" className="hover:text-ink">Live demo</Link></nav>
          <div className="flex items-center gap-1.5"><LinkButton to="/signin" kind="ghost">Sign in</LinkButton><LinkButton to="/signup" kind="ink">Get started</LinkButton></div>
        </div>
      </header>
      <main>
        <section className="mx-auto grid max-w-[1200px] items-center gap-10 px-4 pt-10 pb-14 md:grid-cols-[1.15fr_0.85fr] md:gap-14 md:px-8 md:pt-20 md:pb-24">
          <div className="rise">
            <h1 className="text-[52px] leading-[0.98] font-semibold tracking-[-0.05em] md:text-[92px]">Ajo, without the awkward calls.</h1>
            <p className="mt-5 max-w-[50ch] text-[17px] leading-relaxed text-ink-2 md:mt-7 md:text-[20px]">Run your savings circle with fixed contributions, automatic reminders, and a record every member can check. The pot pays out exactly once.</p>
            <div className="mt-7 flex flex-wrap items-center gap-2.5 md:mt-9"><LinkButton to="/signup" kind="hot" size="l">Start a circle</LinkButton><LinkButton to="/home" kind="line" size="l">Try the live demo</LinkButton></div>
            <p className="mt-4 text-[13px] text-muted">No account needed for the demo. Currently in test mode: no real money moves.</p>
          </div>
          <div className="rise [animation-delay:90ms]"><Hero /></div>
        </section>

        <section id="how" className="border-t border-line bg-page">
          <div className="mx-auto max-w-[1200px] px-4 py-14 md:px-8 md:py-24">
            <h2 className="max-w-[18ch] text-[34px] leading-[1.05] font-semibold tracking-[-0.04em] md:text-[52px]">The ajo you know, with nothing left to trust blindly.</h2>
            <ol className="mt-9 grid gap-4 md:mt-12 md:grid-cols-3">
              {steps.map(([t, d], i) => (
                <li key={t} className="rounded-xl border border-line bg-card p-5 md:p-6">
                  <Ring size={44} weight={9} segs={Array.from({ length: 3 }, (_, k) => (k <= i ? "paid" : "due"))} label="" />
                  <h3 className="mt-5 text-[18px]">{t}</h3><p className="mt-1.5 text-[14.5px] leading-relaxed text-ink-2">{d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="trust" className="border-t border-line">
          <div className="mx-auto grid max-w-[1200px] gap-10 px-4 py-14 md:grid-cols-[0.9fr_1.1fr] md:gap-16 md:px-8 md:py-24">
            <h2 className="text-[34px] leading-[1.05] font-semibold tracking-[-0.04em] md:text-[52px]">Trust, but with receipts.</h2>
            <dl className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
              {proof.map(([ic, t, d]) => (<div key={t} className="border-t border-ink pt-4"><Icon name={ic!} /><dt className="mt-3 text-[16px] font-medium">{t}</dt><dd className="mt-1 text-[14.5px] leading-relaxed text-ink-2">{d}</dd></div>))}
            </dl>
          </div>
        </section>

        <section className="bg-ink text-white">
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-6 px-4 py-14 md:px-8 md:py-20">
            <h2 className="max-w-[16ch] text-[34px] leading-[1.05] font-semibold tracking-[-0.04em] md:text-[52px]">Your circle deserves better than a WhatsApp group.</h2>
            <Link to="/signup" className="inline-flex min-h-12 items-center rounded-lg bg-white px-6 text-[15px] font-medium text-ink hover:bg-sunk">Start a circle</Link>
          </div>
        </section>
      </main>
      <footer className="border-t border-line"><div className="mx-auto flex max-w-[1200px] flex-wrap justify-between gap-3 px-4 py-6 text-[13px] text-muted md:px-8"><span>Ajo runs in Paystack test mode and never holds real money.</span><span>A live launch would need a licensed payments partner.</span></div></footer>
    </div>
  );
}

function AuthFrame({ title, sub, children, foot }: { title: string; sub: string; children: ReactNode; foot: ReactNode }) {
  return (
    <div className="grid min-h-svh bg-card md:grid-cols-[1fr_1fr]">
      <div className="flex flex-col px-5 py-6 md:px-12 md:py-8">
        <Link to="/" aria-label="Ajo home"><Brand /></Link>
        <div className="rise mx-auto my-auto w-full max-w-[380px] py-10">
          <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.035em]">{title}</h1>
          <p className="mt-1.5 mb-6 text-[15px] text-ink-2">{sub}</p>
          {children}
          <p className="mt-6 text-[14px] text-ink-2">{foot}</p>
        </div>
      </div>
      <div className="hidden flex-col justify-between overflow-hidden bg-ink p-12 text-white md:flex">
        <p className="max-w-[20ch] text-[34px] leading-[1.1] font-medium tracking-[-0.03em]">Every kobo in, every kobo out, on one record.</p>
        <div className="-mr-32 -mb-40 self-end"><div className="rounded-full bg-white p-3"><Ring size={460} weight={60} segs={ringNow} hotIndex={4} label=""><p className="num text-[56px] font-medium tracking-[-0.04em] text-ink">₦50,000</p></Ring></div></div>
      </div>
    </div>
  );
}

export function SignIn() {
  const nav = useNavigate();
  return (
    <AuthFrame title="Welcome back" sub="Sign in to see your circles." foot={<>New to Ajo? <Link to="/signup" className="font-medium underline">Create an account</Link></>}>
      <form className="grid gap-3.5" onSubmit={(e) => { e.preventDefault(); nav("/verify"); }}>
        <Field label="Email" type="email" autoComplete="email" defaultValue="efe@example.ng" />
        <Field label="Password" type="password" autoComplete="current-password" defaultValue="demo-password" />
        <div className="text-right"><Link to="/forgot" className="text-[13px] underline">Forgot password?</Link></div>
        <Button kind="ink" size="l" type="submit">Continue</Button>
      </form>
    </AuthFrame>
  );
}
export function SignUp() {
  const nav = useNavigate();
  return (
    <AuthFrame title="Create your account" sub="Start a circle, or join one you were invited to." foot={<>Already have an account? <Link to="/signin" className="font-medium underline">Sign in</Link></>}>
      <form className="grid gap-3.5" onSubmit={(e) => { e.preventDefault(); nav("/verify"); }}>
        <Field label="Full name" autoComplete="name" defaultValue="Efe Okon" />
        <Field label="Email" type="email" autoComplete="email" defaultValue="efe@example.ng" />
        <Field label="Password" type="password" autoComplete="new-password" hint="At least 10 characters" defaultValue="demo-password" />
        <Button kind="ink" size="l" type="submit">Send my code</Button>
      </form>
    </AuthFrame>
  );
}
export function Verify() {
  const nav = useNavigate();
  const [code, setCode] = useState("482913");
  return (
    <AuthFrame title="Check your email" sub="We sent a 6-digit code to efe@example.ng. It expires in 10 minutes." foot={<>Nothing yet? <button type="button" className="font-medium underline">Send it again</button></>}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); nav("/home"); }}>
        <label htmlFor="code" className="text-[13px] font-medium">Code</label>
        <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} className="num -mt-2.5 min-h-14 w-full min-w-0 rounded-lg border border-line-2 px-2 text-center font-mono text-[24px] tracking-[0.3em] outline-none focus:border-ink" />
        <Button kind="ink" size="l" type="submit">Verify and continue</Button>
      </form>
    </AuthFrame>
  );
}
export function Forgot() {
  const [sent, setSent] = useState(false);
  return (
    <AuthFrame title="Reset your password" sub={sent ? "If that email has an account, a reset link is on its way. It expires in 30 minutes." : "Enter your email and we'll send a reset link."} foot={<Link to="/signin" className="font-medium underline">Back to sign in</Link>}>
      {!sent && <form className="grid gap-3.5" onSubmit={(e) => { e.preventDefault(); setSent(true); }}><Field label="Email" type="email" autoComplete="email" defaultValue="efe@example.ng" /><Button kind="ink" size="l" type="submit">Send reset link</Button></form>}
    </AuthFrame>
  );
}
export function Join() {
  return (
    <div className="grid min-h-svh place-items-center bg-page px-4 py-8">
      <div className="rise w-full max-w-[460px]">
        <Link to="/" className="mb-5 block" aria-label="Ajo home"><Brand /></Link>
        <div className="overflow-hidden rounded-2xl border border-line bg-card">
          <div className="p-6">
            <p className="text-[14px] text-ink-2"><b className="font-medium text-ink">Ngozi Bello</b> invited you to join</p>
            <h1 className="mt-1 text-[32px] leading-tight font-semibold tracking-[-0.035em]">Lekki traders</h1>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-y border-line bg-page p-6 text-[14px]">
            {[["You pay", `${naira(5_000_000)} / month`], ["You receive", `${naira(50_000_000)}, once`], ["Members", "7 of 10 joined"], ["First payment", "1 April"]].map(([k, v]) => (<div key={k}><dt className="text-[12.5px] text-muted">{k}</dt><dd className="num mt-0.5 font-medium">{v}</dd></div>))}
          </dl>
          <div className="p-6">
            <p className="text-[13.5px] leading-relaxed text-ink-2">By joining, you agree to pay {naira(5_000_000)} every month for 10 months. Your turn to receive is set when the circle starts.</p>
            <LinkButton to="/circles/forming" kind="ink" size="l" className="mt-4 w-full">Join this circle</LinkButton>
            <p className="mt-3 text-center text-[12.5px] text-muted">This invite expires in 7 days.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
