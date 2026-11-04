import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Brand } from "./shell";
import { Button, Field, LinkButton, NameRing, Seats, Stamp, naira } from "./ui";
import { members } from "./data";

const names = members.map((m) => m.name);

const steps = [
  ["Agree the rules.", "The amount, how often, and who receives when. Fixed once the circle starts, so nobody quietly changes their turn."],
  ["Everyone pays.", "By card or transfer through Paystack. Ajo sets the amount, so nobody pays ₦1 and gets marked as paid."],
  ["The pot goes out once.", "When the last name is stamped, the whole pot goes to whoever's turn it is. A retry can never pay anyone twice."],
];
const proof = [
  ["No one can edit the book.", "Every kobo is written twice in a ledger that only ever grows. If the books don't balance, the database refuses the entry."],
  ["Everyone reads the same page.", "Who paid, when, and where the pot went. There's nothing left to argue about."],
  ["Nobody plays debt collector.", "Ajo reminds each unpaid member 3 days and 1 day before the due date, so you don't have to."],
  ["Locked like a bank app.", "Signed payment confirmations, two-step sign-in, and a log of every sensitive action."],
];

export function Landing() {
  return (
    <div className="overflow-x-clip bg-white">
      <header className="sticky top-0 z-30 border-b-2 border-ink bg-white">
        <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-3 px-4 md:px-10">
          <Brand />
          <nav aria-label="Site" className="hidden items-center gap-7 text-[15px] font-semibold [font-stretch:112%] md:flex"><a href="#how" className="hover:text-hot">How it works</a><a href="#trust" className="hover:text-hot">Why trust it</a><Link to="/home" className="hover:text-hot">Live demo</Link></nav>
          <div className="flex items-center gap-4"><Link to="/signin" className="text-[15px] font-semibold hover:text-hot">Sign in</Link><LinkButton to="/signup" kind="ink">Get started</LinkButton></div>
        </div>
      </header>
      <main>
        <section className="relative mx-auto max-w-[1320px] px-4 pt-8 pb-12 md:px-10 md:pt-10 md:pb-20">
          <h1 className="display rise text-[58px] md:text-[clamp(84px,9.4vw,150px)]">Ajo, without the <span className="text-hot">wahala.</span></h1>
          <div className="mt-8 grid items-start gap-10 md:mt-8 md:grid-cols-[1fr_0.9fr] md:gap-16">
            <div>
              <p className="max-w-[34ch] text-[20px] leading-snug md:text-[27px]">Fixed contributions. Reminders nobody has to send. A book every member can check. And a pot that pays out exactly once.</p>
              <div className="mt-7 flex flex-wrap gap-3"><LinkButton to="/signup" kind="hot" size="l">Start a circle</LinkButton><LinkButton to="/home" kind="line" size="l">Try the live demo</LinkButton></div>
              <p className="type mt-5 text-[14px] text-muted">No account needed for the demo. Test mode: no real money moves.</p>
            </div>
            <NameRing names={names} unpaid={[4]} size={500} label="A ring made of five names. Four are solid. Efe is an outline because Efe has not paid.">
              <p className="tiny-caps text-muted">Chi Eze receives</p>
              <p className="display my-2 text-[48px] sm:text-[66px]">₦50,000</p>
              <p className="tiny-caps text-hot">Waiting on Efe</p>
            </NameRing>
          </div>
        </section>

        <section id="how" className="border-t-2 border-ink">
          <div className="mx-auto max-w-[1320px] px-4 py-12 md:px-10 md:py-20">
            <h2 className="display max-w-[15ch] text-[40px] md:text-[80px]">The ajo you know. Nothing left to trust blindly.</h2>
            <ol className="mt-10 grid border-t-2 border-ink md:mt-16 md:grid-cols-3">
              {steps.map(([t, d], i) => (<li key={t} className="border-b border-line py-6 md:border-b-0 md:border-l md:px-7 md:py-8 md:first:border-l-0 md:first:pl-0"><span className="type text-[15px] text-muted">{i + 1}.</span><h3 className="mt-3 text-[25px] leading-tight">{t}</h3><p className="mt-3 text-[16px] leading-relaxed text-ink-2">{d}</p></li>))}
            </ol>
          </div>
        </section>

        <section id="trust" className="border-t-2 border-ink bg-sunk">
          <div className="mx-auto grid max-w-[1320px] items-center gap-10 px-4 py-12 md:grid-cols-[1fr_1fr] md:gap-20 md:px-10 md:py-20">
            <div>
              <h2 className="display text-[40px] md:text-[80px]">Trust, but with receipts.</h2>
              <dl className="mt-8 border-t-2 border-ink">{proof.map(([t, d]) => (<div key={t} className="border-b border-line-2/15 py-4"><dt className="text-[19px] font-bold [font-stretch:112%]">{t}</dt><dd className="mt-1 text-[15.5px] leading-relaxed text-ink-2">{d}</dd></div>))}</dl>
            </div>
            <div className="torn mx-auto w-full max-w-[420px] rotate-[1.4deg] bg-white p-6 shadow-[0_30px_50px_-30px_rgb(0_0_0/0.45)]">
              <div className="flex items-center justify-between"><Brand /><span className="type text-[13px]">Nº 8F2C41</span></div>
              <div className="relative mt-5 border-y-2 border-ink py-5"><p className="type text-[13px] text-muted">Office circle, cycle 3</p><p className="display mt-2 text-[56px]">₦10,000</p><div className="absolute right-0 bottom-3"><Stamp size="m" r={-12}>PAID</Stamp></div></div>
              <dl className="type mt-3 text-[14px]">{[["From", "Dayo Musa"], ["Date", "21 Mar 2026, 07:55"], ["Pool now", "₦40,000"]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 border-b border-dashed border-line py-2"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>))}</dl>
            </div>
          </div>
        </section>

        <section className="bg-ink text-white">
          <div className="mx-auto max-w-[1320px] px-4 py-14 md:px-10 md:py-24">
            <h2 className="display text-[44px] md:text-[clamp(72px,10vw,150px)]">Your circle deserves better than a WhatsApp group.</h2>
            <Link to="/signup" className="mt-8 inline-flex min-h-14 items-center bg-white px-7 text-[17px] font-semibold text-ink [font-stretch:112%] transition-colors hover:bg-hot hover:text-white">Start a circle</Link>
          </div>
        </section>
      </main>
      <footer className="border-t-2 border-ink"><div className="type mx-auto flex max-w-[1320px] flex-wrap justify-between gap-3 px-4 py-6 text-[13.5px] text-muted md:px-10"><span>Ajo runs in Paystack test mode and never holds real money.</span><span>A live launch would need a licensed payments partner.</span></div></footer>
    </div>
  );
}

function AuthFrame({ title, sub, children, foot }: { title: string; sub: string; children: ReactNode; foot: ReactNode }) {
  return (
    <div className="grid min-h-svh bg-card md:grid-cols-[1fr_1fr]">
      <div className="flex flex-col px-5 py-6 md:px-12 md:py-8">
        <Link to="/" aria-label="Ajo home"><Brand /></Link>
        <div className="rise mx-auto my-auto w-full max-w-[380px] py-10">
          <h1 className="display text-[44px]">{title}</h1>
          <p className="mt-3 mb-7 text-[16px] text-ink-2">{sub}</p>
          {children}
          <p className="mt-6 text-[14px] text-ink-2">{foot}</p>
        </div>
      </div>
      <div className="hidden flex-col justify-between overflow-hidden bg-ink p-12 text-white md:flex">
        <p className="display max-w-[11ch] text-[64px]">Every kobo, on one page.</p>
        <div className="-mr-44 -mb-52 w-[640px] self-end"><NameRing light names={names} unpaid={[4]} size={640} label=""><p className="display text-[72px] text-white">₦50,000</p></NameRing></div>
      </div>
    </div>
  );
}

export function SignIn() {
  const nav = useNavigate();
  return (
    <AuthFrame title="Welcome back" sub="Sign in to see your circles." foot={<>New to Ajo? <Link to="/signup" className="font-medium underline">Create an account</Link></>}>
      <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); nav("/verify"); }}>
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
      <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); nav("/verify"); }}>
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
        <label htmlFor="code" className="tiny-caps">Code</label>
        <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} className="type -mt-2.5 min-h-16 w-full min-w-0 border-0 border-b-2 border-ink bg-transparent px-0 text-[36px] tracking-[0.3em] outline-none focus:border-hot" />
        <Button kind="ink" size="l" type="submit">Verify and continue</Button>
      </form>
    </AuthFrame>
  );
}
export function Forgot() {
  const [sent, setSent] = useState(false);
  return (
    <AuthFrame title="Reset your password" sub={sent ? "If that email has an account, a reset link is on its way. It expires in 30 minutes." : "Enter your email and we'll send a reset link."} foot={<Link to="/signin" className="font-medium underline">Back to sign in</Link>}>
      {!sent && <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); setSent(true); }}><Field label="Email" type="email" autoComplete="email" defaultValue="efe@example.ng" /><Button kind="ink" size="l" type="submit">Send reset link</Button></form>}
    </AuthFrame>
  );
}
export function Join() {
  return (
    <div className="grid min-h-svh place-items-center bg-ink px-4 py-8">
      <div className="rise w-full max-w-[480px]">
        <div className="torn bg-white p-6 md:p-8">
          <div className="flex items-center justify-between"><Brand /><span className="type text-[13px]">INVITATION</span></div>
          <p className="mt-7 text-[16px]">Ngozi Bello wants you in</p>
          <h1 className="display mt-2 text-[52px]">Lekki traders</h1>
          <dl className="type mt-6 border-t-2 border-ink text-[15px]">
            {[["You pay", `${naira(5_000_000)} / month`], ["You receive", `${naira(50_000_000)}, once`], ["First payment", "1 April"]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 border-b border-dashed border-line py-2.5"><dt className="text-muted">{k}</dt><dd className="text-right font-bold">{v}</dd></div>))}
          </dl>
          <div className="mt-4 flex items-center justify-between gap-3"><Seats total={10} paid={7} /><span className="type text-[14px] text-muted">7 of 10 joined</span></div>
          <p className="mt-5 text-[14px] leading-relaxed text-ink-2">By joining, you agree to pay {naira(5_000_000)} every month for 10 months. Your turn to receive is set when the circle starts.</p>
          <LinkButton to="/circles/forming" kind="hot" size="l" className="mt-5 w-full">Join this circle</LinkButton>
          <p className="type mt-3 text-center text-[13px] text-muted">This invite expires in 7 days.</p>
        </div>
      </div>
    </div>
  );
}
