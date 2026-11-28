import type { DebtDto } from "@ajo/shared";
import { lazy, Suspense, useEffect, useState } from "react";
import { dayLong, daysUntil, naira } from "../lib/format";
import { inked, useLang } from "../lib/lang";
import { voiceFor } from "../lib/media";
import { useMe } from "../lib/session";
import { Button, Icon, LinkButton } from "../ui";

const PayDebtSheet = lazy(() => import("./tools").then((m) => ({ default: m.PayDebtSheet })));

// ---------- A pot on its way, with nowhere to land ----------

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
    <div className="paper mb-4 flex flex-wrap items-center gap-x-3.5 gap-y-2.5 px-4 py-3 md:px-5">
      <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-warn-tint text-warn">
        <Icon name="bank" size={16} />
      </span>
      <span className="min-w-0 flex-1 basis-[220px]">
        <span className="block font-semibold text-[14px]">{t("Where should your pot land?")}</span>
        <span className="block text-[13px] text-muted">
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
    <div className="paper mb-4 border-l-[3px] border-l-hot px-4 py-3 md:px-5" role="alert">
      <ul className="grid gap-2.5">
        {debts.map((x) => (
          <li key={x.cycleId} className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[14px]">
              {inked(
                t("You owe *{amount}* in {circle}, from cycle {n}.", {
                  amount: naira(x.amountMinor),
                  circle: x.circle,
                  n: x.number,
                }),
              )}
            </span>
            <Button kind="hot" size="s" onClick={() => setOpen(x)}>
              {t("Pay {amount}", { amount: naira(x.amountMinor) })}
            </Button>
          </li>
        ))}
      </ul>
      {open && (
        <Suspense fallback={null}>
          <PayDebtSheet
            circleName={open.circle}
            circleId={open.circleId}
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

export function ReadAloud({ text, onVault = false }: { text: string; onVault?: boolean }) {
  const { t, lang } = useLang();
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const find = () => setVoice(voiceFor(lang));
    find();
    speechSynthesis.addEventListener("voiceschanged", find);
    return () => speechSynthesis.removeEventListener("voiceschanged", find);
  }, [lang]);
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
      className={
        onVault
          ? "vault-pill min-h-[34px] px-3 font-medium text-[12.5px]"
          : "btn-line inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border border-line bg-white px-3 font-medium text-[13px] text-ink-2 transition-colors hover:border-ink/25 hover:bg-sunk hover:text-ink"
      }
    >
      <Icon name="speaker" size={15} />
      {t("Read this to me")}
    </button>
  );
}
