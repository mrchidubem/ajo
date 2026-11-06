import type { DebtDto } from "@ajo/shared";
import { lazy, Suspense, useEffect, useState } from "react";
import { dayLong, daysUntil, naira } from "../lib/format";
import { inked, useLang } from "../lib/lang";
import { voiceFor } from "../lib/media";
import { useMe } from "../lib/session";
import { Button, Icon, LinkButton } from "../ui";

// The small pieces Home shows, on their own, so opening Home doesn't download every tool in the app.

const PayDebtSheet = lazy(() => import("./tools").then((m) => ({ default: m.PayDebtSheet })));

// ---------- A pot on its way, with nowhere to land ----------

/** Asked when it's near, not on the first day: a person's bank details are the last thing they should have to give. */
export function PotBand({
  circle,
  date,
  potMinor,
  moneyMode,
}: { circle: string; date: string; potMinor: number; moneyMode: string }) {
  const { t } = useLang();
  const me = useMe();
  const days = daysUntil(date);
  if (me.payoutAccount || moneyMode === "cash" || days > 21) return null;
  return (
    <div className="paper mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 md:px-6">
      <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-warn-tint text-warn">
        <Icon name="bank" />
      </span>
      <span className="min-w-0 flex-1 basis-[240px]">
        <span className="block font-bold text-[16px] [font-stretch:112%]">{t("Where should your pot land?")}</span>
        <span className="block text-[14px] text-muted">
          {t("{amount} from {circle} is yours on {date}.", {
            amount: naira(potMinor),
            circle,
            date: dayLong(date),
          })}
        </span>
      </span>
      <LinkButton to="/settings?tab=Payout+account" kind="hot" size="s">
        {t("Add my bank account")}
      </LinkButton>
    </div>
  );
}

export function DebtsBand({ debts }: { debts: DebtDto[] }) {
  const { t } = useLang();
  const [open, setOpen] = useState<DebtDto | null>(null);
  if (!debts.length) return null;
  return (
    <div className="mt-6 border-hot border-t-4 pt-4" role="alert">
      <ul className="grid gap-3">
        {debts.map((x) => (
          <li key={x.cycleId} className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[16px]">
              {inked(
                t("You owe *{amount}* in {circle}, from cycle {n}.", {
                  amount: naira(x.amountMinor),
                  circle: x.circle,
                  n: x.number,
                }),
              )}
            </span>
            <Button kind="hot" onClick={() => setOpen(x)}>
              {t("Pay {amount}", { amount: naira(x.amountMinor) })}
            </Button>
          </li>
        ))}
      </ul>
      {open && (
        <Suspense fallback={null}>
          <PayDebtSheet
            circleName={open.circle}
            cycleId={open.cycleId}
            amountMinor={open.amountMinor}
            onClose={() => setOpen(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

// ---------- Read this to me ----------

export function ReadAloud({ text }: { text: string }) {
  const { t, lang } = useLang();
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const find = () => setVoice(voiceFor(lang));
    find();
    speechSynthesis.addEventListener("voiceschanged", find);
    return () => speechSynthesis.removeEventListener("voiceschanged", find);
  }, [lang]);
  // no voice for this language on this phone: no button, rather than one that reads it wrongly
  if (!voice) return null;
  return (
    <button
      type="button"
      onClick={() => {
        speechSynthesis.cancel();
        const say = new SpeechSynthesisUtterance(text);
        say.voice = voice;
        say.lang = voice.lang;
        speechSynthesis.speak(say);
      }}
      className="font-semibold text-[14px] underline underline-offset-4 hover:text-hot"
    >
      {t("Read this to me")}
    </button>
  );
}
