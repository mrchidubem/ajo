import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useParams } from "react-router-dom";
import { activity, audit, circles, members, payments, ringNow, statement } from "./data";
import { LangToggle, useLang } from "./lang";
import { Avatar, Badge, Button, Card, CardHead, Field, Icon, LinkButton, NameRing, Page, Seats, Stamp, Stat, naira, type SegState } from "./ui";

const segsFor = (c: (typeof circles)[number]): SegState[] => Array.from({ length: c.size }, (_, i) => (i < c.paid ? "paid" : "due"));
const th = "px-4 py-2.5 text-left tiny-caps font-normal whitespace-nowrap text-muted first:pl-0 last:pr-0";
const td = "px-4 py-3 align-middle first:pl-0 last:pr-0";
const Scroll = ({ children }: { children: ReactNode }) => <div className="overflow-x-auto">{children}</div>;

// ---------- Home ----------
export function Home() {
  const { t } = useLang();
  return (
    <div className="rise mx-auto max-w-[1240px]">
      <h1 className="display max-w-[15ch] text-[44px] md:text-[96px]">{t(<>Efe, you owe <span className="text-hot">₦10,000</span> by 28 March.</>, <>Efe, you never pay your <span className="text-hot">₦10,000.</span> E due 28 March.</>)}</h1>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 md:mt-9">
        <LinkButton to="/circles/office" kind="hot" size="l">{t("Pay Office circle", "Pay am now")} <Icon name="arrow" /></LinkButton>
        <p className="max-w-[46ch] text-[16px] leading-snug text-ink-2">{t("You're the last one. Chi Eze gets the ₦50,000 pot the moment you pay.", "Na only you remain. Once you pay, Chi Eze go collect the ₦50,000.")}</p>
      </div>
      <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-6 border-y-2 border-ink py-5 md:mt-16 md:grid-cols-3 md:py-7">
        <Stat label="Saved this year" value={naira(11_000_000)} note="Across 3 circles" />
        <Stat label="Your next pot" value={naira(5_000_000)} note="Office circle, 28 May" />
        <Stat label="Received so far" value={naira(9_000_000)} note="1 pot" />
      </dl>
      <div className="mt-10 grid gap-10 md:mt-16 lg:grid-cols-[1.7fr_1fr] lg:gap-16">
        <div>
          <div className="flex items-baseline justify-between gap-3"><h2 className="text-[22px]">Your circles</h2><Link to="/circles/new" className="text-[14px] font-semibold underline underline-offset-4 hover:text-hot">Start a new one</Link></div>
          <ul className="mt-3 border-t-2 border-ink">
            {circles.slice(0, 3).map((c) => (
              <li key={c.id} className="border-b border-line"><Link to={`/circles/${c.id}`} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 py-4">
                <span><span className="block text-[19px] font-bold [font-stretch:112%] group-hover:text-hot">{c.name}</span><span className="block text-[14px] text-muted">{c.cycle ? `${c.receiver} receives this cycle` : `${c.due}, 7 of ${c.size} joined`}</span></span>
                <span className="num text-right text-[18px] font-bold">{naira(c.amount)}<span className="block text-[12.5px] font-normal text-muted">{c.freq}</span></span>
                <span className="col-span-2 flex items-center justify-between gap-3"><Seats total={c.size} paid={c.cycle ? c.paid : 7} hot={c.hot >= 0 ? c.hot : undefined} /><Badge tone={c.tone}>{c.state}</Badge></span>
              </Link></li>
            ))}
          </ul>
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-3"><h2 className="text-[22px]">Lately</h2><Link to="/activity" className="text-[14px] font-semibold underline underline-offset-4 hover:text-hot">Everything</Link></div>
          <ul className="mt-3 border-t-2 border-ink">{activity.slice(1, 5).map((a) => (<li key={a.title} className="border-b border-line py-3"><span className="block text-[14.5px] leading-snug">{a.title}</span><span className="type block text-[13px] text-muted">{a.time}</span></li>))}</ul>
        </div>
      </div>
    </div>
  );
}

// ---------- Circles ----------
export function Circles() {
  return (
    <Page title="Circles" sub="Every savings circle you belong to." right={<LinkButton to="/circles/new" kind="ink"><Icon name="plus" size={16} />New circle</LinkButton>}>
      <ul className="border-t-2 border-ink">
        {circles.map((c) => (
          <li key={c.id} className="border-b border-line"><Link to={`/circles/${c.id}`} className="group grid items-center gap-x-8 gap-y-2 py-5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] md:py-7">
            <span><span className="display block text-[28px] group-hover:text-hot md:text-[38px]">{c.name}</span><span className="mt-1.5 block text-[14px] text-muted">{c.cycle ? `Cycle ${c.cycle} of ${c.size}` : "Not started"} · {c.due}</span></span>
            <Seats total={c.size} paid={c.cycle ? c.paid : 7} hot={c.hot >= 0 ? c.hot : undefined} />
            <span className="flex items-center justify-between gap-5 md:block md:text-right"><span className="num text-[20px] font-bold">{naira(c.amount)} <span className="text-[13px] font-normal text-muted">/ {c.freq === "Weekly" ? "wk" : "mo"}</span></span><span className="md:mt-1 md:block"><Badge tone={c.tone}>{c.state}</Badge></span></span>
          </Link></li>
        ))}
      </ul>
    </Page>
  );
}

export function NewCircle() {
  const [amount, setAmount] = useState("10,000");
  const [size, setSize] = useState(5);
  const [freq, setFreq] = useState("Monthly");
  const kobo = Number(amount.replace(/\D/g, "")) * 100;
  return (
    <Page title="New circle" sub="These rules are fixed once the circle starts, so everyone knows where they stand.">
      <div className="grid items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Card className="grid gap-4 py-5 md:py-7">
          <Field label="Circle name" placeholder="Office circle" defaultValue="Office circle" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Each member pays (₦)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <Field label="Number of members" type="number" min={2} max={50} value={size} onChange={(e) => setSize(Number(e.target.value))} />
          </div>
          <fieldset><legend className="text-[13px] font-medium">How often</legend>
            <div className="mt-1.5 grid grid-cols-2 gap-1 bg-sunk p-1">
              {["Monthly", "Weekly"].map((f) => (<button key={f} type="button" aria-pressed={freq === f} onClick={() => setFreq(f)} className={`min-h-10 text-[14px] ${freq === f ? "bg-card font-medium shadow-[0_1px_2px_rgb(0_0_0/0.1)]" : "text-ink-2"}`}>{f}</button>))}
            </div>
          </fieldset>
          <Field label="First payment due" type="date" defaultValue="2026-12-01" />
          <div className="flex flex-wrap gap-2"><LinkButton to="/circles/forming" kind="ink" size="l">Create circle</LinkButton><LinkButton to="/circles" kind="ghost" size="l">Cancel</LinkButton></div>
        </Card>
        <Card className="py-5 md:py-7">
          <p className="tiny-caps">What everyone is signing up for</p>
          <p className="tiny-caps mt-5 text-muted">Each pot</p><p className="display mt-2 text-[56px]">{naira(kobo * size)}</p><div className="mt-4"><Seats total={Math.min(Math.max(size, 2), 50)} paid={0} /></div>
          <dl className="mt-5 divide-y divide-line text-[14px]">
            {[["Each member pays", `${naira(kobo)} ${freq.toLowerCase()}`], ["Each member receives", `${naira(kobo * size)}, once`], ["Runs for", `${size} ${freq === "Weekly" ? "weeks" : "months"}`]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-muted">{k}</dt><dd className="num text-right font-medium">{v}</dd></div>))}
          </dl>
        </Card>
      </div>
    </Page>
  );
}

// ---------- Circle detail ----------
const tabs = ["Overview", "Members", "Schedule", "Statement", "Settings"];
export function CircleDetail() {
  const { id = "office" } = useParams();
  const [tab, setTab] = useState("Overview");
  const [pay, setPay] = useState<"idle" | "sheet" | "processing" | "done">("idle");
  const { t } = useLang();
  if (id === "forming") return <Forming />;
  const done = pay === "done";
  const segs: SegState[] = done ? ["paid", "paid", "paid", "paid", "paid"] : ringNow;
  return (
    <Page title="Office circle" sub="₦10,000 monthly · 5 members · Started 28 Jan" right={<><Button kind="line" size="s"><Icon name="copy" size={15} />Copy invite</Button></>}>
      <div role="tablist" className="-mx-4 mb-5 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0">
        {tabs.map((t) => (<button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={`-mb-px min-h-10 whitespace-nowrap border-b-2 px-3 text-[14px] ${tab === t ? "border-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}>{t}</button>))}
      </div>

      {tab === "Overview" && (
        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <div className="relative">
            <NameRing names={members.map((m) => m.name)} unpaid={done ? [] : [4]} size={600} label={done ? "All five names are solid. Everyone has paid." : "Four names are solid. Efe is only an outline: you have not paid."}>
              <p className="tiny-caps text-muted">{done ? "Sent to Chi Eze" : "Chi Eze receives"}</p>
              <p className="display my-2 text-[44px] sm:text-[60px] lg:text-[72px]">₦50,000</p>
              <p className="tiny-caps text-muted">Cycle 3 of 5</p>
              {done && <div className="absolute top-[64%]"><Stamp size="m" r={-11} land>SENT, 28 MAR</Stamp></div>}
            </NameRing>
          </div>
          <div>
            {done ? (
              <p role="status" className="display text-[34px] md:text-[48px]">{t("Payment confirmed. The ring is closed.", "Payment don enter. The ring don close.")}</p>
            ) : (
              <>
                <h2 className="display text-[38px] md:text-[56px]">{t(<>Your name is the only one <span className="text-hot">missing.</span></>, <>Na only your name <span className="text-hot">remain.</span></>)}</h2>
                <div className="mt-6"><Button kind="hot" size="l" className="w-full sm:w-auto sm:px-12" onClick={() => setPay("sheet")}>Pay ₦10,000</Button></div>
                <p className="type mt-3 text-[14px] text-muted">Due 28 Mar 2026</p>
              </>
            )}
            <ol className="mt-8 border-t-2 border-ink">{members.map((m, i) => {
              const isPaid = m.status === "Paid" || done;
              return (
                <li key={m.name} className="grid min-h-[58px] grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2 border-b border-line py-2">
                  <span className="type text-[14px] text-muted">{m.turn}.</span>
                  <span className="min-w-0"><span className="block truncate text-[16px] font-semibold"><Link to="/people/chi" className="underline-offset-4 hover:text-hot hover:underline">{m.name}</Link>{i === 4 && <span className="font-normal text-muted"> (you)</span>}{i === 2 && <span className="tiny-caps ml-2 font-normal text-muted">Receives</span>}</span><span className="type block text-[13px] text-muted">{m.when || (done ? "Just now" : "Not paid yet")}</span></span>
                  {isPaid ? <Stamp r={[-7, 4, -3, 6, -9][i]} land={done && i === 4}>PAID</Stamp> : <span className="tiny-caps border border-dashed border-hot px-2 py-1 text-hot">Due</span>}
                </li>
              );
            })}</ol>
            <div className="mt-5 flex flex-wrap items-baseline justify-between gap-3"><p className="text-[15px]">In the pool: <b className="num font-bold">{done ? "₦0" : naira(4_000_000)}</b></p><button type="button" onClick={() => setTab("Statement")} className="text-[14px] font-semibold underline underline-offset-4 hover:text-hot">See every kobo</button></div>
          </div>
        </div>
      )}

      {tab === "Members" && (
        <Card><CardHead title="Members" sub="5 of 5 joined" />
          <Scroll><table className="w-full min-w-[560px] text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Member</th><th className={th}>Turn</th><th className={th}>This cycle</th><th className={th}>Received</th><th className={th}>On time</th></tr></thead>
            <tbody className="divide-y divide-line">{members.map((m, i) => (<tr key={m.name}><td className={td}><span className="flex items-center gap-2.5"><Avatar name={m.name} />{m.name}</span></td><td className={`${td} num`}>{m.turn}</td><td className={td}>{m.status === "Paid" ? <Badge tone="good">Paid</Badge> : <Badge tone="hot">Due</Badge>}</td><td className={`${td} text-ink-2`}>{m.received || "Not yet"}</td><td className={`${td} num text-ink-2`}>{i === 3 ? "1 of 2" : "2 of 2"}</td></tr>))}</tbody></table></Scroll>
        </Card>
      )}

      {tab === "Schedule" && (
        <Card><CardHead title="Who receives when" sub="The order was fixed when the circle started." />
          <ol>{members.map((m, i) => {
            const past = i < 2; const now = i === 2;
            return (<li key={m.name} className="relative flex items-center gap-4 border-b border-line py-4 last:border-0">
              <span className={`num grid size-9 shrink-0 place-items-center text-[13px] font-medium ${past ? "bg-ink text-white" : now ? "bg-hot text-white" : "bg-sunk text-ink-2"}`}>{past ? <Icon name="check" size={16} /> : i + 1}</span>
              <span className="min-w-0 flex-1"><span className="block text-[14.5px] font-medium">{m.name}{i === 4 && " (you)"}</span><span className="block text-[13px] text-muted">{past ? `Received on ${m.received}` : now ? "Receives when everyone has paid" : `Due ${["", "", "", "28 Apr", "28 May"][i]}`}</span></span>
              <span className="num text-[14.5px] font-medium">₦50,000</span>
            </li>);
          })}</ol>
        </Card>
      )}

      {tab === "Statement" && <Statement />}

      {tab === "Settings" && (
        <div className="grid max-w-[720px] gap-5">
          <Card><CardHead title="Circle rules" sub="Fixed after the start, so nobody can change them." />
            <dl className="divide-y divide-line">{[["Contribution", "₦10,000"], ["Frequency", "Monthly"], ["Members", "5"], ["Reminders", "3 days and 1 day before"]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 py-3 text-[14px]"><dt className="text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>))}</dl>
          </Card>
          <Card className="py-4 md:py-6"><h2 className="text-[14px]">Leaving this circle</h2><p className="mt-1 text-[13.5px] text-ink-2">A circle that has started can't be left until every member has received, because others are counting on your payments. If there's a problem, talk to the owner, Ada Obi.</p><Button kind="line" size="s" className="mt-3">Message the owner</Button></Card>
        </div>
      )}

      {pay !== "idle" && pay !== "done" && <PaySheet stage={pay} onClose={() => setPay("idle")} onPay={() => { setPay("processing"); setTimeout(() => setPay("done"), 1800); }} />}
    </Page>
  );
}

function PaySheet({ stage, onClose, onPay }: { stage: "sheet" | "processing"; onClose: () => void; onPay: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-end bg-ink/60 md:items-stretch" role="dialog" aria-modal="true" aria-label="Confirm your payment">
      <div className="sheet flex max-h-[92svh] w-full flex-col overflow-y-auto bg-card md:max-h-none md:w-[440px] md:rounded-none">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5"><h2 className="text-[16px]">Confirm your payment</h2><button type="button" aria-label="Close" onClick={onClose} className="grid size-10 place-items-center hover:bg-sunk"><Icon name="x" /></button></div>
        <div className="flex-1 p-5">
          <p className="text-[13px] text-muted">You pay</p>
          <p className="num text-[44px] leading-tight font-medium tracking-[-0.04em]">₦10,000</p>
          <dl className="mt-5 divide-y divide-line border-y border-line text-[14px]">{[["Circle", "Office circle"], ["Cycle", "3 of 5"], ["Goes to", "Chi Eze, once everyone has paid"], ["Due", "28 Mar 2026"]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 py-3"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>))}</dl>
          <label className="mt-4 flex min-h-11 items-center gap-3 border-b border-line pb-3 text-[14px]"><input type="checkbox" className="size-5 accent-[#c9320f]" />Pay automatically from next cycle</label>
          <p className="mt-4 flex gap-2 text-[13px] leading-relaxed text-ink-2"><Icon name="lock" size={16} className="mt-0.5" />You'll finish on Paystack's secure page. The amount is set by the circle and can't be changed, and pressing twice can't charge you twice.</p>
        </div>
        <div className="border-t border-line p-5"><Button kind="hot" size="l" className="w-full" disabled={stage === "processing"} onClick={onPay}>{stage === "processing" ? <><span className="size-4 animate-spin rounded-full border-2 border-white border-r-transparent" />Confirming with Paystack</> : "Continue to Paystack"}</Button></div>
      </div>
    </div>,
    document.body,
  );
}

function Statement() {
  return (
    <div className="grid gap-5">
      <Card className="grid grid-cols-2 gap-5 border-b-2 py-5 md:grid-cols-4 md:py-7">
        <Stat label="In the pool" value={naira(4_000_000)} />
        <Stat label="Paid in, all time" value={naira(14_000_000)} />
        <Stat label="Paid out, all time" value={naira(10_000_000)} />
        <div><p className="tiny-caps text-muted">Last checked</p><p className="mt-2 flex items-center gap-1.5 text-[15px] font-medium text-good"><Icon name="check" size={17} />Balanced</p><p className="text-[12.5px] text-muted">Today, 02:00</p></div>
      </Card>
      <Card><CardHead title="Every movement" sub="From a ledger no one can edit." right={<Button kind="line" size="s"><Icon name="down" size={15} />Download CSV</Button>} />
        <Scroll><table className="w-full min-w-[640px] text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Date</th><th className={th}>Description</th><th className={th}>Reference</th><th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}>Balance</th></tr></thead>
          <tbody className="divide-y divide-line">{statement.map((l) => (<tr key={l.ref}><td className={`${td} whitespace-nowrap text-ink-2`}>{l.date}</td><td className={td}>{l.memo}</td><td className={`${td} font-mono text-[12.5px] text-muted`}>{l.ref}</td><td className={`${td} num text-right font-medium ${l.amt > 0 ? "text-good" : ""}`}>{l.amt > 0 ? "+" : "−"}{naira(Math.abs(l.amt))}</td><td className={`${td} num text-right text-ink-2`}>{naira(l.bal)}</td></tr>))}</tbody></table></Scroll>
      </Card>
    </div>
  );
}

function Forming() {
  const [order, setOrder] = useState(["Ngozi Bello", "Efe Okon", "Tunde Bakare", "Amaka Nwosu", "Sola Adeyemi", "Halima Sani", "Ife Balogun"]);
  const [copied, setCopied] = useState(false);
  const move = (i: number, by: number) => { const n = [...order]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x!); setOrder(n); };
  return (
    <Page title="Lekki traders" sub="₦50,000 monthly · Starts 1 Apr" right={<Button kind="ink">Start circle</Button>}>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_1.25fr]">
        <div className="grid gap-5">
          <Card className="py-5 md:py-7">
            <div className="grid gap-3"><Seats total={10} paid={7} /><div><h2 className="text-[18px]">3 places left</h2><p className="mt-0.5 text-[13.5px] text-ink-2">You can start with fewer members. The pot gets smaller.</p></div></div>
          </Card>
          <Card className="py-5 md:py-7"><h2 className="text-[14px]">Invite people</h2><p className="mt-0.5 text-[13.5px] text-ink-2">Anyone with this link can join until the circle is full. It expires in 7 days.</p>
            <div className="mt-3 flex items-center gap-2"><input readOnly aria-label="Invite link" value="https://ajo.app/join/k7Qm2…" className="type min-h-11 min-w-0 flex-1 bg-sunk px-3 text-[14px]" /><Button kind="line" onClick={() => setCopied(true)}>{copied ? "Copied" : "Copy"}</Button></div>
          </Card>
        </div>
        <Card><CardHead title="Payout order" sub="Set it now. It's fixed when the circle starts." />
          <ol className="divide-y divide-line">{order.map((n, i) => (
            <li key={n} className="flex items-center gap-3 py-2"><span className="num w-5 text-[13px] text-muted">{i + 1}</span><Avatar name={n} /><span className="min-w-0 flex-1 truncate text-[14px]">{n}</span>
              <button type="button" aria-label={`Move ${n} up`} disabled={i === 0} onClick={() => move(i, -1)} className="grid size-10 place-items-center hover:bg-sunk disabled:opacity-25"><Icon name="up" size={16} /></button>
              <button type="button" aria-label={`Move ${n} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)} className="grid size-10 place-items-center hover:bg-sunk disabled:opacity-25"><Icon name="dn" size={16} /></button>
            </li>))}</ol>
        </Card>
      </div>
    </Page>
  );
}

// ---------- Payments ----------
export function Payments() {
  const [open, setOpen] = useState<(typeof payments)[number] | null>(null);
  return (
    <Page title="Payments" sub="Everything you've paid and received." right={<Button kind="line"><Icon name="down" size={16} />Export</Button>}>
      <Card className="mb-5 grid grid-cols-2 gap-5 border-b-2 py-5 md:grid-cols-3 md:py-7"><Stat label="Paid this year" value={naira(11_000_000)} /><Stat label="Received this year" value={naira(9_000_000)} /><Stat label="On-time rate" value="100%" note="12 of 12 payments" /></Card>
      <Card><Scroll><table className="w-full min-w-[640px] text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Date</th><th className={th}>Circle</th><th className={th}>Details</th><th className={th}>Status</th><th className={`${th} text-right`}>Amount</th></tr></thead>
        <tbody className="divide-y divide-line">{payments.map((p) => (<tr key={p.ref} onClick={() => setOpen(p)} className="cursor-pointer hover:bg-sunk"><td className={`${td} whitespace-nowrap text-ink-2`}>{p.date}</td><td className={`${td} font-medium`}><button type="button" className="text-left">{p.circle}</button></td><td className={`${td} text-ink-2`}>{p.what}</td><td className={td}><Badge tone="good">{p.status}</Badge></td><td className={`${td} num text-right font-medium ${p.status === "Received" ? "text-good" : ""}`}>{p.status === "Received" ? "+" : ""}{naira(p.amt)}</td></tr>))}</tbody></table></Scroll></Card>
      {open && createPortal(
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/70 p-4" role="dialog" aria-modal="true" aria-label="Receipt">
          <div className="w-full max-w-[400px]">
            <div className="torn sheet bg-white p-6">
              <div className="flex items-center justify-between"><span className="display text-[24px]">ajo<span className="text-hot">.</span></span><span className="type text-[13px]">RECEIPT Nº {open.ref.slice(4).toUpperCase()}</span></div>
              <div className="relative mt-6 border-y-2 border-ink py-5"><p className="type text-[13px] text-muted">{open.what}</p><p className="display mt-2 text-[56px]">{naira(open.amt)}</p><div className="absolute right-0 bottom-3"><Stamp size="m" r={-12} land>{open.status === "Received" ? "RECEIVED" : "PAID"}</Stamp></div></div>
              <dl className="type mt-3 text-[14px]">{[["Circle", open.circle], ["Date", `${open.date} 2026`], ["Through", "Paystack, test mode"], ["Reference", open.ref]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 border-b border-dashed border-line py-2"><dt className="text-muted">{k}</dt><dd className="text-right">{v}</dd></div>))}</dl>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2"><Button kind="line" className="bg-white"><Icon name="down" size={16} />Download</Button><Button kind="ink" onClick={() => setOpen(null)}>Close</Button></div>
          </div>
        </div>,
        document.body,
      )}
    </Page>
  );
}

// ---------- Activity ----------
export function Activity() {
  return (
    <Page title="Activity" sub="What's happened across your circles." right={<Button kind="ghost" size="s">Mark all read</Button>}>
      <Card className="max-w-[780px]"><ul className="divide-y divide-line">{activity.map((a) => (
        <li key={a.title} className="flex items-start gap-3.5 px-4 py-4 md:px-5"><span className={`grid size-9 shrink-0 place-items-center ${a.tone === "hot" ? "bg-hot-tint text-hot" : a.tone === "good" ? "bg-good-tint text-good" : "bg-sunk text-ink-2"}`}><Icon name={a.icon} size={17} /></span><span className="min-w-0 flex-1"><span className={`block text-[14.5px] leading-snug ${a.tone === "hot" ? "font-medium" : ""}`}>{a.title}</span><span className="block text-[12.5px] text-muted">{a.time}</span></span>{a.action && <LinkButton to="/circles/office" kind="hot" size="s">{a.action}</LinkButton>}</li>))}</ul></Card>
    </Page>
  );
}

// ---------- Settings ----------
export function Settings() {
  const [tab, setTab] = useState("Profile");
  const [two, setTwo] = useState(true);
  return (
    <Page title="Settings">
      <div role="tablist" className="-mx-4 mb-5 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0">{["Profile", "Payout account", "Payment methods", "Security", "Notifications"].map((t) => (<button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={`-mb-px min-h-10 whitespace-nowrap border-b-2 px-3 text-[14px] ${tab === t ? "border-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}>{t}</button>))}</div>
      <div className="grid max-w-[720px] gap-5">
        {tab === "Profile" && <Card className="grid gap-4 py-5 md:py-7"><div className="flex items-center gap-3"><Avatar name="Efe Okon" size={52} /><Button kind="line" size="s">Change photo</Button></div><Field label="Full name" defaultValue="Efe Okon" /><Field label="Email" defaultValue="efe@example.ng" hint="Changing this asks for a code from both addresses." /><div><p className="tiny-caps mb-2">Language</p><LangToggle /></div><div><Button kind="ink">Save changes</Button></div></Card>}
        {tab === "Payout account" && <Card className="py-5 md:py-7"><h2 className="text-[14px]">Where your payout goes</h2><div className="mt-3 flex items-center gap-3 border border-line p-3.5"><span className="grid size-10 place-items-center bg-sunk"><Icon name="bank" /></span><span className="min-w-0 flex-1"><span className="block text-[14px] font-medium">GTBank •••• 6789</span><span className="block text-[12.5px] text-muted">Efe Okon</span></span><Badge tone="good">Verified</Badge></div><div className="mt-4 grid gap-4 sm:grid-cols-2"><Field label="Bank" defaultValue="GTBank" /><Field label="Account number" inputMode="numeric" placeholder="10 digits" /></div><Button kind="ink" className="mt-4">Update account</Button><p className="mt-3 text-[12.5px] text-muted">We check the account name with your bank, and email you whenever this changes.</p></Card>}
        {tab === "Payment methods" && <>
          <Card className="py-5 md:py-7"><h2 className="text-[17px]">Saved card</h2><div className="mt-3 flex items-center justify-between gap-3 border-y border-line py-3"><span className="type text-[15px]">VISA •••• 4081, expires 08/28</span><Badge tone="warn">Test card</Badge></div><Button kind="line" size="s" className="mt-3">Change card</Button><p className="mt-3 text-[13px] text-muted">Paystack keeps your card details. Ajo never sees the full number.</p></Card>
          <Card><CardHead title="Autopay" sub="Your share goes out on the due date." /><ul className="divide-y divide-line">{[["Office circle", "₦10,000 monthly", false], ["Okon family thrift", "₦25,000 weekly", true]].map(([n, d, on]) => (<li key={n as string} className="flex items-center justify-between gap-4 py-3"><span><span className="block text-[15px] font-semibold">{n}</span><span className="type block text-[13px] text-muted">{d}</span></span><input type="checkbox" aria-label={`Autopay for ${n}`} defaultChecked={on as boolean} className="size-5 accent-[#c9320f]" /></li>))}</ul></Card>
        </>}
        {tab === "Security" && <>
          <Card className="flex flex-wrap items-center justify-between gap-3 py-4 md:py-6"><div className="min-w-0 flex-1"><h2 className="text-[14px]">Two-step sign-in</h2><p className="mt-0.5 text-[13.5px] text-ink-2">Ask for an authenticator code when you sign in on a new device.</p></div><button type="button" role="switch" aria-checked={two} aria-label="Two-step sign-in" onClick={() => setTwo(!two)} className={`relative h-7 w-12 transition-colors ${two ? "bg-ink" : "bg-line-2"}`}><span className={`absolute top-0.5 size-6 bg-white transition-all ${two ? "left-[22px]" : "left-0.5"}`} /></button></Card>
          <Card className="py-4 md:py-6"><h2 className="text-[14px]">Password</h2><p className="mt-0.5 text-[13.5px] text-ink-2">Last changed 3 months ago.</p><Button kind="line" size="s" className="mt-3">Change password</Button></Card>
          <Card><CardHead title="Signed-in devices" right={<Button kind="line" size="s">Sign out everywhere</Button>} /><ul className="divide-y divide-line">{[["Chrome on Windows", "Lagos · This device"], ["Safari on iPhone", "Lagos · 2 days ago"]].map(([d, w]) => (<li key={d} className="flex items-center justify-between gap-3 py-3 text-[14px]"><span><span className="block font-medium">{d}</span><span className="block text-[12.5px] text-muted">{w}</span></span>{!w!.includes("This") && <Button kind="ghost" size="s">Sign out</Button>}</li>))}</ul></Card>
        </>}
        {tab === "Notifications" && <Card><ul className="divide-y divide-line">{[["Payment reminders", "3 days and 1 day before the due date"], ["Receipts", "When your payment is confirmed"], ["Payouts", "When you or your circle receive a pot"], ["Member activity", "When someone joins or pays"]].map(([t, d]) => (<li key={t} className="flex items-center justify-between gap-4 py-3.5"><span><span className="block text-[14px] font-medium">{t}</span><span className="block text-[13px] text-muted">{d}</span></span><input type="checkbox" aria-label={t} defaultChecked className="size-5 accent-[#111112]" /></li>))}</ul></Card>}
      </div>
    </Page>
  );
}

// ---------- Admin console ----------
export function Admin() {
  return (
    <Page title="Admin" sub="The health of every circle and every kobo.">
      <Card className="grid grid-cols-2 gap-5 border-b-2 py-5 md:grid-cols-4 md:py-7"><Stat label="Circles running" value="128" note="1,024 members" /><Stat label="In all pools" value={naira(1_843_000_000)} /><Stat label="Overdue cycles" value="3" note="Needs a look" hot /><div><p className="tiny-caps text-muted">Books, last night</p><p className="mt-2 flex items-center gap-1.5 text-[15px] font-medium text-good"><Icon name="check" size={17} />0 problems</p><p className="text-[12.5px] text-muted">Checked at 02:00</p></div></Card>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card><CardHead title="Overdue cycles" sub="Fewest paid first" /><ul className="divide-y divide-line">{[["Yaba market women", "Cycle 4 · 6 days late", 5, 8], ["Ikeja tech circle", "Cycle 2 · 3 days late", 3, 4], ["Surulere friends", "Cycle 7 · 1 day late", 9, 10]].map(([n, d, p, t]) => (<li key={n as string} className="flex items-center gap-3 py-3"><Seats total={t as number} paid={p as number} /><span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{n}</span><span className="block text-[12.5px] text-hot">{d}</span></span><span className="num text-[13px] text-muted">{p}/{t} paid</span></li>))}</ul></Card>
        <Card><CardHead title="Needs review" sub="Money that didn't go as planned" /><ul className="divide-y divide-line">{[["Payout failed, retrying", "Cycle 3, Abuja nurses · ₦300,000", "warn" as const, "Retrying"], ["Charged twice, refund due", "ajo_77c1e0 · ₦10,000", "hot" as const, "Refund"], ["Wrong amount", "ajo_31fd92 · expected ₦20,000, got ₦2,000", "hot" as const, "Review"]].map(([t, d, tone, a]) => (<li key={t} className="flex items-center gap-3 py-3"><span className="min-w-0 flex-1"><span className="block text-[14px] font-medium">{t}</span><span className="block truncate text-[12.5px] text-muted">{d}</span></span><Badge tone={tone as "warn" | "hot"}>{a}</Badge></li>))}</ul></Card>
      </div>
      <Card className="mt-5"><CardHead title="Audit log" sub="Append-only. Nobody can edit it." right={<Button kind="line" size="s"><Icon name="down" size={15} />Export</Button>} /><Scroll><table className="w-full min-w-[760px] text-[13.5px]"><thead><tr className="border-b border-line"><th className={th}>Time</th><th className={th}>Actor</th><th className={th}>Action</th><th className={th}>Target</th><th className={th}>Detail</th></tr></thead><tbody className="divide-y divide-line">{audit.map((a) => (<tr key={a.at + a.action}><td className={`${td} whitespace-nowrap font-mono text-[12.5px] text-muted`}>{a.at}</td><td className={td}>{a.actor}</td><td className={`${td} font-mono text-[12.5px]`}>{a.action}</td><td className={`${td} text-ink-2`}>{a.target}</td><td className={`${td} text-ink-2`}>{a.detail}</td></tr>))}</tbody></table></Scroll></Card>
    </Page>
  );
}

// ---------- States ----------
export function States() {
  const Block = ({ title, children }: { title: string; children: ReactNode }) => (<section><h2 className="mb-2 text-[13px] font-medium text-muted">{title}</h2>{children}</section>);
  return (
    <Page title="States" sub="What people see when things are empty, late, or go wrong.">
      <div className="grid gap-6 md:grid-cols-2">
        <Block title="First visit, no circles"><Card className="py-8"><Seats total={5} paid={0} /><h3 className="mt-4 text-[18px]">Start your first circle</h3><p className="mt-1 max-w-[42ch] text-[13.5px] text-ink-2">Create one and invite your people, or open an invite link someone sent you.</p><LinkButton to="/circles/new" kind="ink" className="mt-4">Create a circle</LinkButton></Card></Block>
        <Block title="You're late"><Card className="py-5"><div className="grid gap-3"><Seats total={5} paid={4} hot={4} /><div className="min-w-0"><Badge tone="hot">2 days late</Badge><p className="mt-1.5 text-[14.5px] leading-snug font-medium">Chi Eze is waiting on your ₦10,000.</p></div></div><Button kind="hot" className="mt-4 w-full">Pay ₦10,000 now</Button></Card></Block>
        <Block title="Payment didn't go through"><Card className="py-5"><span className="grid size-10 place-items-center bg-hot-tint text-hot"><Icon name="alert" /></span><h3 className="mt-3 text-[16px]">Your bank declined the payment</h3><p className="mt-1 text-[13.5px] text-ink-2">You weren't charged. Try again, or use a different card.</p><Button kind="ink" className="mt-3">Try again</Button></Card></Block>
        <Block title="Waiting for confirmation"><Card className="py-5"><span className="grid size-10 place-items-center bg-warn-tint text-warn"><span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" /></span><h3 className="mt-3 text-[16px]">Confirming with Paystack</h3><p className="mt-1 text-[13.5px] text-ink-2">If you paid, it will show here shortly. You won't be charged twice.</p></Card></Block>
        <Block title="Your payout is on hold"><Card className="py-5"><span className="grid size-10 place-items-center bg-warn-tint text-warn"><Icon name="bank" /></span><h3 className="mt-3 text-[16px]">Add your bank account to receive ₦50,000</h3><p className="mt-1 text-[13.5px] text-ink-2">It's your turn. We'll send it as soon as your account is added.</p><LinkButton to="/settings" kind="ink" className="mt-3">Add account</LinkButton></Card></Block>
        <Block title="A payout failed"><Card className="py-5"><span className="grid size-10 place-items-center bg-warn-tint text-warn"><Icon name="alert" /></span><h3 className="mt-3 text-[16px]">The transfer to Chi Eze failed</h3><p className="mt-1 text-[13.5px] text-ink-2">The money is safely back in the pool, and we'll retry automatically. Nothing is lost.</p></Card></Block>
        <Block title="No connection"><Card className="py-5"><span className="grid size-10 place-items-center bg-sunk text-ink-2"><Icon name="x" /></span><h3 className="mt-3 text-[16px]">You're offline</h3><p className="mt-1 text-[13.5px] text-ink-2">Your circles are safe. We'll refresh when you're back.</p><Button kind="line" className="mt-3">Try again</Button></Card></Block>
        <Block title="Invite no longer valid"><Card className="py-5"><span className="grid size-10 place-items-center bg-sunk text-ink-2"><Icon name="lock" /></span><h3 className="mt-3 text-[16px]">This invite has expired</h3><p className="mt-1 text-[13.5px] text-ink-2">Ask the person who sent it for a new link.</p></Card></Block>
      </div>
    </Page>
  );
}

