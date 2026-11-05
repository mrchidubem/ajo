import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { naira } from "../lib/format";
import { LangToggle, useLang } from "../lib/lang";
import { NameRing, Stamp, stampLean } from "../ui";
import { Brand } from "../ui/shell";

const LIVE_AFTER_MS = 8000;
const MEMBERS = ["Ada Obi", "Bola Ade", "Chi Eze", "Dayo Musa", "Efe Okon"];

/** The real app, running live inside a device on the website: the demo, at its own URL. */
function LiveScreen({
  src,
  w,
  h,
  title,
  poster,
}: { src: string; w: number; h: number; title: string; poster: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [ready, setReady] = useState(false);
  // a picture first, so a phone isn't running the whole app twice while the page loads. The real thing arrives
  // at the first touch or scroll, or after a few seconds.
  useEffect(() => {
    const show = () => setReady(true);
    const timer = window.setTimeout(show, LIVE_AFTER_MS);
    const events = ["scroll", "pointerdown", "keydown"];
    for (const e of events) window.addEventListener(e, show, { once: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, show);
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
      <img data-heavy src={poster} alt="" width={w} height={h} loading="lazy" className="absolute inset-0 size-full" />
      {scale > 0 && ready && (
        <iframe
          title={title}
          src={src}
          width={w}
          height={h}
          loading="lazy"
          tabIndex={-1}
          scrolling="no"
          style={{
            position: "relative",
            border: 0,
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
}
const Phone = ({ src }: { src: string }) => (
  <div className="rounded-[46px] bg-[#1b1b1d] p-[10px] shadow-[0_0_0_1px_rgb(255_255_255/0.18),0_50px_90px_-30px_rgb(0_0_0/0.75)]">
    <div className="overflow-hidden rounded-[37px]">
      <LiveScreen src={src} w={390} h={844} title="Ajo on a phone" poster="/img/device-phone.webp" />
    </div>
  </div>
);

/** One pot, told by scrolling. */
function Story() {
  const { t } = useLang();
  const beats = [
    t("Five people. One pot."),
    t("Ada pays first."),
    t("Bola pays. Nobody had to call."),
    t("Chi pays too, like everybody else."),
    t("Dayo pays from the bus."),
    t("Efe pays last. That closes the ring."),
    t("₦50,000 goes to Chi. Once."),
  ];
  const section = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = section.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const progress = Math.min(1, Math.max(0, -r.top / (r.height - window.innerHeight)));
        setStep(Math.min(6, Math.floor(progress * 7)));
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const paid = Math.min(step, 5);
  const unpaid = [0, 1, 2, 3, 4].filter((i) => i >= paid);
  return (
    <section
      ref={section}
      id="how"
      aria-label={t("One cycle, start to finish")}
      className="relative h-[520svh] bg-white"
    >
      <div className="sticky top-0 flex h-svh items-center overflow-hidden">
        <div className="mx-auto grid w-full max-w-[1320px] items-center gap-4 px-4 md:grid-cols-[1fr_0.9fr] md:gap-16 md:px-10">
          <div className="order-2 md:order-1">
            <p className="tiny-caps text-muted">{t("One cycle, start to finish")}</p>
            <h2
              key={step}
              className="display rise mt-3 min-h-[2.9em] text-[38px] md:mt-4 md:min-h-[1.9em] md:text-[clamp(52px,6vw,92px)]"
            >
              {beats[step]}
            </h2>
            <ol className="mt-4 hidden border-ink border-t-2 md:block">
              {MEMBERS.map((name, i) => (
                <li
                  key={name}
                  className="flex min-h-[46px] items-center justify-between border-line border-b text-[16px]"
                >
                  <span className={`font-semibold ${i < paid ? "" : "text-muted"}`}>{name}</span>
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
          </div>
          <div className="order-1 mx-auto w-full max-w-[min(100%,46svh)] md:order-2 md:max-w-[min(100%,78svh)]">
            <NameRing names={MEMBERS} unpaid={unpaid} label={`${paid} of 5 have paid.`}>
              <p className="tiny-caps text-muted">{step >= 6 ? t("Sent to Chi Eze") : t("In the pot")}</p>
              <p className="display my-2 text-[34px] sm:text-[52px] md:text-[64px]">{naira(paid * 1_000_000)}</p>
              {step >= 6 ? (
                <div className="mt-1">
                  <Stamp key="sent" size="m" r={-9} land>
                    SENT
                  </Stamp>
                </div>
              ) : (
                <p className="tiny-caps text-muted">{t("{a} of {b} paid", { a: paid, b: 5 })}</p>
              )}
            </NameRing>
          </div>
        </div>
      </div>
    </section>
  );
}

function OldWay() {
  const { t } = useLang();
  return (
    <section className="border-ink border-t-2 bg-sunk">
      <div className="mx-auto max-w-[1320px] px-4 py-14 md:px-10 md:py-24">
        <h2 className="display max-w-[14ch] text-[40px] md:text-[80px]">{t("You know this notebook.")}</h2>
        <div className="mt-10 grid items-start gap-10 md:mt-16 md:grid-cols-2 md:gap-14">
          <figure>
            <div
              className="notebook hand rotate-[-1.4deg] shadow-[0_24px_40px_-26px_rgb(0_0_0/0.5)]"
              role="img"
              aria-label="A handwritten notebook page with crossed-out figures and question marks."
            >
              <p className="text-[38px]">Ajo, February</p>
              <p>Ada 10k paid</p>
              <p>
                Bola 10k <s>paid</s> says e don send
              </p>
              <p>Chi 5k, balance next week??</p>
              <p>
                Dayo <span className="text-[#b3261e]">ask again</span>
              </p>
              <p>Efe paid but no alert</p>
              <p className="mt-[34px]">
                Total <s>50k</s> <s>35k</s> 40k? <span className="text-[#b3261e]">check</span>
              </p>
            </div>
            <figcaption className="mt-6 text-[17px] leading-snug">
              <b className="font-bold">{t("The old way.")}</b>{" "}
              {t("One book, one person's memory, and a long argument on WhatsApp.")}
            </figcaption>
          </figure>
          <figure>
            <div className="rotate-[0.8deg] bg-white p-5 shadow-[0_24px_40px_-26px_rgb(0_0_0/0.5)] md:p-7">
              <div className="flex items-center justify-between">
                <Brand />
                <span className="type text-[14px]">CYCLE 2 OF 5</span>
              </div>
              <ol className="mt-4 border-ink border-t-2">
                {MEMBERS.map((name, i) => (
                  <li key={name} className="flex min-h-[50px] items-center justify-between gap-3 border-line border-b">
                    <span className="font-semibold text-[16px]">{name}</span>
                    <Stamp r={stampLean(i)}>PAID</Stamp>
                  </li>
                ))}
              </ol>
              <div className="mt-4 flex items-baseline justify-between">
                <span className="type text-[15px]">Total</span>
                <span className="display text-[34px]">₦50,000</span>
              </div>
            </div>
            <figcaption className="mt-6 text-[17px] leading-snug">
              <b className="font-bold">{t("With Ajo.")}</b> {t("Same people. Nothing to argue about.")}
            </figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}

export function Landing() {
  const { t } = useLang();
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
    <div className="overflow-x-clip bg-white">
      <section className="relative overflow-clip bg-ink text-white">
        <header className="relative z-20 mx-auto flex h-20 max-w-[1320px] items-center justify-between gap-3 px-4 md:px-10">
          <Brand light />
          <nav
            aria-label="Site"
            className="hidden items-center gap-7 font-semibold text-[15px] [font-stretch:112%] lg:flex"
          >
            <a href="#how" className="hover:text-[#ff7a52]">
              {t("How it works")}
            </a>
            <a href="#trust" className="hover:text-[#ff7a52]">
              {t("Why trust it")}
            </a>
            <a href="/demo" className="hover:text-[#ff7a52]">
              {t("Live demo")}
            </a>
          </nav>
          <div className="flex items-center gap-3">
            <span className="hidden sm:block">
              <LangToggle light />
            </span>
            <Link to="/signin" className="font-semibold text-[15px] hover:text-[#ff7a52]">
              {t("Sign in")}
            </Link>
          </div>
        </header>
        <div className="relative z-10 mx-auto max-w-[1320px] px-4 pt-3 md:px-10 md:pt-5">
          <h1 className="display text-[56px] md:text-[clamp(72px,8.6vw,136px)]">
            {t("Ajo, without the ")}
            <span className="text-[#ff5a2e]">wahala.</span>
          </h1>
          <p className="mt-5 max-w-[36ch] text-[18px] leading-snug md:mt-6 md:text-[23px]">
            {t(
              "Fixed contributions. Reminders nobody has to send. A book every member can check. A pot that pays out exactly once.",
            )}
          </p>
          <div className="mt-6 flex flex-wrap gap-3 md:mt-7">
            <Link
              to="/signup"
              className="inline-flex min-h-14 items-center bg-[#c9320f] px-7 font-semibold text-[17px] transition-colors [font-stretch:112%] hover:bg-white hover:text-ink"
            >
              {t("Start a circle")}
            </Link>
            <a
              href="/demo"
              className="inline-flex min-h-14 items-center border-2 border-white px-7 font-semibold text-[17px] transition-colors [font-stretch:112%] hover:bg-white hover:text-ink"
            >
              {t("Try the live demo")}
            </a>
          </div>
          <p className="type mt-4 text-[14px] text-white/80">
            {t("No account needed for the demo. Test mode: no real money moves.")}
          </p>
        </div>
        <div className="relative mt-8 md:mt-4">
          <img
            data-heavy
            src="/img/market-hero.webp"
            srcSet="/img/market-hero-640.webp 640w, /img/market-hero-860.webp 860w, /img/market-hero.webp 1400w"
            sizes="(max-width: 640px) 460px, 100vw"
            alt="A crowded open-air market under red and white umbrellas, printed as a black and white halftone with the umbrellas in vermilion."
            width={2400}
            height={1400}
            fetchPriority="high"
            className="block h-[56svh] min-h-[340px] w-full object-cover object-[50%_40%] md:h-[60svh]"
          />
          <div aria-hidden className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-ink to-transparent md:h-32" />
        </div>
        <div
          className="relative z-10 mx-auto -mt-[42%] w-[66%] max-w-[300px] pb-10 sm:-mt-64 lg:absolute lg:top-[86px] lg:right-[max(40px,calc((100vw-1320px)/2+40px))] lg:mt-0 lg:w-[23vw] lg:max-w-[340px] lg:pb-0"
          style={{ perspective: 1400 }}
        >
          <div style={{ transform: "rotateY(-11deg) rotateX(3deg) rotateZ(2deg)", transformStyle: "preserve-3d" }}>
            <Phone src="/demo/circles/office" />
          </div>
        </div>
      </section>

      <Story />
      <OldWay />

      <section className="border-ink border-b-2 bg-white">
        <div className="mx-auto max-w-[1320px] px-4 py-14 md:px-10 md:py-24">
          <h2 className="display max-w-[14ch] text-[40px] md:text-[80px]">
            {t("What happens if someone stops paying?")}
          </h2>
          <ol className="mt-10 grid border-ink border-t-2 md:mt-14 md:grid-cols-2 lg:grid-cols-4">
            {stops.map(([h, d], i) => (
              <li key={h} className="border-line border-b py-5 md:pr-8">
                <span className="type text-[14px] text-hot">{i + 1}.</span>
                <h3 className="mt-1 text-[24px]">{h}</h3>
                <p className="mt-2 text-[15.5px] text-ink-2 leading-relaxed">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="relative overflow-clip bg-ink text-white">
        <img
          data-heavy
          src="/img/market-street.webp"
          srcSet="/img/market-street-640.webp 640w, /img/market-street-860.webp 860w, /img/market-street.webp 1400w"
          sizes="(max-width: 640px) 460px, 100vw"
          alt=""
          width={2400}
          height={1100}
          loading="lazy"
          className="block h-[70svh] min-h-[420px] w-full object-cover"
        />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink via-ink/55 to-ink/10" />
        <div className="absolute inset-x-0 bottom-0">
          <div className="mx-auto max-w-[1320px] px-4 pb-10 md:px-10 md:pb-16">
            <h2 className="display max-w-[15ch] text-[42px] md:text-[clamp(64px,8.4vw,128px)]">
              {t("Ajo always ran on trust. Now the trust has a receipt.")}
            </h2>
          </div>
        </div>
      </section>

      <section className="border-ink border-b-2">
        <div className="mx-auto max-w-[1320px] px-4 py-14 md:px-10 md:py-24">
          <h2 className="display max-w-[16ch] text-[40px] md:text-[80px]">
            {t("A real product. Not a spreadsheet with a logo.")}
          </h2>
          <div className="mt-10 md:mt-14">
            <div className="border-2 border-ink bg-white shadow-[0_40px_70px_-44px_rgb(0_0_0/0.6)]">
              <div className="type flex h-9 items-center gap-2 border-ink border-b-2 px-3 text-[13px]">Ajo</div>
              <LiveScreen src="/demo" w={1440} h={860} title="Ajo on a computer" poster="/img/device-desktop.webp" />
            </div>
          </div>
          <ul className="mt-10 grid border-ink border-t-2 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(([h, d]) => (
              <li key={h} className="border-line border-b py-5 sm:pr-8">
                <h3 className="text-[21px]">{h}</h3>
                <p className="mt-1 text-[15.5px] text-ink-2 leading-relaxed">{d}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="trust" className="bg-sunk">
        <div className="mx-auto grid max-w-[1320px] items-center gap-10 px-4 py-14 md:grid-cols-[1fr_1fr] md:gap-20 md:px-10 md:py-24">
          <div>
            <h2 className="display text-[40px] md:text-[80px]">{t("Why anybody should trust it.")}</h2>
            <dl className="mt-8 border-ink border-t-2">
              {trust.map(([h, d]) => (
                <div key={h} className="border-ink/15 border-b py-4">
                  <dt className="font-bold text-[19px] [font-stretch:112%]">{h}</dt>
                  <dd className="mt-1 text-[15.5px] text-ink-2 leading-relaxed">{d}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="torn mx-auto w-full max-w-[420px] rotate-[1.4deg] bg-white p-6 shadow-[0_30px_50px_-30px_rgb(0_0_0/0.45)]">
            <div className="flex items-center justify-between">
              <Brand />
              <span className="type text-[13px]">Nº 8F2C41</span>
            </div>
            <div className="relative mt-5 border-ink border-y-2 py-5">
              <p className="type text-[13px] text-muted">Office circle, cycle 3</p>
              <p className="display mt-2 text-[56px]">₦10,000</p>
              <div className="absolute right-0 bottom-3">
                <Stamp size="m" r={-12}>
                  PAID
                </Stamp>
              </div>
            </div>
            <dl className="type mt-3 text-[14px]">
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

      <section className="bg-hot text-white">
        <div className="mx-auto max-w-[1320px] px-4 py-14 md:px-10 md:py-24">
          <h2 className="display text-[44px] md:text-[clamp(72px,10vw,150px)]">
            {t("Your circle deserves better than a WhatsApp group.")}
          </h2>
          <Link
            to="/signup"
            className="mt-8 inline-flex min-h-14 items-center bg-white px-7 font-semibold text-[17px] text-ink transition-colors [font-stretch:112%] hover:bg-ink hover:text-white"
          >
            {t("Start a circle")}
          </Link>
        </div>
      </section>
      <footer className="bg-white">
        <div className="type mx-auto grid max-w-[1320px] gap-2 px-4 py-6 text-[13.5px] text-muted md:px-10">
          <span>
            {t(
              "Ajo runs in Paystack test mode and never holds real money. A live launch would need a licensed payments partner.",
            )}
          </span>
          <span>Market photographs: Zouzou Wizman, CC BY 2.0, printed as halftones by Ajo.</span>
        </div>
      </footer>
    </div>
  );
}

export function NotFound() {
  const { t } = useLang();
  return (
    <div className="grid min-h-svh place-items-center bg-white p-6">
      <div className="max-w-[640px]">
        <Brand />
        <h1 className="display mt-6 text-[52px] md:text-[88px]">{t("This page isn't in the book.")}</h1>
        <Link
          to="/"
          className="mt-7 inline-flex min-h-14 items-center bg-ink px-6 font-semibold text-[16px] text-white [font-stretch:112%] hover:bg-hot"
        >
          {t("Back to Ajo")}
        </Link>
      </div>
    </div>
  );
}
