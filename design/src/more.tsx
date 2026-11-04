import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LangToggle } from "./lang";
import { Brand } from "./shell";
import { Avatar, Badge, Button, Field, Icon, LinkButton, Page, Seats, Stamp, naira } from "./ui";

// ---------- First run: three questions, then you're in ----------
export function Welcome() {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(true);
  const titles = ["Where should your pot land?", "Never be the late one.", "Read it how you speak."];
  const subs = ["When it's your turn, this is the account we send your pot to. We check the name with your bank.", "Turn on autopay and your share goes out on the due date. You can switch it off any time.", "Everything in Ajo can read in plain English or in Pidgin."];
  return (
    <div className="flex min-h-svh flex-col bg-white px-5 py-6 md:px-12 md:py-8">
      <div className="flex items-center justify-between gap-3"><Brand /><Seats total={3} paid={step + 1} /></div>
      <div key={step} className="rise mx-auto my-auto w-full max-w-[640px] py-10">
        <p className="tiny-caps text-muted">Question {step + 1} of 3</p>
        <h1 className="display mt-3 text-[44px] md:text-[72px]">{titles[step]}</h1>
        <p className="mt-4 max-w-[46ch] text-[17px] leading-relaxed text-ink-2">{subs[step]}</p>
        <div className="mt-8">
          {step === 0 && <div className="grid gap-5 sm:grid-cols-2"><Field label="Bank" defaultValue="GTBank" /><Field label="Account number" inputMode="numeric" placeholder="10 digits" defaultValue="0123456789" /></div>}
          {step === 1 && (
            <button type="button" role="switch" aria-checked={auto} onClick={() => setAuto(!auto)} className="flex w-full items-center justify-between gap-4 border-y-2 border-ink py-4 text-left">
              <span><span className="block text-[18px] font-bold [font-stretch:112%]">Pay automatically</span><span className="block text-[14px] text-muted">From your saved card, on each due date</span></span>
              <span className={`relative h-8 w-14 shrink-0 transition-colors ${auto ? "bg-hot" : "bg-line"}`}><span className={`absolute top-1 size-6 bg-white transition-all ${auto ? "left-7" : "left-1"}`} /></span>
            </button>
          )}
          {step === 2 && <LangToggle />}
        </div>
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <Button kind="hot" size="l" onClick={() => (step === 2 ? nav("/home") : setStep(step + 1))}>{step === 2 ? "Take me in" : "Continue"} <Icon name="arrow" /></Button>
          {step < 2 && <button type="button" onClick={() => setStep(step + 1)} className="text-[15px] font-semibold underline underline-offset-4">Do this later</button>}
        </div>
      </div>
    </div>
  );
}

// ---------- A member's record ----------
export function Person() {
  const record = [1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
  const onTime = record.filter(Boolean).length;
  return (
    <div className="rise mx-auto max-w-[1000px]">
      <Link to="/circles/office" className="text-[14px] font-semibold underline underline-offset-4">Office circle</Link>
      <div className="mt-6 flex flex-wrap items-center gap-5"><Avatar name="Chi Eze" size={92} /><div><h1 className="display text-[44px] md:text-[72px]">Chi Eze</h1><p className="mt-2 text-[15px] text-ink-2">In your Office circle. Receives this cycle.</p></div></div>
      <section className="mt-10 border-t-2 border-ink pt-5">
        <p className="tiny-caps text-muted">Paid on time</p>
        <p className="display mt-2 text-[64px] md:text-[96px]">{onTime} of {record.length}</p>
        <div className="mt-5 flex flex-wrap gap-1.5" role="img" aria-label={`${onTime} of ${record.length} payments on time`}>{record.map((ok, i) => <span key={i} className={`block size-5 border md:size-7 ${ok ? "border-ink bg-ink" : "border-hot bg-hot"}`} />)}</div>
        <p className="mt-3 text-[14px] text-muted">One box per payment, oldest first. Red was late.</p>
      </section>
      <dl className="mt-10 grid gap-x-8 border-t-2 border-ink sm:grid-cols-3">{[["Circles finished", "2"], ["Pots received", "2"], ["With Ajo since", "Jan 2026"]].map(([k, v]) => (<div key={k} className="border-b border-line py-4"><dt className="tiny-caps text-muted">{k}</dt><dd className="mt-1 text-[22px] font-bold [font-stretch:112%]">{v}</dd></div>))}</dl>
      <p className="mt-6 max-w-[60ch] text-[14px] leading-relaxed text-muted">Only people who share a circle with Chi can see this, and it only shows payment dates. Never bank details.</p>
    </div>
  );
}

// ---------- What's coming ----------
const months = [
  { m: "March", rows: [{ d: "22", what: "Okon family thrift", note: "You paid", amt: 2_500_000, kind: "done" }, { d: "28", what: "Office circle", note: "You owe. Chi Eze is waiting.", amt: 1_000_000, kind: "owe" }, { d: "29", what: "Okon family thrift", note: "Autopay", amt: 2_500_000, kind: "auto" }] },
  { m: "April", rows: [{ d: "1", what: "Lekki traders", note: "First payment", amt: 5_000_000, kind: "owe" }, { d: "28", what: "Office circle", note: "Dayo Musa receives", amt: 1_000_000, kind: "plain" }] },
  { m: "May", rows: [{ d: "28", what: "Office circle", note: "Your turn. The pot comes to you.", amt: 5_000_000, kind: "get" }] },
];
export function Calendar() {
  return (
    <Page title="What's coming" sub="Every payment and every pot, in order.">
      <div className="grid gap-10">
        {months.map((mo) => (
          <section key={mo.m}>
            <h2 className="text-[22px]">{mo.m}</h2>
            <ul className="mt-3 border-t-2 border-ink">
              {mo.rows.map((r) => (
                <li key={mo.m + r.d + r.what} className={`grid grid-cols-[60px_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-3 md:grid-cols-[96px_minmax(0,1fr)_auto] ${r.kind === "get" ? "bg-ink px-3 text-white md:px-4" : ""}`}>
                  <span className={`display text-[34px] md:text-[52px] ${r.kind === "owe" ? "text-hot" : ""}`}>{r.d}</span>
                  <span className="min-w-0"><span className="block truncate text-[17px] font-bold [font-stretch:112%]">{r.what}</span><span className={`block text-[14px] ${r.kind === "get" ? "text-white/85" : r.kind === "owe" ? "text-hot" : "text-muted"}`}>{r.note}</span></span>
                  <span className="flex flex-col items-end gap-1"><span className="num text-[18px] font-bold">{r.kind === "get" ? "+" : ""}{naira(r.amt)}</span>{r.kind === "done" && <Stamp r={-5}>PAID</Stamp>}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}

// ---------- Help ----------
const faqs = [
  ["What happens if someone doesn't pay?", "The pot waits. Ajo never pays out part of a pot. Everyone can see who is late, the owner is told, and Ajo keeps reminding that member until they pay."],
  ["Can I be charged twice by pressing Pay twice?", "No. Pressing again brings back the same payment. If a charge ever does go through twice, it isn't counted in the circle, and it is flagged for a refund."],
  ["Who holds the money?", "In this version, nobody. Ajo runs in Paystack test mode, so no real money moves. A live launch would need a licensed payments partner."],
  ["Can the owner change the rules after we start?", "No. The amount and the payout order are fixed once a circle starts. That's the point."],
  ["What if a payout fails?", "The money goes back to the pool, the owner is told, and Ajo tries again with the same reference, so it can't be paid twice."],
  ["Can anyone change the statement?", "No. The ledger only ever grows. A correction is a new line, in plain view."],
];
export function Help() {
  const [sent, setSent] = useState(false);
  return (
    <Page title="Ask anything." sub="Straight answers about your money.">
      <div className="grid gap-10 lg:grid-cols-[1.5fr_1fr] lg:gap-16">
        <div className="border-t-2 border-ink">
          {faqs.map(([q, a], i) => (
            <details key={q} open={i === 0} className="group border-b border-line">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[18px] font-bold [font-stretch:112%] group-open:text-hot [&::-webkit-details-marker]:hidden">{q}<Icon name="plus" className="transition-transform group-open:rotate-45" /></summary>
              <p className="max-w-[60ch] pb-4 text-[16px] leading-relaxed text-ink-2">{a}</p>
            </details>
          ))}
        </div>
        <section className="border-t-2 border-ink pt-4">
          <h2 className="text-[22px]">Something wrong with a payment?</h2>
          {sent ? (
            <div className="mt-5" role="status"><Stamp size="m" r={-5} land>RECEIVED</Stamp><p className="mt-4 text-[15px] text-ink-2">We've logged it, with the payment attached. We'll reply by email.</p></div>
          ) : (
            <form className="mt-5 grid gap-5" onSubmit={(e) => { e.preventDefault(); setSent(true); }}>
              <Field label="Payment reference" placeholder="ajo_8f2c41" />
              <Field label="What happened?" placeholder="In your own words" />
              <div><Button kind="ink" size="l" type="submit">Report it</Button></div>
            </form>
          )}
        </section>
      </div>
    </Page>
  );
}

// ---------- The emails people actually receive ----------
const Mail = ({ subject, children }: { subject: string; children: React.ReactNode }) => (
  <article className="flex flex-col border-2 border-ink">
    <header className="border-b-2 border-ink p-3"><p className="type text-[13px] text-muted">From: Ajo &lt;no-reply@ajo.app&gt;</p><h2 className="mt-1 text-[15px] leading-snug">{subject}</h2></header>
    <div className="p-4 md:p-5"><div className="flex items-center justify-between"><Brand /></div>{children}</div>
  </article>
);
export function Emails() {
  return (
    <Page title="What lands in your inbox" sub="The same voice, and the same stamp, outside the app.">
      <div className="grid items-start gap-5 md:grid-cols-3">
        <Mail subject="₦10,000 for Office circle is due in 3 days">
          <p className="display mt-5 text-[34px]">₦10,000 by 28 March.</p>
          <p className="mt-3 text-[14.5px] leading-relaxed text-ink-2">Four of five have paid. Chi Eze receives when you do.</p>
          <div className="mt-4"><Seats total={5} paid={4} hot={4} /></div>
          <LinkButton to="/circles/office" kind="hot" className="mt-5 w-full">Pay ₦10,000</LinkButton>
        </Mail>
        <Mail subject="Receipt: ₦10,000 to Office circle">
          <div className="relative mt-5 border-y-2 border-ink py-4"><p className="display text-[40px]">₦10,000</p><div className="absolute right-0 bottom-2"><Stamp size="m" r={-10}>PAID</Stamp></div></div>
          <dl className="type mt-2 text-[13.5px]">{[["Circle", "Office circle"], ["Cycle", "3 of 5"], ["Reference", "ajo_8f2c41"]].map(([k, v]) => (<div key={k} className="flex justify-between gap-3 border-b border-dashed border-line py-1.5"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>))}</dl>
          <p className="mt-3 text-[12.5px] text-muted">Test mode: no real money moved.</p>
        </Mail>
        <Mail subject="₦50,000 is on its way to you">
          <p className="display mt-5 text-[34px]">It's your turn, Chi.</p>
          <p className="mt-3 text-[14.5px] leading-relaxed text-ink-2">₦50,000 from Office circle has been sent to your GTBank account ending 4417.</p>
          <div className="mt-4"><Stamp size="m" r={-6}>SENT</Stamp></div>
          <p className="mt-4 text-[14.5px]"><Badge tone="ink">Next up: Dayo Musa</Badge></p>
        </Mail>
      </div>
    </Page>
  );
}

export function NotFound() {
  return (
    <div className="grid min-h-svh place-items-center bg-white p-6">
      <div className="max-w-[640px]"><Brand /><h1 className="display mt-6 text-[52px] md:text-[88px]">This page isn't in the book.</h1><LinkButton to="/" kind="ink" size="l" className="mt-7">Back to Ajo</LinkButton></div>
    </div>
  );
}
