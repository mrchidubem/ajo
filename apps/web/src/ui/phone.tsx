import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { inPreview } from "../lib/api";
import { useInstall } from "../lib/install";
import { useLang } from "../lib/lang";
import { isIphone, type PhoneAlerts, phoneAlerts, turnOffAlerts, turnOnAlerts } from "../lib/push";
import { Button, Card, Dialog, Icon, Notice, Toggle } from ".";

const NOT_NOW = "ajo-install-later";
const saidLater = () => {
  try {
    return localStorage.getItem(NOT_NOW) === "1";
  } catch {
    return false;
  }
};

export function InstallSteps({ onClose }: { onClose: () => void }) {
  const { t } = useLang();
  const steps = isIphone()
    ? [
        t("Open Ajo in Safari, if you aren't there already."),
        t("Tap the Share button at the bottom of the screen."),
        t("Choose Add to Home Screen, then Add."),
        t("Open Ajo from your home screen."),
      ]
    : [
        t("Opened this from WhatsApp or another app? Open it in Chrome first."),
        t("Open your browser's menu."),
        t("Tap Install app, or Add to Home screen."),
        t("Open Ajo from your home screen."),
      ];
  return createPortal(
    <Dialog
      label={t("Put Ajo on your phone")}
      onClose={onClose}
      closeOnBackdrop
      className="flex items-end justify-center bg-ink/60 md:items-center"
      panelClass="paper sheet w-full max-w-[420px] p-5 md:p-6"
    >
      <h2 className="font-semibold text-[17px]">{t("Put Ajo on your phone")}</h2>
      <ol className="mt-3.5 grid gap-2.5 text-[14px]">
        {steps.map((step, i) => (
          <li key={step} className="flex gap-2.5">
            <span className="type font-bold text-hot">{i + 1}.</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      <Button kind="ink" className="mt-5 w-full" onClick={onClose}>
        {t("Got it")}
      </Button>
    </Dialog>,
    document.body,
  );
}

export function useInstallAction() {
  const { done, can, install } = useInstall();
  const [steps, setSteps] = useState(false);
  return {
    done,
    start: () => (can ? void install() : setSteps(true)),
    sheet: steps ? <InstallSteps onClose={() => setSteps(false)} /> : null,
  };
}

export function InstallRow() {
  const { t } = useLang();
  const { done, start, sheet } = useInstallAction();
  if (done || inPreview) return null;
  return (
    <div className="paper flex items-center gap-3 px-3.5 py-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-[5px] bg-sunk text-ink-2">
        <Icon name="down" size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-[13.5px]">{t("Put Ajo on your phone")}</span>
        <span className="block text-[12.5px] text-muted">{t("It opens like an app, and you can get alerts.")}</span>
      </span>
      <Button kind="ink" size="s" onClick={start}>
        {t("Add it")}
      </Button>
      {sheet}
    </div>
  );
}

export function InstallBand() {
  const { t } = useLang();
  const { done, start, sheet } = useInstallAction();
  const [later, setLater] = useState(saidLater);
  const isPhone = window.matchMedia("(max-width: 767px)").matches;
  if (done || later || !isPhone || inPreview) return null;
  const dismiss = () => {
    setLater(true);
    try {
      localStorage.setItem(NOT_NOW, "1");
    } catch {
      // it comes back next time
    }
  };
  return (
    <div className="paper mb-4 flex flex-wrap items-center gap-x-3 gap-y-2.5 px-3.5 py-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-[5px] bg-sunk text-ink-2">
        <Icon name="down" size={16} />
      </span>
      <span className="min-w-0 flex-1 basis-[180px]">
        <span className="block font-semibold text-[13.5px]">{t("Put Ajo on your phone")}</span>
        <span className="block text-[12.5px] text-muted">{t("It opens like an app, and you can get alerts.")}</span>
      </span>
      <span className="flex items-center gap-1.5">
        <Button kind="ink" size="s" onClick={start}>
          {t("Add it")}
        </Button>
        <Button kind="ghost" size="s" onClick={dismiss}>
          {t("Not now")}
        </Button>
      </span>
      {sheet}
    </div>
  );
}

export function PhoneAlertsCard() {
  const { t } = useLang();
  const [state, setState] = useState<PhoneAlerts | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let gone = false;
    void phoneAlerts()
      .then((a) => {
        if (gone) return;
        setState(a.state);
        setKey(a.key);
      })
      .catch(() => {
        if (!gone) setState("unsupported");
      });
    return () => {
      gone = true;
    };
  }, []);

  const flip = (on: boolean) => {
    setBusy(true);
    setError("");
    void (async () => {
      try {
        if (on) {
          const allowed = key ? await turnOnAlerts(key) : false;
          setState(allowed ? "on" : "blocked");
        } else {
          await turnOffAlerts();
          setState("off");
        }
      } catch {
        setError(t("That didn't work. Check your connection and try again."));
      } finally {
        setBusy(false);
      }
    })();
  };

  const say: Partial<Record<PhoneAlerts, string>> = {
    "needs-install": t("On an iPhone, alerts work once Ajo is on your home screen."),
    blocked: t("Your browser is blocking alerts from Ajo. Allow them in your browser's settings for this site."),
    unsupported: t("This browser can't show alerts. Try Chrome on Android, or Ajo on an iPhone's home screen."),
  };
  const canSwitch = state === "on" || state === "off";
  if (!state || state === "not-offered") return null;
  return (
    <Card>
      <div className="flex items-center justify-between gap-4 py-3">
        <span>
          <span className="block font-medium text-[14px]">{t("Phone alerts")}</span>
          <span className="block text-[12.5px] text-muted">
            {say[state] ?? t("The moment someone pays, joins or writes, even with Ajo closed")}
          </span>
        </span>
        {canSwitch && <Toggle label={t("Phone alerts")} on={state === "on"} onChange={(on) => !busy && flip(on)} />}
      </div>
      {error && <Notice tone="hot">{error}</Notice>}
    </Card>
  );
}
