import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { members } from "./data";
import { LangToggle, useLang } from "./lang";
import { Brand } from "./shell";
import { Button, Field, LinkButton, NameRing, Seats, Stamp, naira } from "./ui";

const names = members.map((m) => m.name);

/** The real app, running live inside a device on the website. */
function LiveScreen({ src, w, h, title }: { src: string; w: number; h: number; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / w);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);
  return (
    <div ref={box} aria-hidden className="relative w-full overflow-hidden bg-white" style={{ aspectRatio: `${w} / ${h}` }}>
      {scale > 0 && <iframe title={title} src={src} width={w} height={h} loading="lazy" tabIndex={-1} scrolling="no" style={{ border: 0, transform: `scale(${scale})`, transformOrigin: "0 0", pointerEvents: "none" }} />}
    </div>
  );
}
const Phone = ({ src, className = "" }: { src: string; className?: string }) => (
  <div className={`rounded-[46px] bg-[#1b1b1d] p-[10px] shadow-[0_0_0_1px_rgb(255_255_255/0.18),0_50px_90px_-30px_rgb(0_0_0/0.75)] ${className}`}>
    <div className="overflow-hidden rounded-[37px]"><LiveScreen src={src} w={390} h={844} title="Ajo on a phone" /></div>
  </div>
);

// ---------- The scroll story: one pot, told by scrolling ----------
const beats = ["Five people. One pot.", "Ada pays first.", "Bola pays. Nobody had to call.", "Chi pays too, like everybody else.", "Dayo pays from the bus.", "Efe pays last. That closes the ring.", "₦50,000 goes to Chi. Once."];
function Story() {
  const sec = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = sec.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const p = Math.min(1, Math.max(0, -r.top / (r.height - window.innerHeight)));
        setStep(Math.min(6, Math.floor(p * 7)));
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const paidCount = Math.min(step, 5);
  const unpaid = [0, 1, 2, 3, 4].filter((i) => i >= paidCount);
  return (
    <section ref={sec} id="how" aria-label="How one cycle works" className="relative h-[520svh] bg-white">
      <div className="sticky top-0 flex h-svh items-center overflow-hidden">
        <div className="mx-auto grid w-full max-w-[1320px] items-center gap-4 px-4 md:grid-cols-[1fr_0.9fr] md:gap-16 md:px-10">
          <div className="order-2 md:order-1">
            <p className="tiny-caps text-muted">One cycle, start to finish</p>
            <h2 key={step} className="display rise mt-3 min-h-[2.9em] text-[38px] md:mt-4 md:min-h-[1.9em] md:text-[clamp(52px,6vw,92px)]">{beats[step]}</h2>
            <ol className="mt-4 hidden border-t-2 border-ink md:block">
              {members.map((m, i) => (
                <li key={m.name} className="flex min-h-[46px] items-center justify-between border-b border-line text-[16px]">
                  <span className={`font-semibold ${i < paidCount ? "" : "text-muted"}`}>{m.name}</span>
                  {i < paidCount ? <Stamp key={`${i}-paid`} r={[-7, 4, -3, 6, -9][i]} land>PAID</Stamp> : <span className="tiny-caps text-muted">Waiting</span>}
                </li>
              ))}
            </ol>
          </div>
          <div className="order-1 mx-auto w-full max-w-[min(100%,46svh)] md:order-2 md:max-w-[min(100%,78svh)]">
            <NameRing names={names} unpaid={unpaid} size={600} label={`${paidCount} of 5 have paid.`}>
              <p className="tiny-caps text-muted">{step >= 6 ? "Sent to Chi Eze" : "In the pot"}</p>
              <p className="display my-2 text-[34px] sm:text-[52px] md:text-[64px]">{naira(paidCount * 1_000_000)}</p>
              {step >= 6 ? <div className="mt-1"><Stamp key="sent" size="m" r={-9} land>SENT</Stamp></div> : <p className="tiny-caps text-muted">{paidCount} of 5 paid</p>}
            </NameRing>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- The old way vs. Ajo ----------
function OldWay() {
  return (
    <section className="border-t-2 border-ink bg-sunk">
      <div className="mx-auto max-w-[1320px] px-4 py-14 md:px-10 md:py-24">
        <h2 className="display max-w-[14ch] text-[40px] md:text-[80px]">You know this notebook.</h2>
        <div className="mt-10 grid items-start gap-10 md:mt-16 md:grid-cols-2 md:gap-14">
          <figure>
            <div className="notebook hand rotate-[-1.4deg] shadow-[0_24px_40px_-26px_rgb(0_0_0/0.5)]" role="img" aria-label="A handwritten notebook page with crossed-out figures and question marks.">
              <p className="text-[38px]">Ajo, February</p>
              <p>Ada 10k paid</p>
              <p>Bola 10k <s>paid</s> says e don send</p>
              <p>Chi 5k, balance next week??</p>
              <p>Dayo <span className="text-[#b3261e]">ask again</span></p>
              <p>Efe paid but no alert</p>
              <p className="mt-[34px]">Total <s>50k</s> <s>35k</s> 40k? <span className="text-[#b3261e]">check</span></p>
            </div>
            <figcaption className="mt-6 text-[17px] leading-snug"><b className="font-bold">The old way.</b> One book, one person's memory, and a long argument on WhatsApp.</figcaption>
          </figure>
          <figure>
            <div className="rotate-[0.8deg] bg-white p-5 shadow-[0_24px_40px_-26px_rgb(0_0_0/0.5)] md:p-7">
              <div className="flex items-center justify-between"><Brand /><span className="type text-[14px]">CYCLE 2 OF 5</span></div>
              <ol className="mt-4 border-t-2 border-ink">
                {members.map((m, i) => (<li key={m.name} className="flex min-h-[50px] items-center justify-between gap-3 border-b border-line"><span className="text-[16px] font-semibold">{m.name}</span><Stamp r={[-7, 4, -3, 6, -9][i]}>PAID</Stamp></li>))}
              </ol>
              <div className="mt-4 flex items-baseline justify-between"><span className="type text-[15px]">Total</span><span className="display text-[34px]">₦50,000</span></div>
            </div>
            <figcaption className="mt-6 text-[17px] leading-snug"><b className="font-bold">With Ajo.</b> Same people. Nothing to argue about.</figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}

const features = [
  ["Autopay", "Set it once and never be the late one."],
  ["Reminders", "3 days and 1 day before. Nobody plays debt collector."],
  ["Member records", "See who pays on time before you join their circle."],
  ["Receipts", "One for every payment, ready to download."],
  ["The statement", "Every kobo, in order, from a ledger no one can edit."],
  ["Pidgin", "The whole point is that everybody understands it."],
];

export function Landing() {
  const { t } = useLang();
  return (
    <div className="overflow-x-clip bg-white">
      <section className="relative overflow-clip bg-ink text-white">
        <header className="relative z-20 mx-auto flex h-20 max-w-[1320px] items-center justify-between gap-3 px-4 md:px-10">
          <Brand light />
          <nav aria-label="Site" className="hidden items-center gap-7 text-[15px] font-semibold [font-stretch:112%] lg:flex"><a href="#how" className="hover:text-[#ff7a52]">How it works</a><a href="#trust" className="hover:text-[#ff7a52]">Why trust it</a><Link to="/home" className="hover:text-[#ff7a52]">Live demo</Link></nav>
          <div className="flex items-center gap-3"><span className="hidden sm:block"><LangToggle light /></span><Link to="/signin" className="text-[15px] font-semibold hover:text-[#ff7a52]">Sign in</Link></div>
        </header>
        <div className="relative z-10 mx-auto max-w-[1320px] px-4 pt-3 md:px-10 md:pt-5">
          <h1 className="display text-[56px] md:text-[clamp(72px,8.6vw,136px)]">{t("Ajo, without the ", "Ajo wey no get ")}<span className="text-[#ff5a2e]">wahala.</span></h1>
          <p className="mt-5 max-w-[36ch] text-[18px] leading-snug md:mt-6 md:text-[23px]">{t("Fixed contributions. Reminders nobody has to send. A book every member can check. A pot that pays out exactly once.", "Everybody pay the same money. Nobody go dey chase anybody. Everybody fit check the book. And the pot go reach who e suppose reach, one time.")}</p>
          <div className="mt-6 flex flex-wrap gap-3 md:mt-7">
            <Link to="/signup" className="inline-flex min-h-14 items-center bg-[#c9320f] px-7 text-[17px] font-semibold [font-stretch:112%] transition-colors hover:bg-white hover:text-ink">{t("Start a circle", "Start your ajo")}</Link>
            <Link to="/home" className="inline-flex min-h-14 items-center border-2 border-white px-7 text-[17px] font-semibold [font-stretch:112%] transition-colors hover:bg-white hover:text-ink">{t("Try the live demo", "Try am first")}</Link>
          </div>
          <p className="type mt-4 text-[14px] text-white/80">No account needed for the demo. Test mode: no real money moves.</p>
        </div>
        <div className="relative mt-8 md:mt-4">
          <img src="/img/market-hero.webp" alt="A crowded open-air market under red and white umbrellas, printed as a black and white halftone with the umbrellas in vermilion." width={2400} height={1400} className="block h-[56svh] min-h-[340px] w-full object-cover object-[50%_40%] md:h-[60svh]" />
          <div aria-hidden className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-ink to-transparent md:h-32" />
        </div>
        <div className="relative z-10 mx-auto -mt-[42%] w-[66%] max-w-[300px] pb-10 sm:-mt-64 lg:absolute lg:top-[86px] lg:right-[max(40px,calc((100vw-1320px)/2+40px))] lg:mt-0 lg:w-[23vw] lg:max-w-[340px] lg:pb-0" style={{ perspective: 1400 }}>
          <div style={{ transform: "rotateY(-11deg) rotateX(3deg) rotateZ(2deg)", transformStyle: "preserve-3d" }}><Phone src="/circles/office" /></div>
        </div>
      </section>

      <Story />
      <OldWay />

      <section className="relative overflow-clip bg-ink text-white">
        <img src="/img/market-street.webp" alt="" width={2400} height={1100} loading="lazy" className="block h-[70svh] min-h-[420px] w-full object-cover" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink via-ink/55 to-ink/10" />
        <div className="absolute inset-x-0 bottom-0"><div className="mx-auto max-w-[1320px] px-4 pb-10 md:px-10 md:pb-16"><h2 className="display max-w-[15ch] text-[42px] md:text-[clamp(64px,8.4vw,128px)]">Ajo always ran on trust. Now the trust has a receipt.</h2></div></div>
      </section>

      <section className="border-b-2 border-ink">
        <div className="mx-auto max-w-[1320px] px-4 py-14 md:px-10 md:py-24">
          <h2 className="display max-w-[16ch] text-[40px] md:text-[80px]">A real product. Not a spreadsheet with a logo.</h2>
          <div className="mt-10 md:mt-14"><div className="border-2 border-ink bg-white shadow-[0_40px_70px_-44px_rgb(0_0_0/0.6)]"><div className="type flex h-9 items-center gap-2 border-b-2 border-ink px-3 text-[13px]">ajo.app/home</div><LiveScreen src="/home" w={1440} h={860} title="Ajo on a computer" /></div></div>
          <ul className="mt-10 grid border-t-2 border-ink sm:grid-cols-2 lg:grid-cols-3">
            {features.map(([h, d]) => (<li key={h} className="border-b border-line py-5 sm:pr-8"><h3 className="text-[21px]">{h}</h3><p className="mt-1 text-[15.5px] leading-relaxed text-ink-2">{d}</p></li>))}
          </ul>
        </div>
      </section>

      <section id="trust" className="bg-sunk">
        <div className="mx-auto grid max-w-[1320px] items-center gap-10 px-4 py-14 md:grid-cols-[1fr_1fr] md:gap-20 md:px-10 md:py-24">
          <div>
            <h2 className="display text-[40px] md:text-[80px]">Why anybody should trust it.</h2>
            <dl className="mt-8 border-t-2 border-ink">{[["No one can edit the book.", "Every kobo is written twice in a ledger that only ever grows. If the books don't balance, the database refuses the entry."], ["The browser doesn't decide the amount.", "The circle does. Nobody pays ₦1 and gets marked as paid."], ["A retry can't pay twice.", "One claim, one reference. Run the payout a hundred times and it still pays once."], ["Paystack's word gets checked.", "Every confirmation is signature-checked, then verified again before it counts."]].map(([h, d]) => (<div key={h} className="border-b border-ink/15 py-4"><dt className="text-[19px] font-bold [font-stretch:112%]">{h}</dt><dd className="mt-1 text-[15.5px] leading-relaxed text-ink-2">{d}</dd></div>))}</dl>
          </div>
          <div className="torn mx-auto w-full max-w-[420px] rotate-[1.4deg] bg-white p-6 shadow-[0_30px_50px_-30px_rgb(0_0_0/0.45)]">
            <div className="flex items-center justify-between"><Brand /><span className="type text-[13px]">Nº 8F2C41</span></div>
            <div className="relative mt-5 border-y-2 border-ink py-5"><p className="type text-[13px] text-muted">Office circle, cycle 3</p><p className="display mt-2 text-[56px]">₦10,000</p><div className="absolute right-0 bottom-3"><Stamp size="m" r={-12}>PAID</Stamp></div></div>
            <dl className="type mt-3 text-[14px]">{[["From", "Dayo Musa"], ["Date", "21 Mar 2026, 07:55"], ["Pool now", "₦40,000"]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 border-b border-dashed border-line py-2"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>))}</dl>
          </div>
        </div>
      </section>

      <section className="bg-hot text-white">
        <div className="mx-auto max-w-[1320px] px-4 py-14 md:px-10 md:py-24">
          <h2 className="display text-[44px] md:text-[clamp(72px,10vw,150px)]">Your circle deserves better than a WhatsApp group.</h2>
          <Link to="/signup" className="mt-8 inline-flex min-h-14 items-center bg-white px-7 text-[17px] font-semibold text-ink [font-stretch:112%] transition-colors hover:bg-ink hover:text-white">Start a circle</Link>
        </div>
      </section>
      <footer className="bg-white"><div className="type mx-auto grid max-w-[1320px] gap-2 px-4 py-6 text-[13.5px] text-muted md:px-10"><span>Ajo runs in Paystack test mode and never holds real money. A live launch would need a licensed payments partner.</span><span>Market photographs: Zouzou Wizman, CC BY 2.0, printed as halftones by Ajo.</span></div></footer>
    </div>
  );
}

function AuthFrame({ title, sub, children, foot }: { title: string; sub: string; children: ReactNode; foot: ReactNode }) {
  return (
    <div className="grid min-h-svh bg-white md:grid-cols-[1fr_1fr]">
      <div className="flex flex-col px-5 py-6 md:px-12 md:py-8">
        <Link to="/" aria-label="Ajo home"><Brand /></Link>
        <div className="rise mx-auto my-auto w-full max-w-[380px] py-10">
          <h1 className="display text-[44px]">{title}</h1>
          <p className="mt-3 mb-7 text-[16px] text-ink-2">{sub}</p>
          {children}
          <p className="mt-6 text-[14px] text-ink-2">{foot}</p>
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-ink p-12 text-white md:block">
        <img src="/img/market-hero.webp" alt="" className="absolute inset-0 size-full object-cover object-[32%_30%]" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink/10 via-ink/30 to-ink/90" />
        <p className="display relative max-w-[10ch] text-[64px]">Every kobo, on one page.</p>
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
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); nav("/welcome"); }}>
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
