import { type CSSProperties, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { paymentFeeMinor } from "@ajo/shared/rules";
import { Link } from "react-router-dom";
import { faqs } from "../lib/faqs";
import { naira } from "../lib/format";
import { demoOnly } from "../lib/api";
import { useLang } from "../lib/lang";
import { Art, type ArtName, Badge, Icon, NameRingClassic, Stamp, ThemeToggle } from "../ui";
import { useInstallAction } from "../ui/phone";
import { LangSelect } from "../ui/pickers";
import { SealedRingClassic } from "../ui/seal";
import { Brand } from "../ui/brand";

const MEMBERS = ["Ada Obi", "Bola Ade", "Blessing", "Dayo Musa", "Efe Okon"];
const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

function useSeen<T extends Element>(ref: RefObject<T | null>) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen]);
  return seen;
}

/** A 24px copy of the hero photo, shown blurred while the real one downloads. */
const HERO_PREVIEW =
  "data:image/webp;base64,UklGRhIBAABXRUJQVlA4IAYBAAAwBgCdASoYABIAPtFepk6oJSMiKAqpABoJYwCxHuI31RjbRRdgi6ggZ2Hx3yDCEoFO7MaqlbZVFx+AAPzYe81zFGEw2cPPTjnP3ZW8q1zL8JLkCXcboIqVFthSO+rkZVMgZwgZNtuVrGnOeJCwTdiMP1zDssPqhltOhR0cRRCpNQJb2Ldhc4HrGtra7Rc+TzmpGdEizgwPUFOKeiS8sjzplAQa++SUi6M+Y3FTcxyLiJI7GBtZtU+bfbBTcKnLo4jOadliF0oHX9UItqz7v1baR5n/NheQyEYa5Gs2X3bnG2KfBMzIi/2irqYrklsVt+rvvMNhTBwXr4mzGpibLZAvrdqKAAAA";

function Door({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return demoOnly ? (
    <a href={`/demo${to}`} className={className}>
      {children}
    </a>
  ) : (
    <Link to={to} className={className} viewTransition>
      {children}
    </Link>
  );
}

function Reveal({ children, wait = 0, className = "" }: { children: ReactNode; wait?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref);
  return (
    <div ref={ref} className={`reveal ${seen ? "in" : ""} ${className}`} style={delay(wait)}>
      {children}
    </div>
  );
}

function useTween(target: number, ms = 600) {
  const [value, setValue] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = target;
      setValue(target);
      return;
    }
    const from = current.current;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      const next = from + (target - from) * (1 - (1 - p) ** 3);
      current.current = next;
      setValue(next);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

function CountTo({ value }: { value: number }) {
  const shown = useTween(value);
  return <>{naira(Math.round(shown / 10_000) * 10_000)}</>;
}

function TopBar({ shown }: { shown: boolean }) {
  const { t } = useLang();
  return (
    <div
      className={`fixed inset-x-0 top-0 z-40 border-line border-b bg-white/95 backdrop-blur-md transition-transform duration-250 ${
        shown ? "visible translate-y-0" : "invisible -translate-y-full"
      }`}
    >
      <div className="mx-auto flex h-[64px] max-w-[1280px] items-center justify-between gap-4 px-4 md:h-[68px] md:px-10">
        <Brand size={30} />
        <nav aria-label="Site" className="hidden items-center gap-9 font-medium text-[15px] text-ink-2 lg:flex">
          <a href="#how" className="transition-colors hover:text-ink">
            {t("How it works")}
          </a>
          <a href="#trust" className="transition-colors hover:text-ink">
            {t("Why trust it")}
          </a>
          <a href="#cost" className="transition-colors hover:text-ink">
            {t("What it costs")}
          </a>
          <a href="/demo" className="transition-colors hover:text-ink">
            {t("Live demo")}
          </a>
        </nav>
        <div className="flex items-center gap-4">
          <Door to="/signin" className="tap hidden font-semibold text-[15px] text-ink hover:text-hot sm:block">
            {t("Sign in")}
          </Door>
          <Door
            to="/start"
            className="inline-flex min-h-11 items-center rounded-full bg-hot px-5 font-semibold text-[14.5px] text-white shadow-[0_10px_22px_-12px_rgb(33_63_145/0.8)] transition-colors hover:bg-hot-2"
          >
            {t("Start a circle")}
          </Door>
        </div>
      </div>
    </div>
  );
}

/** Big, soft 3D pictures for the website's cards, matched to what each card is about. */
const LANDING_ART: Record<string, ArtName> = {
  card: "card",
  bell: "notify-heart",
  user: "boy",
  check: "tick",
  bank: "money-bag",
  mail: "chat",
  shield: "shield",
  search: "mobile",
  sliders: "calendar",
  home: "wallet",
  ring: "medal",
  calendar: "chat-bubble",
  lock: "lock",
  alert: "megaphone",
  up: "rocket",
};
const FeatureArt = ({ icon }: { icon: string }) => (
  <span aria-hidden className="grid size-16 place-items-center rounded-[18px] bg-brand-tint">
    <Art name={LANDING_ART[icon] ?? "star"} size={50} />
  </span>
);

function Story() {
  const { t } = useLang();
  const beats = [
    t("Five people. One pot."),
    t("Ada pays first."),
    t("Bola pays. Nobody had to call."),
    t("Blessing pays too, like everybody else."),
    t("Dayo pays from the bus."),
    t("Efe pays last. Everyone has paid."),
    t("₦50,000 goes to Blessing. Once."),
  ];
  const last = beats.length - 1;
  const section = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const [inView, setInView] = useState(false);
  const [mine, setMine] = useState(false);

  useEffect(() => {
    const el = section.current;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!el || calm || typeof IntersectionObserver === "undefined") {
      setStep(last);
      return;
    }
    const io = new IntersectionObserver(([e]) => setInView(!!e?.isIntersecting), {
      rootMargin: "-25% 0px -25% 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [last]);

  useEffect(() => {
    if (!inView || mine || step >= last) return;
    const timer = window.setTimeout(() => setStep((s) => s + 1), step === 0 ? 1500 : 1300);
    return () => window.clearTimeout(timer);
  }, [inView, mine, step, last]);

  const paid = Math.min(step, 5);
  const unpaid = [0, 1, 2, 3, 4].filter((i) => i >= paid);
  return (
    <section
      ref={section}
      id="how"
      aria-label={t("One cycle, start to finish")}
      className="border-line border-b bg-sunk"
    >
      <div className="mx-auto max-w-[1280px] px-4 py-16 md:px-10 md:py-28">
        <div className="paper grid items-center gap-8 p-5 md:grid-cols-[1.15fr_0.85fr] md:gap-12 md:p-8">
          <div className="order-2 md:order-1">
            <span className="eyebrow">{t("One cycle, start to finish")}</span>
            <h2 className="display mt-3 grid text-[24px] md:text-[clamp(26px,2.8vw,34px)]">
              <span className="sr-only">{beats[last]}</span>
              {beats.map((beat, i) => (
                <span
                  key={beat}
                  aria-hidden
                  className={`block transition-[opacity,transform] ease-[cubic-bezier(0.2,0.7,0.2,1)] [grid-area:1/1] motion-reduce:transition-none ${
                    i === step
                      ? "translate-y-0 opacity-100 delay-150 duration-500"
                      : i < step
                        ? "-translate-y-4 opacity-0 delay-0 duration-250"
                        : "translate-y-4 opacity-0 delay-0 duration-250"
                  }`}
                >
                  {beat}
                </span>
              ))}
            </h2>
            <ol className="mt-5 hidden divide-y divide-line border-line border-y md:block">
              {MEMBERS.map((name, i) => (
                <li key={name} className="flex min-h-11 items-center justify-between text-[14.5px]">
                  <span
                    className={`font-medium transition-colors duration-300 ${i < paid ? "text-ink" : "text-muted"}`}
                  >
                    {name}
                  </span>
                  {i < paid ? <Stamp key={`${i}-paid`}>PAID</Stamp> : <Badge>{t("Waiting")}</Badge>}
                </li>
              ))}
            </ol>
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
              <ol className="flex gap-1" aria-label={t("One cycle, start to finish")}>
                {beats.map((beat, i) => (
                  <li key={beat}>
                    <button
                      type="button"
                      aria-label={`${i + 1}. ${beat}`}
                      aria-current={i === step ? "step" : undefined}
                      onClick={() => {
                        setMine(true);
                        setStep(i);
                      }}
                      className="group grid h-7 w-7 place-items-center md:w-8"
                    >
                      <span
                        className={`block h-1.5 w-full rounded-full transition-colors ${
                          i <= step ? "bg-hot" : "bg-line group-hover:bg-muted"
                        }`}
                      />
                    </button>
                  </li>
                ))}
              </ol>
              {step === last && (
                <button
                  type="button"
                  onClick={() => {
                    setMine(false);
                    setStep(0);
                  }}
                  className="font-semibold text-[14.5px] text-ink-2 underline underline-offset-4 hover:text-hot"
                >
                  {t("Watch again")}
                </button>
              )}
            </div>
          </div>
          <div className="cover-pod order-1 p-5 md:order-2 md:p-6">
            <SealedRingClassic seed="office" forceLightTheme>
              <NameRingClassic names={MEMBERS} unpaid={unpaid} label={beats[last]!}>
                <p className="tiny-caps text-muted">{step >= last ? t("Sent to Blessing") : t("Collected so far")}</p>
                <p className="display my-1.5 text-[length:min(10cqi,46px)] tabular-nums">
                  <CountTo value={paid * 1_000_000} />
                </p>
                {step >= last ? (
                  <div className="mt-1">
                    <Stamp key="sent" size="m">
                      SENT
                    </Stamp>
                  </div>
                ) : (
                  <p className="tiny-caps text-muted">{t("{a} of {b} paid", { a: paid, b: 5 })}</p>
                )}
              </NameRingClassic>
            </SealedRingClassic>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Side-by-side operational comparison (replaces the old handwritten notebook gimmick). */
function Comparison() {
  const { t } = useLang();
  const card = useRef<HTMLOListElement>(null);
  const seen = useSeen(card);
  const legacyRows = [
    ["Ada Obi", "₦10,000", "ok"],
    ["Bola Ade", "₦10,000 ?", "warn"],
    ["Blessing", "₦5,000 / ₦10,000", "warn"],
    ["Dayo Musa", "—", "hot"],
    ["Efe Okon", "—", "hot"],
  ] as const;

  return (
    <section id="notebook" className="border-line border-b bg-white">
      <div className="mx-auto max-w-[1280px] px-4 py-16 md:px-10 md:py-28">
        <Reveal className="max-w-[60ch]">
          <h2 className="display text-[30px] md:text-[46px] lg:text-[52px]">
            {t("Ajo always ran on trust. Now the trust has a receipt.")}
          </h2>
          <p className="mt-3 text-[15.5px] text-ink-2 leading-relaxed">
            {t("One book, one person's memory, and a long argument on WhatsApp.")}
          </p>
        </Reveal>

        <Reveal wait={100} className="mt-8 grid items-stretch gap-6 md:mt-10 md:grid-cols-2">
          {/* Card 1: Unstructured Manual Tracking */}
          <div className="paper flex flex-col bg-sunk/40">
            <div className="paper-head flex items-center justify-between gap-3 px-5 py-3">
              <span className="font-semibold text-[15.5px] text-ink-2">{t("The old way.")}</span>
              <Badge tone="warn">WhatsApp</Badge>
            </div>
            <ol className="flex-1 divide-y divide-line px-5">
              {legacyRows.map(([name, status, tone]) => (
                <li key={name} className="flex min-h-[46px] items-center justify-between gap-3 text-[15.5px]">
                  <span className="font-medium text-ink-2">{name}</span>
                  <span
                    className={`font-mono text-[14px] ${
                      tone === "hot" ? "text-hot" : tone === "warn" ? "text-warn" : "text-muted"
                    }`}
                  >
                    {status}
                  </span>
                </li>
              ))}
            </ol>
            <div className="flex items-baseline justify-between border-line border-t bg-sunk/70 px-5 py-3.5">
              <span className="text-[14.5px] text-muted">{t("You know this notebook.")}</span>
              <span className="num font-semibold text-[18px] text-muted line-through">₦50,000</span>
            </div>
          </div>

          {/* Card 2: Deterministic Ajo Ledger */}
          <div className="paper flex flex-col">
            <div className="paper-head flex items-center justify-between gap-3 px-5 py-3">
              <div className="flex items-center gap-2.5">
                <Brand />
                <span className="text-[14.5px] text-muted">{t("With Ajo.")}</span>
              </div>
              <Badge tone="good">{t("Cycle {a} of {b}", { a: 2, b: 5 })}</Badge>
            </div>
            <ol ref={card} className="flex-1 divide-y divide-line px-5">
              {MEMBERS.map((name) => (
                <li key={name} className="flex min-h-[46px] items-center justify-between gap-3 text-[15.5px]">
                  <span className="font-semibold text-ink">{name}</span>
                  <span className={seen ? "rise" : "invisible"}>
                    <Stamp>PAID</Stamp>
                  </span>
                </li>
              ))}
            </ol>
            <div className="flex items-baseline justify-between border-line border-t bg-head px-5 py-3.5">
              <span className="text-[14.5px] text-ink-2">{t("Same people. Nothing to argue about.")}</span>
              <span className="display text-[20px] text-ink">₦50,000</span>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Why() {
  const { t } = useLang();
  const each = 1_000_000;
  const people = 5;
  const pot = each * people;
  const [turn, setTurn] = useState(2);
  const alone = each * turn;
  const bars = [
    [t("Saving alone, by then"), alone, "bg-ink/75"],
    [t("In the circle, on your turn"), pot, "bg-hot"],
  ] as const;

  return (
    <section id="why" className="border-line border-b bg-sunk">
      <div className="mx-auto grid max-w-[1280px] items-center gap-8 px-4 py-12 md:grid-cols-[1fr_1fr] md:gap-14 md:px-10 md:py-20">
        <Reveal>
          <h2 className="display max-w-[16ch] text-[30px] md:text-[46px] lg:text-[52px]">
            {t("So what do you actually get?")}
          </h2>
          <p className="mt-3.5 max-w-[46ch] text-[16px] text-ink-2 leading-relaxed">
            {t("The whole pot at once, sooner than you could save it alone. No loan, no interest to pay back.")}
          </p>
          <p className="mt-3 max-w-[46ch] text-[14.5px] text-muted leading-relaxed">
            {t(
              "A savings app can pay you interest, and Ajo doesn't. If you can save alone and you're in no hurry, that may suit you better. Ajo is for when you need the lump sum, and for the people who help you get there.",
            )}
          </p>
        </Reveal>
        <Reveal wait={100}>
          <div className="paper p-5 md:p-6">
            <p className="font-semibold text-[15.5px]">
              {t("Five people, {amount} a month. Pick your turn:", { amount: naira(each) })}
            </p>
            <div
              role="group"
              aria-label={t("Your turn")}
              className="mt-2.5 grid grid-cols-5 gap-1 rounded-[6px] border border-line bg-sunk p-0.5"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={turn === n}
                  onClick={() => setTurn(n)}
                  className={`num min-h-9 rounded-[5px] font-semibold text-[15.5px] transition-colors ${
                    turn === n ? "seg-on" : "text-ink-2 hover:text-ink"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <dl className="mt-5 grid gap-4">
              {bars.map(([label, amount, colour]) => (
                <div key={label}>
                  <dt className="flex items-baseline justify-between gap-3 text-[15px] text-ink-2">
                    {label}
                    <b className="display text-[20px] text-ink tabular-nums md:text-[24px]">{naira(amount)}</b>
                  </dt>
                  <dd className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunk">
                    <span
                      className={`block h-full rounded-full transition-[width] duration-500 ${colour}`}
                      style={{ width: `${(amount / pot) * 100}%` }}
                    />
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-5 border-line border-t pt-3.5 text-[15.5px] text-ink-2 leading-relaxed" aria-live="polite">
              {turn === people
                ? t("Last turn: the same {pot} you'd have saved alone. What you got is that nobody let you stop.", {
                    pot: naira(pot),
                  })
                : t(
                    "Turn {n}: you've paid {paid}, and the {pot} pot is yours. The rest you pay over the next {left} months, with no interest. A circle can hold back part of an early pot until you finish paying.",
                    {
                      n: turn,
                      paid: naira(alone),
                      pot: naira(pot),
                      left: people - turn,
                    },
                  )}
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Cost() {
  const { t } = useLang();
  const amount = 1_000_000;
  const fee = paymentFeeMinor(amount);
  const rows = [
    [t("Starting a circle"), t("Free")],
    [t("Monthly fee"), t("None")],
    [t("Cash circles"), t("Free")],
    [t("Paying through Ajo"), fee ? t("Paystack's charge, plus 0.5% to Ajo, never more than ₦500") : t("Free")],
  ];
  return (
    <section id="cost" className="border-line border-b bg-white">
      <div className="mx-auto grid max-w-[1280px] items-center gap-8 px-4 py-12 md:grid-cols-[1.15fr_0.85fr] md:gap-14 md:px-10 md:py-20">
        <div>
          <Reveal>
            <h2 className="display text-[30px] md:text-[46px] lg:text-[52px]">{t("What it costs.")}</h2>
            <p className="mt-3 max-w-[46ch] text-[15.5px] text-ink-2 leading-relaxed">
              {fee
                ? t("You only pay a small fee when you pay in, and you see it before you do. Nothing is added later.")
                : t("You pay exactly what the circle asks. No fee is added.")}
            </p>
          </Reveal>
          <dl className="mt-6 divide-y divide-line border-line border-y">
            {rows.map(([k, v], i) => (
              <Reveal
                key={k}
                wait={i * 70}
                className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3.5"
              >
                <dt className="font-semibold text-[14.5px]">{k}</dt>
                <dd className="text-[15.5px] text-ink-2">{v}</dd>
              </Reveal>
            ))}
          </dl>
        </div>
        <Reveal wait={100}>
          <div className="paper mx-auto w-full max-w-[420px]">
            <div className="paper-head flex items-center justify-between gap-3 px-5 py-3">
              <span className="font-semibold text-[15px]">
                {t("Paying {amount} through Paystack", { amount: naira(amount) })}
              </span>
            </div>
            <div className="p-5 md:p-6">
              <p className="display text-[30px] md:text-[34px]">{naira(amount + fee)}</p>
              <dl className="mt-4 divide-y divide-line border-line border-t text-[15px]">
                {[
                  [t("Goes to the circle"), naira(amount)],
                  [t("Payment fee"), fee ? naira(fee) : t("Free")],
                  [t("You pay in all"), naira(amount + fee)],
                ].map(([k, v], idx) => (
                  <div
                    key={k}
                    className={`flex justify-between gap-4 py-2.5 ${idx === 2 ? "font-semibold text-ink" : ""}`}
                  >
                    <dt className={idx === 2 ? "" : "text-muted"}>{k}</dt>
                    <dd className="num">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Questions() {
  const { t } = useLang();
  return (
    <section id="questions" className="border-line border-b bg-sunk">
      <div className="mx-auto grid max-w-[1280px] items-start gap-8 px-4 py-12 md:grid-cols-[0.8fr_1.2fr] md:gap-14 md:px-10 md:py-20">
        <Reveal>
          <h2 className="display text-[30px] md:text-[46px] lg:text-[52px]">{t("Questions people ask.")}</h2>
        </Reveal>
        <Reveal wait={100} className="paper px-5 md:px-6 [&>details:last-child]:border-b-0">
          {faqs(t)
            .slice(0, 6)
            .map(([q, a]) => (
              <details key={q} className="group border-line border-b">
                <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between gap-4 py-3.5 font-semibold text-[15px] leading-snug group-open:text-hot md:text-[16px] [&::-webkit-details-marker]:hidden">
                  {q}
                  <Icon
                    name="plus"
                    size={16}
                    className="shrink-0 text-muted transition-transform group-open:rotate-45"
                  />
                </summary>
                <p className="max-w-[62ch] pb-4 text-[15.5px] text-ink-2 leading-relaxed">{a}</p>
              </details>
            ))}
        </Reveal>
      </div>
    </section>
  );
}

export function Landing() {
  const { t } = useLang();
  const install = useInstallAction();
  const [watching, setWatching] = useState(false);
  useEffect(() => setWatching(true), []);

  const [rest, setRest] = useState(false);
  useEffect(() => {
    const go = () => setRest(true);
    if (typeof window.requestIdleCallback !== "function") {
      const timer = window.setTimeout(go, 60);
      return () => window.clearTimeout(timer);
    }
    const id = window.requestIdleCallback(go, { timeout: 400 });
    return () => window.cancelIdleCallback(id);
  }, []);

  useEffect(() => {
    if (rest && window.location.hash) document.querySelector(window.location.hash)?.scrollIntoView();
  }, [rest]);

  const heroText = useRef<HTMLDivElement>(null);
  const [pastHero, setPastHero] = useState(false);
  useEffect(() => {
    const el = heroText.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setPastHero(!!e && !e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const featureIcons = [
    "card",
    "bell",
    "user",
    "check",
    "bank",
    "mail",
    "shield",
    "search",
    "sliders",
    "home",
    "ring",
    "calendar",
  ] as const;

  const features = [
    [t("Autopay"), t("Set it once and never be the late one.")],
    [t("Reminders"), t("3 days and 1 day before. Nobody plays debt collector.")],
    [t("Member records"), t("See who pays on time, for everyone in your circle.")],
    [t("Receipts"), t("One for every payment, ready to print.")],
    [t("The statement"), t("Every kobo, in order, from a ledger no one can edit.")],
    [t("Pidgin"), t("The whole point is that everybody understands it.")],
    [t("Sealed book"), t("Your own phone checks that no line was changed.")],
    [t("Receipts anyone can scan"), t("The end of the fake alert. It says GENUINE, or it doesn't.")],
    [
      t("Swap turns, by agreement"),
      t("School fees due early? Ask. Everyone sees it happened, and no money changes hands."),
    ],
    [t("Cash circles"), t("Keep your collector. Both sides confirm every handover, and the record stays honest.")],
    [
      t("Your record goes with you"),
      t("Years of paying on time count, wherever you go next. Only you decide who sees them."),
    ],
    [
      t("Five languages, little data"),
      t("English, Pidgin, Yoruba, Igbo and Hausa, on a cheap phone and a bad network."),
    ],
  ];

  const stops = [
    [
      "calendar",
      t("They get a few days of grace."),
      t("Life happens. The number of days is fixed before the circle starts, so nobody has to beg."),
    ],
    [
      "shield",
      t("Part of their pot was held back."),
      t("Whoever collects early leaves some behind until they finish paying. That money covers them first."),
    ],
    [
      "bank",
      t("The pot still goes out."),
      t("With what is really there. One person can't freeze everybody else's money."),
    ],
    [
      "lock",
      t("The debt follows them."),
      t("It comes out of their own pot, and they can't join another circle until it's paid."),
    ],
  ] as const;

  const trust = [
    [
      "shield",
      t("No one can change the record."),
      t(
        "Every kobo is written twice in a ledger that only ever grows. If the books don't balance, the database refuses the entry.",
      ),
    ],
    [
      "lock",
      t("The browser doesn't decide the amount."),
      t("The circle does. Nobody pays ₦1 and gets marked as paid."),
    ],
    [
      "check",
      t("A retry can't pay twice."),
      t("One claim, one reference. Run the payout a hundred times and it still pays once."),
    ],
    [
      "bank",
      t("Paystack's word gets checked."),
      t("Every confirmation is signature-checked, then verified again before it counts."),
    ],
  ] as const;

  return (
    <div className={`landing overflow-x-clip bg-white ${watching ? "watching" : ""}`}>
      {/* HERO SECTION: index.html's <template id="first-hero"> is a copy of this, made from the built page */}
      <section className="relative border-line border-b bg-white">
        <header className="relative z-20 border-line border-b bg-white">
          <div className="mx-auto flex h-[64px] max-w-[1280px] items-center justify-between gap-3 px-4 md:h-[76px] md:px-10">
            <Brand size={30} />
            <nav aria-label="Site" className="hidden items-center gap-9 font-medium text-[15px] text-ink-2 lg:flex">
              <a href="#how" className="transition-colors hover:text-ink">
                {t("How it works")}
              </a>
              <a href="#trust" className="transition-colors hover:text-ink">
                {t("Why trust it")}
              </a>
              <a href="#cost" className="transition-colors hover:text-ink">
                {t("What it costs")}
              </a>
              <a href="/demo" className="transition-colors hover:text-ink">
                {t("Live demo")}
              </a>
            </nav>
            <div className="flex items-center gap-2.5">
              <LangSelect />
              <Door to="/signin" className="px-2 font-semibold text-[15px] text-ink transition-colors hover:text-hot">
                {t("Sign in")}
              </Door>
              <Door
                to="/start"
                className="btn-ink hidden min-h-11 items-center gap-1.5 rounded-full px-5 font-semibold text-[14.5px] shadow-[0_10px_22px_-12px_rgb(33_63_145/0.8)] md:inline-flex"
              >
                {t("Start a circle")}
              </Door>
            </div>
          </div>
        </header>

        <div className="mx-auto grid max-w-[1280px] items-center gap-8 px-4 pt-8 pb-12 md:px-10 md:pt-12 md:pb-18 lg:grid-cols-[1fr_1.12fr] lg:gap-14">
          <div ref={heroText}>
            <div className="line-up mb-4">
              <span className="eyebrow">
                <span aria-hidden className="size-1.5 rounded-full bg-hot" />
                {t("No one can change the record.")}
              </span>
            </div>
            <h1 className="display line-up text-[40px] leading-[1.04] md:text-[clamp(48px,5vw,72px)]">
              {t("Ajo, without the ").trim()} <span className="text-hot">wahala.</span>
            </h1>
            <p
              className="line-up mt-5 max-w-[44ch] text-[16.5px] text-ink-2 leading-relaxed md:text-[18.5px]"
              style={delay(120)}
            >
              {t(
                "Fixed contributions. Reminders nobody has to send. A book every member can check. A pot that pays out exactly once.",
              )}
            </p>
            <div className="line-up mt-6 flex flex-wrap gap-2.5" style={delay(220)}>
              <Door
                to="/start"
                className="btn-ink inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full px-7 font-semibold text-[15.5px] sm:w-auto"
              >
                {t("Start a circle")}
                <Icon name="arrow" size={15} />
              </Door>
              <a
                href="/demo"
                className="btn-line inline-flex min-h-[52px] w-full items-center justify-center rounded-full border border-line bg-white px-7 font-semibold text-[15.5px] text-ink transition-colors hover:border-ink/30 hover:bg-sunk sm:w-auto"
              >
                {t("Try the live demo")}
              </a>
            </div>
            <p className="line-up mt-3 text-[14px] text-muted" style={delay(300)}>
              {t("No account needed for the demo. Test mode: no real money moves.")}
            </p>
            <dl
              className="line-up mt-6 grid grid-cols-1 divide-y divide-line rounded-[8px] border border-line bg-sunk/60 sm:grid-cols-3 sm:divide-x sm:divide-y-0"
              style={delay(360)}
            >
              <div className="px-3.5 py-2.5">
                <dt className="font-semibold text-[14.5px] text-ink">{t("Nobody can change the record")}</dt>
                <dd className="mt-0.5 text-[13.5px] text-muted">{t("Checked on your own phone")}</dd>
              </div>
              <div className="px-3.5 py-2.5">
                <dt className="font-semibold text-[14.5px] text-ink">{t("Every naira adds up")}</dt>
                <dd className="mt-0.5 text-[13.5px] text-muted">{t("The statement always balances")}</dd>
              </div>
              <div className="px-3.5 py-2.5">
                <dt className="font-semibold text-[14.5px] text-ink">{t("Receipts anyone can check")}</dt>
                <dd className="mt-0.5 text-[13.5px] text-muted">{t("Scan the QR code")}</dd>
              </div>
            </dl>
          </div>

          <div className="line-up relative pb-6 md:pb-0" style={delay(400)}>
            <div
              className="overflow-hidden rounded-[28px] bg-sunk bg-cover bg-center shadow-[0_34px_70px_-32px_rgb(11_34_87/0.55)]"
              style={{ backgroundImage: `url(${HERO_PREVIEW})` }}
            >
              <img
                src="/img/hero/circle-960.webp"
                srcSet="/img/hero/circle-640.webp 640w, /img/hero/circle-960.webp 960w, /img/hero/circle-1400.webp 1400w"
                sizes="(min-width: 1024px) 640px, 100vw"
                width="1400"
                height="1050"
                alt=""
                fetchPriority="high"
                className="block aspect-[4/3] w-full object-cover"
              />
            </div>
            <div className="hero-chip absolute bottom-0 left-3 md:bottom-8 md:-left-6">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-hot text-white">
                <Icon name="check" size={20} />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-[15px] text-ink">{t("Pot handed over")}</span>
                <span className="num block text-[14px] text-muted">Tunde · ₦250,000</span>
              </span>
            </div>
            <div className="hero-chip absolute top-3 right-3 md:top-8 md:-right-6">
              <svg aria-hidden viewBox="0 0 40 40" className="size-10 shrink-0 -rotate-90">
                <circle cx="20" cy="20" r="15" fill="none" stroke="var(--color-line)" strokeWidth="5" />
                <circle
                  cx="20"
                  cy="20"
                  r="15"
                  fill="none"
                  stroke="var(--color-hot)"
                  strokeWidth="5"
                  strokeDasharray="16.85 2"
                />
              </svg>
              <span className="min-w-0">
                <span className="block font-semibold text-[15px] text-ink">{t("{a} of {b} paid", { a: 5, b: 5 })}</span>
                <span className="block text-[14px] text-muted">{t("Five people. One pot.")}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {rest && (
        <>
          <TopBar shown={pastHero} />

          <Story />
          <Comparison />
          <Why />

          {/* Default & Missed-Payment Safeguards — 4-Column Enterprise Card Grid */}
          <section className="border-line border-b bg-white">
            <div className="mx-auto max-w-[1280px] px-4 py-16 md:px-10 md:py-28">
              <Reveal>
                <h2 className="display max-w-[18ch] text-[30px] md:text-[46px] lg:text-[52px]">
                  {t("What happens if someone stops paying?")}
                </h2>
                <Link
                  to="/protection"
                  viewTransition
                  className="mt-4 inline-flex items-center gap-1.5 font-semibold text-[15.5px] text-hot hover:underline"
                >
                  {t("Read how Ajo protects your money")} <Icon name="arrow" size={15} />
                </Link>
              </Reveal>
              <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {stops.map(([icon, h, d], i) => (
                  <li key={h} className="paper flex flex-col p-6 md:p-7">
                    <Reveal wait={i * 80}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="num font-bold text-[15px] text-hot">0{i + 1}</span>
                        <FeatureArt icon={icon} />
                      </div>
                      <h3 className="mt-5 font-bold text-[18px] tracking-[-0.02em]">{h}</h3>
                      <p className="mt-2 text-[15px] text-ink-2 leading-relaxed">{d}</p>
                    </Reveal>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* Platform Capabilities Bento + Mobile Ring Showcase */}
          <section className="border-line border-b bg-sunk">
            <div className="mx-auto max-w-[1280px] px-4 py-16 md:px-10 md:py-28">
              <Reveal>
                <h2 className="display max-w-[18ch] text-[30px] md:text-[46px] lg:text-[52px]">
                  {t("A real product. Not a spreadsheet with a logo.")}
                </h2>
              </Reveal>
              <div className="mt-10 grid items-start gap-6 lg:mt-14 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-10">
                <Reveal wait={80} className="lg:sticky lg:top-24">
                  <a
                    href="/demo"
                    className="group relative block overflow-hidden rounded-[28px] bg-[#d9dadc] shadow-[0_30px_70px_-34px_rgb(11_34_87/0.55)]"
                  >
                    <img
                      src="/img/hero/held-800.webp"
                      srcSet="/img/hero/held-520.webp 520w, /img/hero/held-800.webp 800w, /img/hero/held-1000.webp 1000w"
                      sizes="(min-width: 1024px) 520px, 100vw"
                      width="1000"
                      height="1250"
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="block aspect-[4/5] w-full object-cover transition-transform duration-700 group-hover:scale-[1.02]"
                    />
                    <span className="hero-chip absolute right-4 bottom-4 left-4 justify-between md:right-6 md:bottom-6 md:left-6">
                      <span className="font-semibold text-[15.5px] text-ink">{t("Try the live demo")}</span>
                      <span className="grid size-9 place-items-center rounded-full bg-hot text-white">
                        <Icon name="arrow" size={16} />
                      </span>
                    </span>
                  </a>
                </Reveal>
                <ul className="grid gap-4 sm:grid-cols-2">
                  {features.map(([h, d], i) => (
                    <li key={h} className="paper p-6">
                      <Reveal wait={(i % 3) * 60}>
                        <FeatureArt icon={featureIcons[i % featureIcons.length]!} />
                        <h3 className="mt-4 font-bold text-[17px] tracking-[-0.02em] md:text-[18px]">{h}</h3>
                        <p className="mt-1.5 text-[14.5px] text-ink-2 leading-relaxed md:text-[15px]">{d}</p>
                      </Reveal>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* Cryptographic & Ledger Trust Architecture */}
          <section id="trust" className="border-line border-b bg-white">
            <div className="mx-auto grid max-w-[1280px] items-center gap-8 px-4 py-12 md:grid-cols-[1.1fr_0.9fr] md:gap-14 md:px-10 md:py-20">
              <div>
                <Reveal>
                  <h2 className="display text-[30px] md:text-[46px] lg:text-[52px]">
                    {t("Why anybody should trust it.")}
                  </h2>
                </Reveal>
                <ul className="mt-6 divide-y divide-line border-line border-t">
                  {trust.map(([icon, h, d], i) => (
                    <li key={h}>
                      <Reveal wait={i * 70} className="flex items-center gap-5 py-5">
                        <FeatureArt icon={icon} />
                        <div className="min-w-0">
                          <h3 className="font-bold text-[17px] tracking-[-0.02em] md:text-[18px]">{h}</h3>
                          <p className="mt-1 text-[15px] text-ink-2 leading-relaxed">{d}</p>
                        </div>
                      </Reveal>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Clean Digital Cryptographic Voucher (zero torn paper mask) */}
              <Reveal wait={120}>
                <div className="paper mx-auto w-full max-w-[420px]">
                  <div className="paper-head flex items-center justify-between gap-3 px-5 py-3">
                    <Brand />
                    <span className="num text-[14px] text-muted">#8F2C41</span>
                  </div>
                  <div className="p-5 md:p-6">
                    <div className="flex items-start justify-between gap-3 border-line border-b pb-4">
                      <div>
                        <p className="text-[14px] text-muted">Office circle · Cycle 3</p>
                        <p className="display mt-1.5 text-[30px] md:text-[34px]">₦10,000</p>
                      </div>
                      <Stamp size="m">PAID</Stamp>
                    </div>
                    <dl className="mt-3 divide-y divide-line text-[15px]">
                      {[
                        ["From", "Dayo Musa"],
                        ["Date", "21 Mar, 07:55"],
                        ["Pool now", "₦40,000"],
                      ].map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-4 py-2">
                          <dt className="text-muted">{k}</dt>
                          <dd className="font-medium">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>
              </Reveal>
            </div>
          </section>

          <Cost />
          <Questions />

          {/* Executive Call-to-Action Banner */}
          <section className="bg-white">
            <div className="mx-auto max-w-[1280px] px-4 py-12 md:px-10 md:py-16">
              <div className="paper flex flex-wrap items-center justify-between gap-6 bg-sunk/60 px-6 py-8 md:px-10 md:py-10">
                <Reveal className="max-w-[52ch]">
                  <h2 className="display text-[24px] md:text-[32px]">
                    {t("Your circle deserves better than a WhatsApp group.")}
                  </h2>
                </Reveal>
                <Reveal wait={100} className="flex flex-wrap gap-2.5">
                  <Door
                    to="/start"
                    className="inline-flex min-h-[40px] items-center rounded-[6px] bg-hot px-5 font-semibold text-[15.5px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(15_23_42/0.08)] transition-colors hover:bg-hot-2"
                  >
                    {t("Start a circle")}
                  </Door>
                  <a
                    href="/demo"
                    className="inline-flex min-h-[40px] items-center rounded-[6px] border border-line bg-white px-5 font-semibold text-[15.5px] text-ink transition-colors hover:border-ink/25 hover:bg-sunk"
                  >
                    {t("Try the live demo")}
                  </a>
                </Reveal>
              </div>
            </div>
          </section>

          <footer className="bg-[linear-gradient(180deg,#0b2257_0%,#071739_100%)] text-white">
            <div className="mx-auto grid max-w-[1280px] gap-8 px-4 pt-12 pb-8 sm:grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-10 md:pt-14">
              <div>
                <Brand light />
                <p className="mt-3 max-w-[34ch] text-[15px] text-white/70 leading-relaxed">
                  {t("Group savings with a book every member can check.")}
                </p>
                <div className="mt-4">
                  <LangSelect light />
                </div>
              </div>
              {(
                [
                  [
                    t("Product"),
                    [
                      [t("How it works"), "#how"],
                      [t("Why trust it"), "#trust"],
                      [t("How Ajo protects your money"), "/protection"],
                      [t("What it costs"), "#cost"],
                      [t("Questions"), "#questions"],
                      [t("Live demo"), "/demo"],
                    ],
                  ],
                  [
                    t("Your account"),
                    [
                      [t("Start a circle"), demoOnly ? "/demo/start" : "/start"],
                      [t("Sign in"), demoOnly ? "/demo/signin" : "/signin"],
                    ],
                  ],
                  [t("Support"), [[t("Help"), "/help"]]],
                ] as [string, [string, string][]][]
              ).map(([title, links]) => (
                <nav key={title} aria-label={title}>
                  <p className="tiny-caps text-white/50">{title}</p>
                  <ul className="mt-3 grid gap-2.5 text-[15px]">
                    {links.map(([label, href]) => (
                      <li key={href}>
                        <a href={href} className="text-white/80 transition-colors hover:text-white">
                          {label}
                        </a>
                      </li>
                    ))}
                    {title === t("Your account") && !install.done && (
                      <li>
                        <button
                          type="button"
                          onClick={install.start}
                          className="text-left text-white/80 transition-colors hover:text-white"
                        >
                          {t("Put Ajo on your phone")}
                        </button>
                        {install.sheet}
                      </li>
                    )}
                  </ul>
                </nav>
              ))}
            </div>
            <div className="mx-auto grid max-w-[1280px] gap-2 border-white/10 border-t px-4 py-5 text-[13.5px] text-white/55 md:px-10">
              <span>
                {t(
                  "Ajo runs in Paystack test mode and never holds real money. A live launch would need a licensed payments partner.",
                )}
              </span>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

/** How Ajo protects your money: the one place that says it all, in the website's own words. */
export function Protection() {
  const { t } = useLang();
  const stops = [
    [
      t("They get a few days of grace."),
      t("Life happens. The number of days is fixed before the circle starts, so nobody has to beg."),
    ],
    [
      t("Part of their pot was held back."),
      t("Whoever collects early leaves some behind until they finish paying. That money covers them first."),
    ],
    [t("The pot still goes out."), t("With what is really there. One person can't freeze everybody else's money.")],
    [
      t("The debt follows them."),
      t("It comes out of their own pot, and they can't join another circle until it's paid."),
    ],
  ] as const;
  const trust = [
    [
      t("No one can change the record."),
      t(
        "Every kobo is written twice in a ledger that only ever grows. If the books don't balance, the database refuses the entry.",
      ),
    ],
    [t("The browser doesn't decide the amount."), t("The circle does. Nobody pays ₦1 and gets marked as paid.")],
    [
      t("A retry can't pay twice."),
      t("One claim, one reference. Run the payout a hundred times and it still pays once."),
    ],
    [
      t("Paystack's word gets checked."),
      t("Every confirmation is signature-checked, then verified again before it counts."),
    ],
  ] as const;
  const turns = [
    [
      t("Someone new starts at the back."),
      t("A new member gets one of the last turns. The owner can move them forward."),
    ],
    [
      t("Early turns can ask for trust."),
      t(
        "The owner can decide that the first half of the turns go only to members with a checked identity who pay by autopay.",
      ),
    ],
    [
      t("A turn can't be quietly swapped."),
      t("Both people must agree. Where early turns need trust, that counts for a swap too."),
    ],
  ] as const;
  const pay = [
    [t("Pay each time."), t("The default. You pay by transfer, USSD or card, and nothing is saved.")],
    [
      t("Autopay from a card, if you choose."),
      t("Paystack keeps the card, not Ajo. You can switch it off at any time."),
    ],
    [
      t("Direct debit from your bank."),
      t("Approved once at your bank. It's the strongest promise you can make to a circle."),
    ],
    [t("Reminders before every due date."), t("3 days before, the day before, and on the day.")],
  ] as const;
  const record = [
    [t("Your record is yours."), t("It shows how many payments you made on time, late or missed, and nothing else.")],
    [
      t("Shown only with your yes."),
      t("Each circle sees it only if you turn it on for that circle, and you can turn it off."),
    ],
    [t("Your identity, checked once."), t("Your BVN goes to the checking service and is never stored by Ajo.")],
  ] as const;
  const before = [
    t("Only join with money you can spare every time."),
    t("Know the people, and above all the owner."),
    t("An early turn means the circle is trusting you. If you're new, a later turn is the safer start."),
  ];
  const block = (title: string, items: readonly (readonly [string, string])[]) => (
    <section className="mt-10">
      <h2 className="display text-[22px] md:text-[26px]">{title}</h2>
      <ol className="mt-4 grid gap-3 md:grid-cols-2">
        {items.map(([h, d], n) => (
          <li key={h} className="paper flex gap-3.5 p-5">
            <span className="num grid size-8 shrink-0 place-items-center rounded-full bg-[#334155] font-semibold text-[13px] text-white">
              {n + 1}
            </span>
            <span>
              <span className="block font-bold text-[16px] tracking-[-0.015em]">{h}</span>
              <span className="mt-1 block text-[14.5px] text-ink-2 leading-relaxed">{d}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
  return (
    <div className="landing min-h-svh bg-sunk text-ink">
      <header className="shell-bar">
        <div className="mx-auto flex h-[64px] max-w-[1080px] items-center justify-between gap-4 px-4 md:px-8">
          <Link to="/" aria-label="Ajo home" viewTransition>
            <Brand size={30} />
          </Link>
          <LangSelect />
        </div>
      </header>
      <main className="mx-auto max-w-[1080px] px-4 py-10 md:px-8 md:py-16">
        <span className="eyebrow">
          <span aria-hidden />
          {t("No one can change the record.")}
        </span>
        <h1 className="display mt-4 text-[34px] leading-[1.08] md:text-[52px]">{t("How Ajo protects your money")}</h1>
        <p className="mt-4 max-w-[62ch] text-[16.5px] text-ink-2 leading-relaxed md:text-[18px]">
          {t(
            "Ajo can't make people honest. It makes sure one person's choices don't cost everyone else, and that nobody can change the record.",
          )}
        </p>
        {block(t("What happens if someone stops paying?"), stops)}
        {block(t("How turns are given"), turns)}
        {block(t("How you pay, and your card"), pay)}
        {block(t("Your record and your identity"), record)}
        {block(t("Why you can trust the record"), trust)}
        <section className="mt-10">
          <h2 className="display text-[22px] md:text-[26px]">{t("Before you join any circle")}</h2>
          <ul className="mt-4 grid gap-3">
            {before.map((line) => (
              <li key={line} className="paper flex items-start gap-3 p-5 text-[15.5px] leading-relaxed">
                <span
                  aria-hidden
                  className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-brand-tint text-hot"
                >
                  <Icon name="check" size={14} />
                </span>
                {line}
              </li>
            ))}
          </ul>
        </section>
        <div className="mt-12 flex flex-wrap gap-2.5">
          <Door
            to="/start"
            className="btn-ink inline-flex min-h-[52px] items-center gap-2 rounded-full px-7 font-semibold text-[15.5px]"
          >
            {t("Start a circle")}
            <Icon name="arrow" size={15} />
          </Door>
          <a
            href="/demo"
            className="btn-line inline-flex min-h-[52px] items-center rounded-full border border-line bg-white px-7 font-semibold text-[15.5px] text-ink"
          >
            {t("Try the live demo")}
          </a>
        </div>
      </main>
    </div>
  );
}

export function NotFound() {
  const { t } = useLang();
  return (
    <div className="flex min-h-svh flex-col bg-sunk text-ink">
      <header className="shell-bar shrink-0">
        <div className="mx-auto flex h-[54px] max-w-[1160px] items-center justify-between gap-4 px-4 md:px-8">
          <Link to="/" aria-label="Ajo home">
            <Brand />
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <main className="grid flex-1 place-items-center p-6">
        <div className="paper max-w-[520px] p-7 text-center sm:p-9">
          <h1 className="display text-[26px] md:text-[32px]">{t("This page doesn't exist.")}</h1>
          <Link
            to="/"
            className="mt-6 inline-flex min-h-[40px] items-center rounded-[6px] bg-hot px-5 font-semibold text-[15.5px] text-white transition-colors hover:bg-hot-2"
          >
            {t("Back to Ajo")}
          </Link>
        </div>
      </main>
    </div>
  );
}
