import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useParams } from "react-router-dom";
import { activity, audit, circles, members, payments, ringNow, statement } from "./data";
import { Avatar, Badge, Button, Card, CardHead, Field, Icon, LinkButton, Page, Ring, Stat, naira, type SegState } from "./ui";

const segsFor = (c: (typeof circles)[number]): SegState[] => Array.from({ length: c.size }, (_, i) => (i < c.paid ? "paid" : "due"));
const th = "px-4 py-2.5 text-left text-[12.5px] font-normal whitespace-nowrap text-muted first:pl-4 md:first:pl-5 md:last:pr-5";
const td = "px-4 py-3 align-middle md:first:pl-5 md:last:pr-5";
const Scroll = ({ children }: { children: ReactNode }) => <div className="overflow-x-auto">{children}</div>;

// ---------- Home ----------
export function Home() {
  return (
    <Page title="Good morning, Efe" sub="Here's where your savings stand.">
      <Link to="/circles/office" className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-hot px-4 py-3.5 text-white transition-colors hover:bg-hot-2 md:px-5">
        <Icon name="alert" />
        <span className="min-w-0 flex-1 text-[14.5px]"><b className="font-medium">You're the last one in Office circle.</b> Pay ₦10,000 by 28 Mar so Chi Eze can receive the pot.</span>
        <span className="inline-flex items-center gap-1.5 text-[14px] font-medium">Pay now <Icon name="arrow" size={16} /></span>
      </Link>
      <Card className="grid grid-cols-2 gap-5 p-4 md:grid-cols-4 md:p-5">
        <Stat label="Due from you" value={naira(1_000_000)} note="1 payment, by 28 Mar" hot />
        <Stat label="Saved this year" value={naira(11_000_000)} note="Across 3 circles" />
        <Stat label="Your next payout" value={naira(5_000_000)} note="Office circle, 28 May" />
        <Stat label="Received so far" value={naira(9_000_000)} note="1 payout" />
      </Card>
      <div className="mt-5 grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHead title="Your circles" right={<LinkButton to="/circles/new" kind="line" size="s"><Icon name="plus" size={15} />New circle</LinkButton>} />
          <ul className="divide-y divide-line">
            {circles.slice(0, 3).map((c) => (
              <li key={c.id}><Link to={`/circles/${c.id}`} className="flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-page md:px-5">
                <Ring size={44} weight={7} segs={segsFor(c)} hotIndex={c.hot >= 0 ? c.hot : undefined} label={`${c.paid} of ${c.size} paid`} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-medium">{c.name}</span><span className="block truncate text-[13px] text-muted">{c.cycle ? `Cycle ${c.cycle} of ${c.size} · ${c.paid} of ${c.size} paid · ${c.receiver} receives` : `7 of ${c.size} joined · ${c.due}`}</span></span>
                <span className="hidden text-right sm:block"><span className="num block text-[14.5px] font-medium">{naira(c.amount)}</span><span className="block text-[12.5px] text-muted">{c.freq}</span></span>
                <Badge tone={c.tone}>{c.state}</Badge>
              </Link></li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHead title="Recent activity" right={<Link to="/activity" className="text-[13px] underline">View all</Link>} />
          <ul className="divide-y divide-line">
            {activity.slice(1, 5).map((a) => (<li key={a.title} className="flex gap-3 px-4 py-3 md:px-5"><span className={`mt-0.5 ${a.tone === "good" ? "text-good" : "text-ink-2"}`}><Icon name={a.icon} size={16} /></span><span className="min-w-0"><span className="block text-[13.5px] leading-snug">{a.title}</span><span className="block text-[12.5px] text-muted">{a.time}</span></span></li>))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}

// ---------- Circles ----------
export function Circles() {
  return (
    <Page title="Circles" sub="Every savings circle you belong to." right={<LinkButton to="/circles/new" kind="ink"><Icon name="plus" size={16} />New circle</LinkButton>}>
      <div className="grid gap-4 md:grid-cols-2">
        {circles.map((c) => (
          <Link key={c.id} to={`/circles/${c.id}`} className="block rounded-xl border border-line bg-card p-5 transition-colors hover:border-line-2">
            <div className="flex items-start gap-4">
              <Ring size={76} weight={11} segs={segsFor(c)} hotIndex={c.hot >= 0 ? c.hot : undefined} label={`${c.paid} of ${c.size} paid`}><span className="num text-[13px] font-medium">{c.paid}/{c.size}</span></Ring>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2"><h2 className="truncate text-[17px]">{c.name}</h2><Badge tone={c.tone}>{c.state}</Badge></div>
                <p className="num mt-1 text-[22px] font-medium tracking-[-0.02em]">{naira(c.amount)} <span className="text-[13px] font-normal tracking-normal text-muted">/ {c.freq === "Weekly" ? "week" : "month"}</span></p>
                <p className="mt-1 text-[13px] text-muted">{c.cycle ? `Cycle ${c.cycle} of ${c.size}` : "Not started"} · {c.due}</p>
              </div>
            </div>
          </Link>
        ))}
      </div>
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
        <Card className="grid gap-4 p-4 md:p-6">
          <Field label="Circle name" placeholder="Office circle" defaultValue="Office circle" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Each member pays (₦)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <Field label="Number of members" type="number" min={2} max={50} value={size} onChange={(e) => setSize(Number(e.target.value))} />
          </div>
          <fieldset><legend className="text-[13px] font-medium">How often</legend>
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-sunk p-1">
              {["Monthly", "Weekly"].map((f) => (<button key={f} type="button" aria-pressed={freq === f} onClick={() => setFreq(f)} className={`min-h-10 rounded-md text-[14px] ${freq === f ? "bg-card font-medium shadow-[0_1px_2px_rgb(0_0_0/0.1)]" : "text-ink-2"}`}>{f}</button>))}
            </div>
          </fieldset>
          <Field label="First payment due" type="date" defaultValue="2026-12-01" />
          <div className="flex flex-wrap gap-2"><LinkButton to="/circles/forming" kind="ink" size="l">Create circle</LinkButton><LinkButton to="/circles" kind="ghost" size="l">Cancel</LinkButton></div>
        </Card>
        <Card className="p-5 md:p-6">
          <p className="text-[13px] font-medium">What this circle will look like</p>
          <div className="mt-4 flex justify-center"><Ring size={200} weight={26} segs={Array.from({ length: Math.min(Math.max(size, 2), 50) }, () => "due")} label={`${size} members`}><p className="text-[12px] text-muted">Each pot</p><p className="num text-[26px] font-medium tracking-[-0.03em]">{naira(kobo * size)}</p></Ring></div>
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
  if (id === "forming") return <Forming />;
  const done = pay === "done";
  const segs: SegState[] = done ? ["paid", "paid", "paid", "paid", "paid"] : ringNow;
  return (
    <Page title="Office circle" sub="₦10,000 monthly · 5 members · Started 28 Jan" right={<><Button kind="line" size="s"><Icon name="copy" size={15} />Copy invite</Button></>}>
      <div role="tablist" className="-mx-4 mb-5 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0">
        {tabs.map((t) => (<button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={`-mb-px min-h-10 whitespace-nowrap border-b-2 px-3 text-[14px] ${tab === t ? "border-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}>{t}</button>))}
      </div>

      {tab === "Overview" && (
        <div className="grid items-start gap-5 lg:grid-cols-[1.25fr_1fr]">
          <Card className="p-5 md:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]"><span className="font-medium">Cycle 3 of 5</span><span className="text-muted">Due 28 Mar 2026</span></div>
            <div className="mt-6 flex justify-center">
              <Ring size={340} weight={42} segs={segs} hotIndex={done ? undefined : 4} label={done ? "All five have paid." : "Four of five have paid. You are due."}>
                <p className="text-[13px] text-muted">{done ? "Sent to Chi Eze" : "Chi Eze receives"}</p>
                <p className="num text-[46px] leading-tight font-medium tracking-[-0.04em]">₦50,000</p>
                <p className="text-[13px] text-muted">{done ? "5" : "4"} of 5 paid</p>
              </Ring>
            </div>
            <div className="mt-7">
              {done ? (
                <div role="status" className="flex items-center gap-3 rounded-lg bg-good-tint px-4 py-3 text-good"><Icon name="check" /><span className="text-[14px]"><b className="font-medium">Payment confirmed.</b> The pot is on its way to Chi Eze, and your receipt is ready.</span></div>
              ) : (
                <div className="flex flex-wrap items-center gap-3"><Button kind="hot" size="l" className="flex-1 sm:flex-none sm:px-10" onClick={() => setPay("sheet")}>Pay ₦10,000</Button><p className="text-[13.5px] text-ink-2">You're the last one. Paying closes the ring.</p></div>
              )}
            </div>
          </Card>
          <div className="grid gap-5">
            <Card>
              <CardHead title="This cycle" sub={done ? "Everyone has paid" : "1 payment left"} />
              <ul className="divide-y divide-line">{members.map((m, i) => (
                <li key={m.name} className="flex items-center gap-3 px-4 py-2.5 md:px-5"><Avatar name={m.name} /><span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{m.name}{i === 4 && <span className="font-normal text-muted"> (you)</span>}</span><span className="block truncate text-[12.5px] text-muted">{m.when || (done ? "Just now" : "Not paid yet")}</span></span>
                  {i === 2 && <Badge tone="ink">Receives</Badge>}
                  {m.status === "Paid" || done ? <Badge tone="good">Paid</Badge> : <Badge tone="hot">Due</Badge>}
                </li>))}</ul>
            </Card>
            <Card className="grid grid-cols-2 gap-4 p-4 md:p-5">
              <Stat label="In the pool" value={done ? "₦0" : naira(4_000_000)} note={done ? "Sent to Chi Eze" : "Held for this cycle"} />
              <div><p className="text-[12.5px] text-muted">The books</p><p className="mt-2 flex items-center gap-1.5 text-[15px] font-medium text-good"><Icon name="check" size={17} />Balanced</p><button type="button" onClick={() => setTab("Statement")} className="mt-1 text-[12.5px] underline">See every kobo</button></div>
            </Card>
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
            return (<li key={m.name} className="relative flex items-center gap-4 border-b border-line px-4 py-4 last:border-0 md:px-5">
              <span className={`num grid size-9 shrink-0 place-items-center rounded-full text-[13px] font-medium ${past ? "bg-ink text-white" : now ? "bg-hot text-white" : "bg-sunk text-ink-2"}`}>{past ? <Icon name="check" size={16} /> : i + 1}</span>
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
            <dl className="divide-y divide-line px-4 md:px-5">{[["Contribution", "₦10,000"], ["Frequency", "Monthly"], ["Members", "5"], ["Reminders", "3 days and 1 day before"]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 py-3 text-[14px]"><dt className="text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>))}</dl>
          </Card>
          <Card className="p-4 md:p-5"><h2 className="text-[14px]">Leaving this circle</h2><p className="mt-1 text-[13.5px] text-ink-2">A circle that has started can't be left until every member has received, because others are counting on your payments. If there's a problem, talk to the owner, Ada Obi.</p><Button kind="line" size="s" className="mt-3">Message the owner</Button></Card>
        </div>
      )}

      {pay !== "idle" && pay !== "done" && <PaySheet stage={pay} onClose={() => setPay("idle")} onPay={() => { setPay("processing"); setTimeout(() => setPay("done"), 1800); }} />}
    </Page>
  );
}

function PaySheet({ stage, onClose, onPay }: { stage: "sheet" | "processing"; onClose: () => void; onPay: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-end bg-black/40 md:items-stretch" role="dialog" aria-modal="true" aria-label="Confirm your payment">
      <div className="sheet flex max-h-[92svh] w-full flex-col overflow-y-auto rounded-t-2xl bg-card md:max-h-none md:w-[440px] md:rounded-none">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5"><h2 className="text-[16px]">Confirm your payment</h2><button type="button" aria-label="Close" onClick={onClose} className="grid size-10 place-items-center rounded-lg hover:bg-sunk"><Icon name="x" /></button></div>
        <div className="flex-1 p-5">
          <p className="text-[13px] text-muted">You pay</p>
          <p className="num text-[44px] leading-tight font-medium tracking-[-0.04em]">₦10,000</p>
          <dl className="mt-5 divide-y divide-line border-y border-line text-[14px]">{[["Circle", "Office circle"], ["Cycle", "3 of 5"], ["Goes to", "Chi Eze, once everyone has paid"], ["Due", "28 Mar 2026"]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 py-3"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>))}</dl>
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
      <Card className="grid grid-cols-2 gap-5 p-4 md:grid-cols-4 md:p-5">
        <Stat label="In the pool" value={naira(4_000_000)} />
        <Stat label="Paid in, all time" value={naira(14_000_000)} />
        <Stat label="Paid out, all time" value={naira(10_000_000)} />
        <div><p className="text-[12.5px] text-muted">Last checked</p><p className="mt-2 flex items-center gap-1.5 text-[15px] font-medium text-good"><Icon name="check" size={17} />Balanced</p><p className="text-[12.5px] text-muted">Today, 02:00</p></div>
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
          <Card className="p-5 md:p-6">
            <div className="flex items-center gap-5"><Ring size={96} weight={13} segs={Array.from({ length: 10 }, (_, i) => (i < 7 ? "paid" : "due"))} label="7 of 10 joined"><span className="num text-[15px] font-medium">7/10</span></Ring><div><h2 className="text-[18px]">3 places left</h2><p className="mt-0.5 text-[13.5px] text-ink-2">You can start with fewer members. The pot gets smaller.</p></div></div>
          </Card>
          <Card className="p-5 md:p-6"><h2 className="text-[14px]">Invite people</h2><p className="mt-0.5 text-[13.5px] text-ink-2">Anyone with this link can join until the circle is full. It expires in 7 days.</p>
            <div className="mt-3 flex items-center gap-2"><input readOnly aria-label="Invite link" value="https://ajo.app/join/k7Qm2…" className="min-h-10 min-w-0 flex-1 rounded-lg bg-sunk px-3 font-mono text-[13px]" /><Button kind="line" onClick={() => setCopied(true)}>{copied ? "Copied" : "Copy"}</Button></div>
          </Card>
        </div>
        <Card><CardHead title="Payout order" sub="Set it now. It's fixed when the circle starts." />
          <ol className="divide-y divide-line">{order.map((n, i) => (
            <li key={n} className="flex items-center gap-3 px-4 py-2 md:px-5"><span className="num w-5 text-[13px] text-muted">{i + 1}</span><Avatar name={n} /><span className="min-w-0 flex-1 truncate text-[14px]">{n}</span>
              <button type="button" aria-label={`Move ${n} up`} disabled={i === 0} onClick={() => move(i, -1)} className="grid size-10 place-items-center rounded-lg hover:bg-sunk disabled:opacity-25"><Icon name="up" size={16} /></button>
              <button type="button" aria-label={`Move ${n} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)} className="grid size-10 place-items-center rounded-lg hover:bg-sunk disabled:opacity-25"><Icon name="dn" size={16} /></button>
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
      <Card className="mb-5 grid grid-cols-2 gap-5 p-4 md:grid-cols-3 md:p-5"><Stat label="Paid this year" value={naira(11_000_000)} /><Stat label="Received this year" value={naira(9_000_000)} /><Stat label="On-time rate" value="100%" note="12 of 12 payments" /></Card>
      <Card><Scroll><table className="w-full min-w-[640px] text-[14px]"><thead><tr className="border-b border-line"><th className={th}>Date</th><th className={th}>Circle</th><th className={th}>Details</th><th className={th}>Status</th><th className={`${th} text-right`}>Amount</th></tr></thead>
        <tbody className="divide-y divide-line">{payments.map((p) => (<tr key={p.ref} onClick={() => setOpen(p)} className="cursor-pointer hover:bg-page"><td className={`${td} whitespace-nowrap text-ink-2`}>{p.date}</td><td className={`${td} font-medium`}><button type="button" className="text-left">{p.circle}</button></td><td className={`${td} text-ink-2`}>{p.what}</td><td className={td}><Badge tone="good">{p.status}</Badge></td><td className={`${td} num text-right font-medium ${p.status === "Received" ? "text-good" : ""}`}>{p.status === "Received" ? "+" : ""}{naira(p.amt)}</td></tr>))}</tbody></table></Scroll></Card>
      {open && createPortal(
        <div className="fixed inset-0 z-50 flex items-end justify-end bg-black/40 md:items-stretch" role="dialog" aria-modal="true" aria-label="Receipt">
          <div className="sheet flex max-h-[92svh] w-full flex-col overflow-y-auto rounded-t-2xl bg-card md:max-h-none md:w-[420px] md:rounded-none">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5"><h2 className="text-[16px]">Receipt</h2><button type="button" aria-label="Close" onClick={() => setOpen(null)} className="grid size-10 place-items-center rounded-lg hover:bg-sunk"><Icon name="x" /></button></div>
            <div className="flex-1 p-5"><span className="grid size-11 place-items-center rounded-full bg-good-tint text-good"><Icon name="check" /></span><p className="num mt-4 text-[38px] leading-tight font-medium tracking-[-0.035em]">{naira(open.amt)}</p><p className="text-[14px] text-ink-2">{open.what}</p>
              <dl className="mt-5 divide-y divide-line border-y border-line text-[14px]">{[["Circle", open.circle], ["Date", `${open.date} 2026`], ["Status", open.status], ["Paid through", "Paystack (test mode)"], ["Reference", open.ref]].map(([k, v]) => (<div key={k} className="flex justify-between gap-4 py-3"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>))}</dl></div>
            <div className="border-t border-line p-5"><Button kind="line" size="l" className="w-full"><Icon name="down" size={16} />Download receipt</Button></div>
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
        <li key={a.title} className="flex items-start gap-3.5 px-4 py-4 md:px-5"><span className={`grid size-9 shrink-0 place-items-center rounded-full ${a.tone === "hot" ? "bg-hot-tint text-hot" : a.tone === "good" ? "bg-good-tint text-good" : "bg-sunk text-ink-2"}`}><Icon name={a.icon} size={17} /></span><span className="min-w-0 flex-1"><span className={`block text-[14.5px] leading-snug ${a.tone === "hot" ? "font-medium" : ""}`}>{a.title}</span><span className="block text-[12.5px] text-muted">{a.time}</span></span>{a.action && <LinkButton to="/circles/office" kind="hot" size="s">{a.action}</LinkButton>}</li>))}</ul></Card>
    </Page>
  );
}

// ---------- Settings ----------
export function Settings() {
  const [tab, setTab] = useState("Profile");
  const [two, setTwo] = useState(true);
  return (
    <Page title="Settings">
      <div role="tablist" className="-mx-4 mb-5 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0">{["Profile", "Payout account", "Security", "Notifications"].map((t) => (<button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={`-mb-px min-h-10 whitespace-nowrap border-b-2 px-3 text-[14px] ${tab === t ? "border-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}>{t}</button>))}</div>
      <div className="grid max-w-[720px] gap-5">
        {tab === "Profile" && <Card className="grid gap-4 p-4 md:p-6"><div className="flex items-center gap-3"><Avatar name="Efe Okon" size={52} /><Button kind="line" size="s">Change photo</Button></div><Field label="Full name" defaultValue="Efe Okon" /><Field label="Email" defaultValue="efe@example.ng" hint="Changing this asks for a code from both addresses." /><div><Button kind="ink">Save changes</Button></div></Card>}
        {tab === "Payout account" && <Card className="p-4 md:p-6"><h2 className="text-[14px]">Where your payout goes</h2><div className="mt-3 flex items-center gap-3 rounded-lg border border-line p-3.5"><span className="grid size-10 place-items-center rounded-lg bg-sunk"><Icon name="bank" /></span><span className="min-w-0 flex-1"><span className="block text-[14px] font-medium">GTBank •••• 6789</span><span className="block text-[12.5px] text-muted">Efe Okon</span></span><Badge tone="good">Verified</Badge></div><div className="mt-4 grid gap-4 sm:grid-cols-2"><Field label="Bank" defaultValue="GTBank" /><Field label="Account number" inputMode="numeric" placeholder="10 digits" /></div><Button kind="ink" className="mt-4">Update account</Button><p className="mt-3 text-[12.5px] text-muted">We check the account name with your bank, and email you whenever this changes.</p></Card>}
        {tab === "Security" && <>
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4 md:p-5"><div className="min-w-0 flex-1"><h2 className="text-[14px]">Two-step sign-in</h2><p className="mt-0.5 text-[13.5px] text-ink-2">Ask for an authenticator code when you sign in on a new device.</p></div><button type="button" role="switch" aria-checked={two} aria-label="Two-step sign-in" onClick={() => setTwo(!two)} className={`relative h-7 w-12 rounded-full transition-colors ${two ? "bg-ink" : "bg-line-2"}`}><span className={`absolute top-0.5 size-6 rounded-full bg-white transition-all ${two ? "left-[22px]" : "left-0.5"}`} /></button></Card>
          <Card className="p-4 md:p-5"><h2 className="text-[14px]">Password</h2><p className="mt-0.5 text-[13.5px] text-ink-2">Last changed 3 months ago.</p><Button kind="line" size="s" className="mt-3">Change password</Button></Card>
          <Card><CardHead title="Signed-in devices" right={<Button kind="line" size="s">Sign out everywhere</Button>} /><ul className="divide-y divide-line">{[["Chrome on Windows", "Lagos · This device"], ["Safari on iPhone", "Lagos · 2 days ago"]].map(([d, w]) => (<li key={d} className="flex items-center justify-between gap-3 px-4 py-3 text-[14px] md:px-5"><span><span className="block font-medium">{d}</span><span className="block text-[12.5px] text-muted">{w}</span></span>{!w!.includes("This") && <Button kind="ghost" size="s">Sign out</Button>}</li>))}</ul></Card>
        </>}
        {tab === "Notifications" && <Card><ul className="divide-y divide-line">{[["Payment reminders", "3 days and 1 day before the due date"], ["Receipts", "When your payment is confirmed"], ["Payouts", "When you or your circle receive a pot"], ["Member activity", "When someone joins or pays"]].map(([t, d]) => (<li key={t} className="flex items-center justify-between gap-4 px-4 py-3.5 md:px-5"><span><span className="block text-[14px] font-medium">{t}</span><span className="block text-[13px] text-muted">{d}</span></span><input type="checkbox" aria-label={t} defaultChecked className="size-5 accent-[#111112]" /></li>))}</ul></Card>}
      </div>
    </Page>
  );
}

// ---------- Admin console ----------
export function Admin() {
  return (
    <Page title="Admin" sub="The health of every circle and every kobo.">
      <Card className="grid grid-cols-2 gap-5 p-4 md:grid-cols-4 md:p-5"><Stat label="Circles running" value="128" note="1,024 members" /><Stat label="In all pools" value={naira(1_843_000_000)} /><Stat label="Overdue cycles" value="3" note="Needs a look" hot /><div><p className="text-[12.5px] text-muted">Books, last night</p><p className="mt-2 flex items-center gap-1.5 text-[15px] font-medium text-good"><Icon name="check" size={17} />0 problems</p><p className="text-[12.5px] text-muted">Checked at 02:00</p></div></Card>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card><CardHead title="Overdue cycles" sub="Fewest paid first" /><ul className="divide-y divide-line">{[["Yaba market women", "Cycle 4 · 6 days late", 5, 8], ["Ikeja tech circle", "Cycle 2 · 3 days late", 3, 4], ["Surulere friends", "Cycle 7 · 1 day late", 9, 10]].map(([n, d, p, t]) => (<li key={n as string} className="flex items-center gap-3 px-4 py-3 md:px-5"><Ring size={36} weight={6} segs={Array.from({ length: t as number }, (_, i) => (i < (p as number) ? "paid" : "due"))} label={`${p} of ${t} paid`} /><span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{n}</span><span className="block text-[12.5px] text-hot">{d}</span></span><span className="num text-[13px] text-muted">{p}/{t} paid</span></li>))}</ul></Card>
        <Card><CardHead title="Needs review" sub="Money that didn't go as planned" /><ul className="divide-y divide-line">{[["Payout failed, retrying", "Cycle 3, Abuja nurses · ₦300,000", "warn" as const, "Retrying"], ["Charged twice, refund due", "ajo_77c1e0 · ₦10,000", "hot" as const, "Refund"], ["Wrong amount", "ajo_31fd92 · expected ₦20,000, got ₦2,000", "hot" as const, "Review"]].map(([t, d, tone, a]) => (<li key={t} className="flex items-center gap-3 px-4 py-3 md:px-5"><span className="min-w-0 flex-1"><span className="block text-[14px] font-medium">{t}</span><span className="block truncate text-[12.5px] text-muted">{d}</span></span><Badge tone={tone as "warn" | "hot"}>{a}</Badge></li>))}</ul></Card>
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
        <Block title="First visit, no circles"><Card className="p-8 text-center"><div className="flex justify-center"><Ring size={72} weight={11} segs={["due", "due", "due", "due", "due"]} label="" /></div><h3 className="mt-4 text-[18px]">Start your first circle</h3><p className="mx-auto mt-1 max-w-[34ch] text-[13.5px] text-ink-2">Create one and invite your people, or open an invite link someone sent you.</p><LinkButton to="/circles/new" kind="ink" className="mt-4">Create a circle</LinkButton></Card></Block>
        <Block title="You're late"><Card className="p-5"><div className="flex items-center gap-4"><Ring size={72} weight={11} segs={["paid", "paid", "paid", "paid", "late"]} label="You are late" /><div className="min-w-0"><Badge tone="hot">2 days late</Badge><p className="mt-1.5 text-[14.5px] leading-snug font-medium">Chi Eze is waiting on your ₦10,000.</p></div></div><Button kind="hot" className="mt-4 w-full">Pay ₦10,000 now</Button></Card></Block>
        <Block title="Payment didn't go through"><Card className="p-5"><span className="grid size-10 place-items-center rounded-full bg-hot-tint text-hot"><Icon name="alert" /></span><h3 className="mt-3 text-[16px]">Your bank declined the payment</h3><p className="mt-1 text-[13.5px] text-ink-2">You weren't charged. Try again, or use a different card.</p><Button kind="ink" className="mt-3">Try again</Button></Card></Block>
        <Block title="Waiting for confirmation"><Card className="p-5"><span className="grid size-10 place-items-center rounded-full bg-warn-tint text-warn"><span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" /></span><h3 className="mt-3 text-[16px]">Confirming with Paystack</h3><p className="mt-1 text-[13.5px] text-ink-2">If you paid, it will show here shortly. You won't be charged twice.</p></Card></Block>
        <Block title="Your payout is on hold"><Card className="p-5"><span className="grid size-10 place-items-center rounded-full bg-warn-tint text-warn"><Icon name="bank" /></span><h3 className="mt-3 text-[16px]">Add your bank account to receive ₦50,000</h3><p className="mt-1 text-[13.5px] text-ink-2">It's your turn. We'll send it as soon as your account is added.</p><LinkButton to="/settings" kind="ink" className="mt-3">Add account</LinkButton></Card></Block>
        <Block title="A payout failed"><Card className="p-5"><span className="grid size-10 place-items-center rounded-full bg-warn-tint text-warn"><Icon name="alert" /></span><h3 className="mt-3 text-[16px]">The transfer to Chi Eze failed</h3><p className="mt-1 text-[13.5px] text-ink-2">The money is safely back in the pool, and we'll retry automatically. Nothing is lost.</p></Card></Block>
        <Block title="No connection"><Card className="p-5"><span className="grid size-10 place-items-center rounded-full bg-sunk text-ink-2"><Icon name="x" /></span><h3 className="mt-3 text-[16px]">You're offline</h3><p className="mt-1 text-[13.5px] text-ink-2">Your circles are safe. We'll refresh when you're back.</p><Button kind="line" className="mt-3">Try again</Button></Card></Block>
        <Block title="Invite no longer valid"><Card className="p-5"><span className="grid size-10 place-items-center rounded-full bg-sunk text-ink-2"><Icon name="lock" /></span><h3 className="mt-3 text-[16px]">This invite has expired</h3><p className="mt-1 text-[13.5px] text-ink-2">Ask the person who sent it for a new link.</p></Card></Block>
      </div>
    </Page>
  );
}

