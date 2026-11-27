import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { paymentFeeMinor } from "@ajo/shared/rules";
import { Link } from "react-router-dom";
import { faqs } from "../lib/faqs";
import { naira } from "../lib/format";
import { demoOnly } from "../lib/api";
import { LangToggle, useLang } from "../lib/lang";
import { Badge, Icon, NameRingClassic, Stamp, ThemeToggle } from "../ui";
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

function Door({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return demoOnly ? (
    <a href={`/demo${to}`} className={className}>
      {children}
    </a>
  ) : (
    <Link to={to} className={className}>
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
      <div className="mx-auto flex h-[56px] max-w-[1240px] items-center justify-between gap-4 px-4 md:px-10">
        <Brand />
        <nav aria-label="Site" className="hidden items-center gap-6 font-medium text-[13.5px] text-ink-2 lg:flex">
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
          <Door to="/signin" className="tap hidden font-semibold text-[13.5px] text-ink-2 hover:text-ink sm:block">
            {t("Sign in")}
          </Door>
          <Door
            to="/start"
            className="inline-flex min-h-9 items-center rounded-[6px] bg-hot px-4 font-semibold text-[13.5px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(15_23_42/0.08)] transition-colors hover:bg-hot-2"
          >
            {t("Start a circle")}
          </Door>
        </div>
      </div>
    </div>
  );
}

function LiveScreen({
  src,
  w,
  h,
  title,
  poster,
  priority = false,
}: { src: string; w: number; h: number; title: string; poster: string; priority?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [ready, setReady] = useState(false);
  const [near, setNear] = useState(true);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }
    let lastScroll = 0;
    let timer = 0;
    const onScroll = () => {
      lastScroll = performance.now();
    };
    const whenIdle = (fn: () => void) =>
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(fn, { timeout: 3000 })
        : window.setTimeout(fn, 800);
    const tryBoot = () => {
      if (performance.now() - lastScroll < 500) {
        timer = window.setTimeout(() => whenIdle(tryBoot), 500);
        return;
      }
      setReady(true);
    };
    const io = new IntersectionObserver(
      ([e]) => {
        const inView = !!e?.isIntersecting;
        setNear(inView);
        if (inView) whenIdle(tryBoot);
      },
      { rootMargin: "0px" },
    );
    window.addEventListener("scroll", onScroll, { passive: true });
    io.observe(el);
    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(timer);
    };
  }, []);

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
    <div
      ref={box}
      aria-hidden
      className="relative w-full overflow-hidden bg-white"
      style={{ aspectRatio: `${w} / ${h}` }}
    >
      <img
        data-heavy
        src={poster}
        alt=""
        width={w}
        height={h}
        loading={priority ? undefined : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        className="absolute inset-0 size-full"
      />
      {scale > 0 && ready && (
        <iframe
          title={title}
          src={src}
          width={w}
          height={h}
          loading="lazy"
          tabIndex={-1}
          scrolling="no"
          onLoad={(e) => e.currentTarget.contentDocument?.documentElement.classList.add("framed")}
          style={{
            position: "relative",
            border: 0,
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
            pointerEvents: "none",
            visibility: near ? "visible" : "hidden",
          }}
        />
      )}
    </div>
  );
}

const Phone = ({ src, priority = false }: { src: string; priority?: boolean }) => (
  <div className="rounded-[34px] border border-ink/15 bg-[#0f172a] p-[7px] shadow-[0_20px_44px_-22px_rgb(15_23_42/0.35)]">
    <div className="overflow-hidden rounded-[27px] bg-white">
      <LiveScreen
        src={src}
        w={390}
        h={844}
        title="Ajo on a phone"
        poster="/img/device-phone.webp"
        priority={priority}
      />
    </div>
  </div>
);

function Story() {
  const { t } = useLang();
  const beats = [
    t("Five people. One pot."),
    t("Ada pays first."),
    t("Bola pays. Nobody had to call."),
    t("Blessing pays too, like everybody else."),
    t("Dayo pays from the bus."),
    t("Efe pays last. That closes the ring."),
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
      <div className="mx-auto max-w-[1240px] px-4 py-12 md:px-10 md:py-20">
        <div className="paper grid items-center gap-8 p-5 md:grid-cols-[1.15fr_0.85fr] md:gap-12 md:p-8">
          <div className="order-2 md:order-1">
            <span className="pill-badge text-ink-2">{t("One cycle, start to finish")}</span>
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
                  className="font-semibold text-[13px] text-ink-2 underline underline-offset-4 hover:text-hot"
                >
                  {t("Watch again")}
                </button>
              )}
            </div>
          </div>
          <div className="cover-pod order-1 p-5 md:order-2 md:p-6">
            <SealedRingClassic seed="office" forceLightTheme>
              <NameRingClassic names={MEMBERS} unpaid={unpaid} label={beats[last]!}>
                <p className="tiny-caps text-muted">{step >= last ? t("Sent to Blessing") : t("In the pot")}</p>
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
      <div className="mx-auto max-w-[1240px] px-4 py-12 md:px-10 md:py-20">
        <Reveal className="max-w-[60ch]">
          <h2 className="display text-[26px] md:text-[36px]">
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
              <span className="font-semibold text-[14px] text-ink-2">{t("The old way.")}</span>
              <Badge tone="warn">WhatsApp</Badge>
            </div>
            <ol className="flex-1 divide-y divide-line px-5">
              {legacyRows.map(([name, status, tone]) => (
                <li key={name} className="flex min-h-[46px] items-center justify-between gap-3 text-[14px]">
                  <span className="font-medium text-ink-2">{name}</span>
                  <span
                    className={`font-mono text-[12.5px] ${
                      tone === "hot" ? "text-hot" : tone === "warn" ? "text-warn" : "text-muted"
                    }`}
                  >
                    {status}
                  </span>
                </li>
              ))}
            </ol>
            <div className="flex items-baseline justify-between border-line border-t bg-sunk/70 px-5 py-3.5">
              <span className="text-[13px] text-muted">{t("You know this notebook.")}</span>
              <span className="num font-semibold text-[18px] text-muted line-through">₦50,000</span>
            </div>
          </div>

          {/* Card 2: Deterministic Ajo Ledger */}
          <div className="paper flex flex-col">
            <div className="paper-head flex items-center justify-between gap-3 px-5 py-3">
              <div className="flex items-center gap-2.5">
                <Brand />
                <span className="text-[13px] text-muted">· {t("With Ajo.")}</span>
              </div>
              <Badge tone="good">{t("Cycle {a} of {b}", { a: 2, b: 5 })}</Badge>
            </div>
            <ol ref={card} className="flex-1 divide-y divide-line px-5">
              {MEMBERS.map((name) => (
                <li key={name} className="flex min-h-[46px] items-center justify-between gap-3 text-[14px]">
                  <span className="font-semibold text-ink">{name}</span>
                  <span className={seen ? "rise" : "invisible"}>
                    <Stamp>PAID</Stamp>
                  </span>
                </li>
              ))}
            </ol>
            <div className="flex items-baseline justify-between border-line border-t bg-head px-5 py-3.5">
              <span className="text-[13px] text-ink-2">{t("Same people. Nothing to argue about.")}</span>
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
      <div className="mx-auto grid max-w-[1240px] items-center gap-8 px-4 py-12 md:grid-cols-[1fr_1fr] md:gap-14 md:px-10 md:py-20">
        <Reveal>
          <h2 className="display max-w-[16ch] text-[26px] md:text-[36px]">{t("So what do you actually get?")}</h2>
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
            <p className="font-semibold text-[14px]">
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
                  className={`num min-h-9 rounded-[5px] font-semibold text-[14px] transition-colors ${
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
                  <dt className="flex items-baseline justify-between gap-3 text-[13.5px] text-ink-2">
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
            <p className="mt-5 border-line border-t pt-3.5 text-[14px] text-ink-2 leading-relaxed" aria-live="polite">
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
    [t("Paying through Ajo"), t("Paystack's charge, plus 0.5% to Ajo, never more than ₦500")],
  ];
  return (
    <section id="cost" className="border-line border-b bg-white">
      <div className="mx-auto grid max-w-[1240px] items-center gap-8 px-4 py-12 md:grid-cols-[1.15fr_0.85fr] md:gap-14 md:px-10 md:py-20">
        <div>
          <Reveal>
            <h2 className="display text-[26px] md:text-[36px]">{t("What it costs.")}</h2>
            <p className="mt-3 max-w-[46ch] text-[15.5px] text-ink-2 leading-relaxed">
              {t("You only pay a small fee when you pay in, and you see it before you do. Nothing is added later.")}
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
                <dd className="text-[14px] text-ink-2">{v}</dd>
              </Reveal>
            ))}
          </dl>
        </div>
        <Reveal wait={100}>
          <div className="paper mx-auto w-full max-w-[420px]">
            <div className="paper-head flex items-center justify-between gap-3 px-5 py-3">
              <span className="font-semibold text-[13.5px]">{t("A {amount} payment", { amount: naira(amount) })}</span>
              <Badge tone="none">Paystack</Badge>
            </div>
            <div className="p-5 md:p-6">
              <p className="display text-[30px] md:text-[34px]">{naira(amount + fee)}</p>
              <dl className="mt-4 divide-y divide-line border-line border-t text-[13.5px]">
                {[
                  [t("Goes to the circle"), naira(amount)],
                  [t("Payment fee"), naira(fee)],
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
      <div className="mx-auto grid max-w-[1240px] items-start gap-8 px-4 py-12 md:grid-cols-[0.8fr_1.2fr] md:gap-14 md:px-10 md:py-20">
        <Reveal>
          <h2 className="display text-[26px] md:text-[36px]">{t("Questions people ask.")}</h2>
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
                <p className="max-w-[62ch] pb-4 text-[14px] text-ink-2 leading-relaxed">{a}</p>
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
    [t("Cash circles"), t("Keep your collector. Both sides confirm every handover, and the book stays honest.")],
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
      t("No one can edit the book."),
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
          <div className="mx-auto flex h-[58px] max-w-[1240px] items-center justify-between gap-3 px-4 md:px-10">
            <Brand />
            <nav aria-label="Site" className="hidden items-center gap-6 font-medium text-[13.5px] text-ink-2 lg:flex">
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
              <span className="hidden sm:block">
                <LangToggle />
              </span>
              <span className="sm:hidden">
                <LangSelect />
              </span>
              <Door
                to="/signin"
                className="px-1.5 font-semibold text-[13.5px] text-ink transition-colors hover:text-hot"
              >
                {t("Sign in")}
              </Door>
              <Door
                to="/start"
                className="btn-ink hidden min-h-8 items-center rounded-[6px] px-3.5 font-semibold text-[13px] md:inline-flex"
              >
                {t("Start a circle")}
              </Door>
            </div>
          </div>
        </header>

        <div className="mx-auto grid max-w-[1240px] items-center gap-8 px-4 pt-8 pb-12 md:px-10 md:pt-12 md:pb-18 lg:grid-cols-[1fr_1.08fr] lg:gap-12">
          <div ref={heroText}>
            <div className="line-up mb-4">
              <span className="inline-flex items-center gap-2 rounded-[5px] border border-line bg-sunk px-2.5 py-1 font-medium text-[11.5px] text-ink-2">
                <span aria-hidden className="size-1.5 rounded-full bg-hot" />
                {t("No one can edit the book.")}
              </span>
            </div>
            <h1 className="display line-up text-[34px] md:text-[clamp(38px,3.7vw,50px)]">
              {t("Ajo, without the ").trim()} <span className="text-hot">wahala.</span>
            </h1>
            <p
              className="line-up mt-4 max-w-[44ch] text-[15.5px] text-ink-2 leading-relaxed md:text-[16.5px]"
              style={delay(120)}
            >
              {t(
                "Fixed contributions. Reminders nobody has to send. A book every member can check. A pot that pays out exactly once.",
              )}
            </p>
            <div className="line-up mt-6 flex flex-wrap gap-2.5" style={delay(220)}>
              <Door
                to="/start"
                className="btn-ink inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-[6px] px-5 font-semibold text-[14px] sm:w-auto"
              >
                {t("Start a circle")}
                <Icon name="arrow" size={15} />
              </Door>
              <a
                href="/demo"
                className="btn-line inline-flex min-h-[42px] w-full items-center justify-center rounded-[6px] border border-line bg-white px-5 font-semibold text-[14px] text-ink transition-colors hover:border-ink/30 hover:bg-sunk sm:w-auto"
              >
                {t("Try the live demo")}
              </a>
            </div>
            <p className="line-up mt-3 text-[12.5px] text-muted" style={delay(300)}>
              {t("No account needed for the demo. Test mode: no real money moves.")}
            </p>
            <dl
              className="line-up mt-6 grid grid-cols-1 divide-y divide-line rounded-[8px] border border-line bg-sunk/60 sm:grid-cols-3 sm:divide-x sm:divide-y-0"
              style={delay(360)}
            >
              <div className="px-3.5 py-2.5">
                <dt className="font-semibold text-[13px] text-ink">{t("Sealed book")}</dt>
                <dd className="mt-0.5 font-mono text-[11.5px] text-muted">SHA-256</dd>
              </div>
              <div className="px-3.5 py-2.5">
                <dt className="font-semibold text-[13px] text-ink">{t("The statement")}</dt>
                <dd className="mt-0.5 text-[12px] font-medium text-hot">{t("Balanced")}</dd>
              </div>
              <div className="px-3.5 py-2.5">
                <dt className="font-semibold text-[13px] text-ink">{t("Receipts anyone can scan")}</dt>
                <dd className="mt-0.5 font-mono text-[11.5px] text-muted">QR · Paystack</dd>
              </div>
            </dl>
          </div>

          <div className="line-up relative pb-6 md:pb-0" style={delay(400)}>
            <div className="overflow-hidden rounded-[20px] bg-sunk shadow-[0_28px_60px_-30px_rgb(11_34_87/0.5)]">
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
                <span className="block font-semibold text-[13.5px] text-ink">{t("Pot handed over")}</span>
                <span className="num block text-[12.5px] text-muted">Tunde · ₦250,000</span>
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
                <span className="block font-semibold text-[13.5px] text-ink">
                  {t("{a} of {b} paid", { a: 5, b: 5 })}
                </span>
                <span className="block text-[12.5px] text-muted">{t("Five people. One pot.")}</span>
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
            <div className="mx-auto max-w-[1240px] px-4 py-12 md:px-10 md:py-20">
              <Reveal>
                <h2 className="display max-w-[18ch] text-[26px] md:text-[36px]">
                  {t("What happens if someone stops paying?")}
                </h2>
              </Reveal>
              <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {stops.map(([icon, h, d], i) => (
                  <li key={h} className="paper flex flex-col p-5">
                    <Reveal wait={i * 80}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[12px] text-hot">0{i + 1}</span>
                        <span
                          aria-hidden
                          className="grid size-7 place-items-center rounded-[5px] border border-line bg-sunk text-ink-2"
                        >
                          <Icon name={icon} size={14} />
                        </span>
                      </div>
                      <h3 className="mt-3.5 font-semibold text-[16px] tracking-[-0.015em]">{h}</h3>
                      <p className="mt-1.5 text-[13.5px] text-ink-2 leading-relaxed">{d}</p>
                    </Reveal>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* Platform Capabilities Bento + Mobile Ring Showcase */}
          <section className="border-line border-b bg-sunk">
            <div className="mx-auto max-w-[1240px] px-4 py-12 md:px-10 md:py-20">
              <Reveal>
                <h2 className="display max-w-[18ch] text-[26px] md:text-[36px]">
                  {t("A real product. Not a spreadsheet with a logo.")}
                </h2>
              </Reveal>
              <div className="mt-8 grid items-start gap-6 lg:mt-10 lg:grid-cols-[310px_minmax(0,1fr)] lg:gap-8">
                <Reveal wait={80} className="paper bg-white p-5">
                  <div className="mx-auto max-w-[260px]">
                    <Phone src="/demo/circles/office" />
                  </div>
                </Reveal>
                <ul className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                  {features.map(([h, d], i) => (
                    <li key={h} className="paper p-4">
                      <Reveal wait={(i % 3) * 60}>
                        <span
                          aria-hidden
                          className="grid size-7 place-items-center rounded-[5px] border border-line bg-sunk text-ink-2"
                        >
                          <Icon name={featureIcons[i % featureIcons.length]!} size={14} />
                        </span>
                        <h3 className="mt-2.5 font-semibold text-[15px] tracking-[-0.01em]">{h}</h3>
                        <p className="mt-1 text-[13.5px] text-ink-2 leading-relaxed">{d}</p>
                      </Reveal>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* Cryptographic & Ledger Trust Architecture */}
          <section id="trust" className="border-line border-b bg-white">
            <div className="mx-auto grid max-w-[1240px] items-center gap-8 px-4 py-12 md:grid-cols-[1.1fr_0.9fr] md:gap-14 md:px-10 md:py-20">
              <div>
                <Reveal>
                  <h2 className="display text-[26px] md:text-[36px]">{t("Why anybody should trust it.")}</h2>
                </Reveal>
                <ul className="mt-6 divide-y divide-line border-line border-t">
                  {trust.map(([icon, h, d], i) => (
                    <li key={h}>
                      <Reveal wait={i * 70} className="flex items-start gap-3.5 py-4">
                        <span
                          aria-hidden
                          className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[6px] border border-line bg-sunk text-ink-2"
                        >
                          <Icon name={icon} size={15} />
                        </span>
                        <div className="min-w-0">
                          <h3 className="font-semibold text-[15px]">{h}</h3>
                          <p className="mt-0.5 text-[14px] text-ink-2 leading-relaxed">{d}</p>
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
                    <span className="font-mono text-[11.5px] text-muted">#8F2C41 · SHA-256</span>
                  </div>
                  <div className="p-5 md:p-6">
                    <div className="flex items-start justify-between gap-3 border-line border-b pb-4">
                      <div>
                        <p className="text-[12.5px] text-muted">Office circle · Cycle 3</p>
                        <p className="display mt-1.5 text-[30px] md:text-[34px]">₦10,000</p>
                      </div>
                      <Stamp size="m">PAID</Stamp>
                    </div>
                    <dl className="mt-3 divide-y divide-line text-[13.5px]">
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
            <div className="mx-auto max-w-[1240px] px-4 py-12 md:px-10 md:py-16">
              <div className="paper flex flex-wrap items-center justify-between gap-6 bg-sunk/60 px-6 py-8 md:px-10 md:py-10">
                <Reveal className="max-w-[52ch]">
                  <h2 className="display text-[24px] md:text-[32px]">
                    {t("Your circle deserves better than a WhatsApp group.")}
                  </h2>
                </Reveal>
                <Reveal wait={100} className="flex flex-wrap gap-2.5">
                  <Door
                    to="/start"
                    className="inline-flex min-h-[40px] items-center rounded-[6px] bg-hot px-5 font-semibold text-[14px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_1px_2px_rgb(15_23_42/0.08)] transition-colors hover:bg-hot-2"
                  >
                    {t("Start a circle")}
                  </Door>
                  <a
                    href="/demo"
                    className="inline-flex min-h-[40px] items-center rounded-[6px] border border-line bg-white px-5 font-semibold text-[14px] text-ink transition-colors hover:border-ink/25 hover:bg-sunk"
                  >
                    {t("Try the live demo")}
                  </a>
                </Reveal>
              </div>
            </div>
          </section>

          <footer className="bg-[#0b0f17] text-white">
            <div className="mx-auto grid max-w-[1240px] gap-8 px-4 pt-12 pb-8 sm:grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-10 md:pt-14">
              <div>
                <Brand light />
                <p className="mt-3 max-w-[34ch] text-[13.5px] text-white/70 leading-relaxed">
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
                  <ul className="mt-3 grid gap-2.5 text-[13.5px]">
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
            <div className="mx-auto grid max-w-[1240px] gap-2 border-white/10 border-t px-4 py-5 text-[12px] text-white/55 md:px-10">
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
          <h1 className="display text-[26px] md:text-[32px]">{t("This page isn't in the book.")}</h1>
          <Link
            to="/"
            className="mt-6 inline-flex min-h-[40px] items-center rounded-[6px] bg-hot px-5 font-semibold text-[14px] text-white transition-colors hover:bg-hot-2"
          >
            {t("Back to Ajo")}
          </Link>
        </div>
      </main>
    </div>
  );
}
