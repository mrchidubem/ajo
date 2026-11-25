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
import { NameRing, Stamp, stampLean } from "../ui";
import { useInstallAction } from "../ui/phone";
import { LangSelect } from "../ui/pickers";
import { Seal, SealedRing } from "../ui/seal";
import { Brand } from "../ui/brand";

const MEMBERS = ["Ada Obi", "Bola Ade", "Blessing", "Dayo Musa", "Efe Okon"];
const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/** True from the moment the element first comes into view. */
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
      { rootMargin: "0px 0px -12% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen]);
  return seen;
}

/** A part of the page that rises in as you reach it. */
/** The way in. The public demo site has no real accounts to open, so there it walks through the demo's. */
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

/** A number that counts its way to a new value instead of jumping. Jumps when motion is reduced. */
function useTween(target: number, ms = 650) {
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

/** The pot, counting. Its own component, so each frame of the count redraws this number and nothing around it. */
function CountTo({ value }: { value: number }) {
  const shown = useTween(value);
  return <>{naira(Math.round(shown / 10_000) * 10_000)}</>;
}

/** Once the hero has gone, the way in stays one tap away. */
function TopBar({ shown }: { shown: boolean }) {
  const { t } = useLang();
  return (
    <div
      className={`fixed inset-x-0 top-0 z-40 border-line border-b bg-white/95 backdrop-blur-sm transition-transform duration-300 ${shown ? "visible translate-y-0" : "invisible -translate-y-full"}`}
    >
      <div className="mx-auto flex h-[56px] max-w-[1280px] items-center justify-between gap-4 px-4 md:px-10">
        <Brand />
        <nav aria-label="Site" className="hidden items-center gap-6 font-medium text-[14px] text-ink-2 lg:flex">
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
          <Door to="/signin" className="tap hidden font-semibold text-[13.5px] hover:text-hot sm:block">
            {t("Sign in")}
          </Door>
          <Door
            to="/start"
            className="inline-flex min-h-9 items-center rounded-[6px] bg-hot px-4 font-semibold text-[13.5px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(13_13_13/0.08)] transition-colors hover:bg-hot-2"
          >
            {t("Start a circle")}
          </Door>
        </div>
      </div>
    </div>
  );
}

/** The real app, running live inside a device on the website: the demo, at its own URL. */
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
  // A picture first. The real app boots only when its frame is near the screen, the browser is idle and nobody
  // is mid-scroll: booting a whole app at the moment someone starts scrolling is what made the page feel heavy.
  // Off screen, the frame stops drawing.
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
      {/* the hero's picture is the first thing anyone sees: it loads first; every other one waits its turn */}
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
          // the app inside a preview turns its ring the cheap way too (index.css, .framed); the app itself is untouched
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
  <div className="rounded-[38px] bg-[#18181b] p-[8px] shadow-[0_24px_48px_-24px_rgb(0_0_0/0.4)] ring-1 ring-black/10">
    <div className="overflow-hidden rounded-[30px]">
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

/**
 * One pot, start to finish. It plays by itself when you reach it and the page never stops scrolling for it: scroll on
 * whenever you like, tap any step, or watch it again. Holding the page still while it played is what made it hard going.
 */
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
  const [mine, setMine] = useState(false); // once someone taps a step, the story waits for them
  useEffect(() => {
    const el = section.current;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!el || calm || typeof IntersectionObserver === "undefined") {
      setStep(last);
      return;
    }
    const io = new IntersectionObserver(([e]) => setInView(!!e?.isIntersecting), {
      rootMargin: "-30% 0px -30% 0px",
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
      className="border-line border-t bg-sunk"
    >
      <div className="mx-auto grid w-full max-w-[1280px] items-center gap-7 px-4 py-12 md:grid-cols-[1.15fr_0.85fr] md:gap-14 md:px-10 md:py-20">
        <div className="order-2 md:order-1">
          <p className="tiny-caps text-muted">{t("One cycle, start to finish")}</p>
          {/* every line sits in the same place, and the heading is as tall as the longest: nothing below ever jumps */}
          <h2 className="display mt-2.5 grid text-[26px] md:mt-3 md:text-[clamp(28px,3vw,38px)]">
            <span className="sr-only">{beats[last]}</span>
            {beats.map((beat, i) => (
              <span
                key={beat}
                aria-hidden
                className={`block transition-[opacity,transform] ease-[cubic-bezier(0.2,0.7,0.2,1)] [grid-area:1/1] motion-reduce:transition-none ${
                  i === step
                    ? "translate-y-0 opacity-100 delay-200 duration-700"
                    : i < step
                      ? "-translate-y-5 opacity-0 delay-0 duration-300"
                      : "translate-y-5 opacity-0 delay-0 duration-300"
                }`}
              >
                {beat}
              </span>
            ))}
          </h2>
          <ol className="mt-5 hidden border-ink border-t md:block">
            {MEMBERS.map((name, i) => (
              <li key={name} className="flex min-h-11 items-center justify-between border-line border-b text-[15px]">
                <span className={`font-semibold transition-colors duration-500 ${i < paid ? "" : "text-muted"}`}>
                  {name}
                </span>
                {i < paid ? (
                  <Stamp key={`${i}-paid`} r={stampLean(i)} land>
                    PAID
                  </Stamp>
                ) : (
                  <span className="tiny-caps text-muted">{t("Waiting")}</span>
                )}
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
                    className="group grid h-7 w-7 place-items-center md:w-9"
                  >
                    <span
                      className={`block h-1 w-full transition-colors ${i <= step ? "bg-hot" : "bg-line group-hover:bg-muted"}`}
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
                className="font-semibold text-[13.5px] underline underline-offset-4"
              >
                {t("Watch again")}
              </button>
            )}
          </div>
        </div>
        <div className="order-1 md:order-2">
          <SealedRing seed="office" light={false}>
            <NameRing names={MEMBERS} unpaid={unpaid} label={beats[last]!}>
              <p className="tiny-caps text-muted">{step >= last ? t("Sent to Blessing") : t("In the pot")}</p>
              <p className="display my-1.5 text-[length:min(10cqi,48px)] tabular-nums">
                <CountTo value={paid * 1_000_000} />
              </p>
              {step >= last ? (
                <div className="mt-1">
                  <Stamp key="sent" size="m" r={-9} land>
                    SENT
                  </Stamp>
                </div>
              ) : (
                <p className="tiny-caps text-muted">{t("{a} of {b} paid", { a: paid, b: 5 })}</p>
              )}
            </NameRing>
          </SealedRing>
        </div>
      </div>
    </section>
  );
}

/** Every kobo of what Ajo costs, up front. */
/** The question everyone asks. Pick a turn, and see what it's worth against saving the same money alone. */
function Why() {
  const { t } = useLang();
  const each = 1_000_000;
  const people = 5;
  const pot = each * people;
  const [turn, setTurn] = useState(2);
  const alone = each * turn;
  const bars = [
    [t("Saving alone, by then"), alone, "bg-ink"],
    [t("In the circle, on your turn"), pot, "bg-hot"],
  ] as const;
  return (
    <section id="why" className="border-line border-b bg-sunk">
      <div className="mx-auto grid max-w-[1280px] items-start gap-8 px-4 py-12 md:grid-cols-[1fr_1fr] md:gap-16 md:px-10 md:py-20">
        <Reveal>
          <h2 className="display max-w-[14ch] text-[26px] md:text-[38px]">{t("So what do you actually get?")}</h2>
          <p className="mt-4 max-w-[44ch] text-[16.5px] text-ink-2 leading-relaxed">
            {t("The whole pot at once, sooner than you could save it alone. No loan, no interest to pay back.")}
          </p>
          <p className="mt-3 max-w-[44ch] text-[14.5px] text-ink-2 leading-relaxed">
            {t(
              "A savings app can pay you interest, and Ajo doesn't. If you can save alone and you're in no hurry, that may suit you better. Ajo is for when you need the lump sum, and for the people who help you get there.",
            )}
          </p>
        </Reveal>
        <Reveal wait={120}>
          <div className="paper p-5 md:p-6">
            <p className="font-semibold text-[14.5px]">
              {t("Five people, {amount} a month. Pick your turn:", { amount: naira(each) })}
            </p>
            <div
              role="group"
              aria-label={t("Your turn")}
              className="mt-2.5 grid grid-cols-5 gap-0.5 rounded-[6px] border border-line bg-sunk p-0.5"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={turn === n}
                  onClick={() => setTurn(n)}
                  className={`num min-h-10 rounded-[5px] font-semibold text-[15px] transition-colors ${turn === n ? "bg-ink text-white" : "text-ink-2 hover:bg-white hover:text-ink"}`}
                >
                  {n}
                </button>
              ))}
            </div>
            <dl className="mt-5 grid gap-4">
              {bars.map(([label, amount, colour]) => (
                <div key={label}>
                  <dt className="flex items-baseline justify-between gap-3 text-[14px]">
                    {label}
                    <b className="display text-[20px] tabular-nums md:text-[26px]">{naira(amount)}</b>
                  </dt>
                  <dd className="mt-1.5 h-2.5 overflow-hidden rounded-[3px] bg-sunk">
                    <span
                      className={`block h-full transition-[width] duration-500 ${colour}`}
                      style={{ width: `${(amount / pot) * 100}%` }}
                    />
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-5 border-line border-t pt-3.5 text-[14.5px] leading-relaxed" aria-live="polite">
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
      <div className="mx-auto grid max-w-[1280px] items-center gap-8 px-4 py-12 md:grid-cols-[1.15fr_0.85fr] md:gap-16 md:px-10 md:py-20">
        <div>
          <Reveal>
            <h2 className="display text-[26px] md:text-[38px]">{t("What it costs.")}</h2>
            <p className="mt-4 max-w-[46ch] text-[16px] text-ink-2 leading-relaxed">
              {t("You only pay a small fee when you pay in, and you see it before you do. Nothing is added later.")}
            </p>
          </Reveal>
          <dl className="mt-6 border-ink border-t">
            {rows.map(([k, v], i) => (
              <Reveal
                key={k}
                wait={i * 90}
                className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-line border-b py-3.5"
              >
                <dt className="font-semibold text-[15.5px]">{k}</dt>
                <dd className="text-[14.5px] text-ink-2">{v}</dd>
              </Reveal>
            ))}
          </dl>
        </div>
        <Reveal wait={120}>
          <div className="torn mx-auto w-full max-w-[400px] rounded-t-[6px] border-line border-x border-t bg-sunk p-6 shadow-[0_16px_36px_-20px_rgb(0_0_0/0.18)]">
            <p className="type text-[12.5px] text-muted">{t("A {amount} payment", { amount: naira(amount) })}</p>
            <p className="display mt-2 text-[length:clamp(28px,8vw,40px)]">{naira(amount + fee)}</p>
            <dl className="type mt-4 border-ink border-t text-[13.5px]">
              {[
                [t("Goes to the circle"), naira(amount)],
                [t("Payment fee"), naira(fee)],
                [t("You pay in all"), naira(amount + fee)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-line border-b border-dashed py-2">
                  <dt className="text-muted">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/** The questions everyone asks before trusting a stranger's app with money. */
function Questions() {
  const { t } = useLang();
  return (
    <section id="questions" className="bg-sunk">
      <div className="mx-auto grid max-w-[1280px] gap-8 px-4 py-12 md:grid-cols-[0.8fr_1.2fr] md:gap-14 md:px-10 md:py-20">
        <Reveal>
          <h2 className="display text-[26px] md:text-[38px]">{t("Questions people ask.")}</h2>
        </Reveal>
        <Reveal wait={120} className="paper px-4 md:px-6 [&>details:last-child]:border-b-0">
          {faqs(t)
            .slice(0, 6)
            .map(([q, a]) => (
              <details key={q} className="group border-line border-b">
                <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between gap-4 py-3.5 font-semibold text-[15.5px] leading-snug group-open:text-hot md:text-[16.5px] [&::-webkit-details-marker]:hidden">
                  {q}
                  <span aria-hidden className="shrink-0 text-[20px] transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="max-w-[62ch] pb-4 text-[14.5px] text-ink-2 leading-relaxed">{a}</p>
              </details>
            ))}
        </Reveal>
      </div>
    </section>
  );
}

function OldWay() {
  const { t } = useLang();
  const card = useRef<HTMLOListElement>(null);
  const seen = useSeen(card);
  const section = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = section.current;
    if (!el || typeof IntersectionObserver === "undefined") return setNear(true);
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setNear(true), { rootMargin: "1200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <section ref={section} id="notebook" className={`border-line border-t bg-sunk ${near ? "" : "far"}`}>
      <div className="mx-auto max-w-[1280px] px-4 py-12 md:px-10 md:py-20">
        <Reveal>
          <h2 className="display max-w-[14ch] text-[26px] md:text-[38px]">{t("You know this notebook.")}</h2>
        </Reveal>
        <Reveal wait={120} className="mt-8 grid items-start gap-8 md:mt-12 md:grid-cols-2 md:gap-12">
          <figure>
            <div
              className="notebook hand rounded-[6px] shadow-[0_16px_36px_-20px_rgb(0_0_0/0.22)]"
              role="img"
              aria-label="A handwritten notebook page with crossed-out figures and question marks."
            >
              <p className="text-[36px]">Ajo, February</p>
              <p>Ada 10k paid</p>
              <p>
                Bola 10k <s>paid</s> says e don send
              </p>
              <p>Blessing 5k, balance next week??</p>
              <p>
                Dayo <span className="text-[#b3261e]">ask again</span>
              </p>
              <p>Efe paid but no alert</p>
              <p className="mt-[34px]">
                Total <s>50k</s> <s>35k</s> 40k? <span className="text-[#b3261e]">check</span>
              </p>
            </div>
            <figcaption className="mt-4 text-[14.5px] leading-relaxed">
              <b className="font-semibold">{t("The old way.")}</b>{" "}
              {t("One book, one person's memory, and a long argument on WhatsApp.")}
            </figcaption>
          </figure>
          <figure>
            <div className="paper p-5 shadow-[0_16px_36px_-20px_rgb(0_0_0/0.18)] md:p-6">
              <div className="flex items-center justify-between">
                <Brand />
                <span className="type text-[12.5px] text-muted">CYCLE 2 OF 5</span>
              </div>
              <ol ref={card} className="mt-3.5 border-ink border-t">
                {MEMBERS.map((name, i) => (
                  <li key={name} className="flex min-h-[46px] items-center justify-between gap-3 border-line border-b">
                    <span className="font-semibold text-[15px]">{name}</span>
                    {/* pressed one after another once the card is in sight */}
                    <span className={seen ? "" : "invisible"} style={{ "--sd": `${300 + i * 160}ms` } as CSSProperties}>
                      <Stamp r={stampLean(i)} land={seen}>
                        PAID
                      </Stamp>
                    </span>
                  </li>
                ))}
              </ol>
              <div className="mt-3.5 flex items-baseline justify-between">
                <span className="type text-[13.5px] text-muted">Total</span>
                <span className="display text-[26px]">₦50,000</span>
              </div>
            </div>
            <figcaption className="mt-4 text-[14.5px] leading-relaxed">
              <b className="font-semibold">{t("With Ajo.")}</b> {t("Same people. Nothing to argue about.")}
            </figcaption>
          </figure>
        </Reveal>
      </div>
    </section>
  );
}

export function Landing() {
  const { t } = useLang();
  const install = useInstallAction();
  // parts below the fold wait to rise in only once this script is running: without it, everything simply shows
  const [watching, setWatching] = useState(false);
  useEffect(() => setWatching(true), []);
  // Everything below the first screen goes up a beat after it, so a slow phone can answer a tap straight away.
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
  // a link straight to a part of the page: that part has only just gone up
  useEffect(() => {
    if (rest && window.location.hash) document.querySelector(window.location.hash)?.scrollIntoView();
  }, [rest]);
  // the top bar comes down once the hero's own buttons have scrolled away
  const heroText = useRef<HTMLDivElement>(null);
  const [pastHero, setPastHero] = useState(false);
  useEffect(() => {
    const el = heroText.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setPastHero(!!e && !e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const receipt = useRef<HTMLDivElement>(null);
  const receiptSeen = useSeen(receipt);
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
  ];
  const trust = [
    [
      t("No one can edit the book."),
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
  ];
  return (
    <div className={`landing overflow-x-clip bg-white ${watching ? "watching" : ""}`}>
      <section className="relative bg-white">
        <header className="relative z-20 border-line border-b bg-white">
          <div className="mx-auto flex h-[58px] max-w-[1280px] items-center justify-between gap-3 px-4 md:px-10">
            <Brand />
            <nav aria-label="Site" className="hidden items-center gap-6 font-medium text-[14px] text-ink-2 lg:flex">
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
            <div className="flex items-center gap-3">
              <span className="hidden sm:block">
                <LangToggle />
              </span>
              <span className="sm:hidden">
                <LangSelect />
              </span>
              <Door to="/signin" className="font-semibold text-[13.5px] transition-colors hover:text-hot">
                {t("Sign in")}
              </Door>
            </div>
          </div>
        </header>
        <div className="mx-auto grid max-w-[1280px] items-center gap-8 px-4 pt-6 pb-12 md:px-10 md:pt-10 md:pb-20 lg:grid-cols-[1.08fr_0.92fr] lg:gap-14">
          <div ref={heroText}>
            <h1 className="display line-up text-[34px] md:text-[clamp(40px,3.8vw,50px)]">
              {t("Ajo, without the ").trim()} <span className="text-hot">wahala.</span>
            </h1>
            <p
              className="line-up mt-4 max-w-[40ch] text-[16px] text-ink-2 leading-relaxed md:mt-5 md:text-[17.5px]"
              style={delay(140)}
            >
              {t(
                "Fixed contributions. Reminders nobody has to send. A book every member can check. A pot that pays out exactly once.",
              )}
            </p>
            <div className="line-up mt-6 flex flex-wrap gap-2.5" style={delay(260)}>
              <Door
                to="/start"
                className="inline-flex min-h-[42px] w-full items-center justify-center rounded-[6px] bg-hot px-5 font-semibold text-[14px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(13_13_13/0.08)] transition-colors hover:bg-hot-2 sm:w-auto"
              >
                {t("Start a circle")}
              </Door>
              <a
                href="/demo"
                className="inline-flex min-h-[42px] w-full items-center justify-center rounded-[6px] border border-ink/20 bg-white px-5 font-semibold text-[14px] shadow-[0_1px_1px_rgb(13_13_13/0.04)] transition-colors hover:border-ink/40 hover:bg-sunk sm:w-auto"
              >
                {t("Try the live demo")}
              </a>
            </div>
            <p className="type line-up mt-3.5 text-[12.5px] text-muted" style={delay(340)}>
              {t("No account needed for the demo. Test mode: no real money moves.")}
            </p>
          </div>
          <div
            className="line-up rounded-[6px] border border-ink/15 bg-[#0d1117] bg-[radial-gradient(85%_85%_at_50%_45%,rgb(255_106_61/0.16),transparent_70%)] px-6 py-8 shadow-[0_20px_40px_-24px_rgb(11_15_23/0.35)] md:px-10 md:py-10"
            style={delay(420)}
          >
            <div className="mx-auto w-[62%] max-w-[288px]">
              <Phone src="/demo/circles/office" priority />
            </div>
          </div>
        </div>
      </section>
      {rest && (
        <>
          <TopBar shown={pastHero} />

          <Story />
          <OldWay />
          <Why />

          <section className="border-line border-b bg-white">
            <div className="mx-auto max-w-[1280px] px-4 py-12 md:px-10 md:py-20">
              <Reveal>
                <h2 className="display max-w-[14ch] text-[26px] md:text-[38px]">
                  {t("What happens if someone stops paying?")}
                </h2>
              </Reveal>
              <ol className="mt-8 grid border-ink border-t md:mt-12 md:grid-cols-2 lg:grid-cols-4">
                {stops.map(([h, d], i) => (
                  <li key={h} className="border-line border-b py-5 md:pr-7">
                    <Reveal wait={i * 110}>
                      <span className="type text-[13px] text-hot">{i + 1}.</span>
                      <h3 className="mt-1 font-semibold text-[18px] tracking-[-0.015em]">{h}</h3>
                      <p className="mt-1.5 text-[14.5px] text-ink-2 leading-relaxed">{d}</p>
                    </Reveal>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <section className="border-line border-b bg-white">
            <div className="mx-auto max-w-[1280px] px-4 py-12 md:px-10 md:py-16">
              <Reveal>
                <h2 className="display max-w-[20ch] text-[26px] md:text-[38px]">
                  {t("Ajo always ran on trust. Now the trust has a receipt.")}
                </h2>
              </Reveal>
            </div>
          </section>

          <section className="border-line border-b">
            <div className="mx-auto max-w-[1280px] px-4 py-12 md:px-10 md:py-20">
              <Reveal>
                <h2 className="display max-w-[16ch] text-[26px] md:text-[38px]">
                  {t("A real product. Not a spreadsheet with a logo.")}
                </h2>
              </Reveal>
              <Reveal wait={120} className="mt-8 md:mt-12">
                <div className="rounded-[6px] border border-line bg-sunk px-3 pt-3 md:px-8 md:pt-8">
                  <div className="overflow-hidden rounded-t-[6px] border-line border-x border-t bg-white shadow-[0_8px_24px_-12px_rgb(13_13_13/0.14)]">
                    {/* a plain browser bar: the address is the one you are on, so the frame tells the truth */}
                    <div className="grid h-9 grid-cols-[48px_minmax(0,1fr)_48px] items-center border-line border-b bg-white px-3">
                      <span aria-hidden className="flex gap-1.5">
                        <span className="size-2.5 rounded-full border border-ink/30" />
                        <span className="size-2.5 rounded-full border border-ink/30" />
                        <span className="size-2.5 rounded-full border border-ink/30" />
                      </span>
                      <span className="type mx-auto flex min-w-0 max-w-full items-center gap-1.5 rounded-[4px] border border-line bg-sunk/60 px-3 py-0.5 text-[11.5px] text-muted">
                        <svg aria-hidden viewBox="0 0 12 12" className="size-3 shrink-0">
                          <path
                            d="M3.5 5.5V4a2.5 2.5 0 0 1 5 0v1.5M2.5 5.5h7v5h-7z"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.2"
                          />
                        </svg>
                        <span className="truncate">{`${window.location.host}/demo`}</span>
                      </span>
                    </div>
                    <LiveScreen
                      src="/demo"
                      w={1440}
                      h={860}
                      title="Ajo on a computer"
                      poster="/img/device-desktop.webp"
                    />
                  </div>
                </div>
              </Reveal>
              <ul className="mt-8 grid border-ink border-t sm:grid-cols-2 lg:grid-cols-3">
                {features.map(([h, d], i) => (
                  <li key={h} className="border-line border-b py-4 sm:pr-7">
                    <Reveal wait={(i % 3) * 90}>
                      <h3 className="font-semibold text-[16.5px] tracking-[-0.015em]">{h}</h3>
                      <p className="mt-1 text-[14px] text-ink-2 leading-relaxed">{d}</p>
                    </Reveal>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section id="trust" className="bg-sunk">
            <div className="mx-auto grid max-w-[1280px] items-center gap-8 px-4 py-12 md:grid-cols-[1fr_1fr] md:gap-16 md:px-10 md:py-20">
              <div>
                <Reveal>
                  <h2 className="display text-[26px] md:text-[38px]">{t("Why anybody should trust it.")}</h2>
                </Reveal>
                <dl className="mt-6 border-ink border-t">
                  {trust.map(([h, d], i) => (
                    <Reveal key={h} wait={i * 100} className="border-ink/15 border-b py-3.5">
                      <dt className="font-semibold text-[16px]">{h}</dt>
                      <dd className="mt-1 text-[14.5px] text-ink-2 leading-relaxed">{d}</dd>
                    </Reveal>
                  ))}
                </dl>
              </div>
              <div
                ref={receipt}
                className="torn mx-auto w-full max-w-[400px] rounded-t-[6px] border-line border-x border-t bg-white p-6 shadow-[0_16px_36px_-20px_rgb(0_0_0/0.18)]"
              >
                <div className="flex items-center justify-between">
                  <Brand />
                  <span className="type text-[12.5px] text-muted">Nº 8F2C41</span>
                </div>
                <div className="relative mt-4 border-ink border-y py-4">
                  <p className="type text-[12.5px] text-muted">Office circle, cycle 3</p>
                  <p className="display mt-1.5 text-[length:clamp(26px,8vw,40px)]">₦10,000</p>
                  <div
                    className={`absolute right-0 bottom-3 ${receiptSeen ? "" : "invisible"}`}
                    style={{ "--sd": "450ms" } as CSSProperties}
                  >
                    <Stamp size="m" r={-12} land={receiptSeen}>
                      PAID
                    </Stamp>
                  </div>
                </div>
                <dl className="type mt-3 text-[13.5px]">
                  {[
                    ["From", "Dayo Musa"],
                    ["Date", "21 Mar, 07:55"],
                    ["Pool now", "₦40,000"],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 border-line border-b border-dashed py-2">
                      <dt className="text-muted">{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </section>

          <Cost />
          <Questions />

          <section className="bg-white">
            <div className="mx-auto max-w-[1280px] px-4 py-12 md:px-10 md:py-20">
              <div className="paper bg-sunk px-6 py-10 md:px-12 md:py-12">
                <Reveal>
                  <h2 className="display max-w-[20ch] text-[26px] md:text-[36px]">
                    {t("Your circle deserves better than a WhatsApp group.")}
                  </h2>
                </Reveal>
                <Reveal wait={150}>
                  <Door
                    to="/start"
                    className="mt-6 inline-flex min-h-[42px] items-center rounded-[6px] bg-hot px-5 font-semibold text-[14px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(13_13_13/0.08)] transition-colors hover:bg-hot-2"
                  >
                    {t("Start a circle")}
                  </Door>
                </Reveal>
              </div>
            </div>
          </section>
          <footer className="bg-ink text-white">
            <div className="mx-auto grid max-w-[1280px] gap-8 px-4 pt-12 pb-8 sm:grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-10 md:pt-16">
              <div>
                <Brand light />
                <p className="mt-3 max-w-[34ch] text-[14px] text-white/70 leading-relaxed">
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
                  <ul className="mt-3.5 grid gap-2.5 text-[14px]">
                    {links.map(([label, href]) => (
                      <li key={href}>
                        <a href={href} className="text-white/85 transition-colors hover:text-white">
                          {label}
                        </a>
                      </li>
                    ))}
                    {title === t("Your account") && !install.done && (
                      <li>
                        <button
                          type="button"
                          onClick={install.start}
                          className="text-left text-white/85 transition-colors hover:text-white"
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
            <div className="mx-auto grid max-w-[1280px] gap-2 border-white/12 border-t px-4 py-5 text-[12.5px] text-white/55 md:px-10">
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
    <div className="cover relative grid min-h-svh place-items-center overflow-hidden p-6">
      <Seal
        seed="not in the book"
        fine
        className="seal-in pointer-events-none absolute top-1/2 left-1/2 w-[max(120vw,900px)] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-25 md:w-[1100px]"
      />
      <div className="relative max-w-[600px]">
        <Brand light />
        <h1 className="display mt-5 text-[34px] md:text-[44px]">{t("This page isn't in the book.")}</h1>
        <Link
          to="/"
          className="mt-6 inline-flex min-h-[42px] items-center rounded-[6px] bg-hot px-5 font-semibold text-[14px] text-white transition-colors hover:bg-white hover:text-[#0d0d0d]"
        >
          {t("Back to Ajo")}
        </Link>
      </div>
    </div>
  );
}
