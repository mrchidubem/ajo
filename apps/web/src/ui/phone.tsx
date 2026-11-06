import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useInstall } from "../lib/install";
import { useLang } from "../lib/lang";
import { type PhoneAlerts, phoneAlerts, turnOffAlerts, turnOnAlerts } from "../lib/push";
import { Button, Card, Dialog, Icon, Notice, Toggle } from ".";

const NOT_NOW = "ajo-install-later";
const saidLater = () => {
  try {
    return localStorage.getItem(NOT_NOW) === "1";
  } catch {
    return false;
  }
};

/** The steps on an iPhone, which has no install button we are allowed to press for them. */
export function IphoneSteps({ onClose }: { onClose: () => void }) {
  const { t } = useLang();
  return createPortal(
    <Dialog
      label={t("Put Ajo on your iPhone")}
      onClose={onClose}
      className="flex items-end justify-center bg-ink/60 md:items-center"
      panelClass="paper sheet w-full max-w-[460px] p-5 md:p-7"
    >
      <h2 className="text-[22px]">{t("Put Ajo on your iPhone")}</h2>
      <ol className="mt-4 grid gap-3 text-[16px]">
        {[
          t("Open Ajo in Safari, if you aren't there already."),
          t("Tap the Share button at the bottom of the screen."),
          t("Choose Add to Home Screen, then Add."),
          t("Open Ajo from your home screen."),
        ].map((step, i) => (
          <li key={step} className="flex gap-3">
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

/** On Home, on a phone: once, and easy to dismiss. */
export function InstallBand() {
  const { t } = useLang();
  const { done, can, iphone, install } = useInstall();
  const [later, setLater] = useState(saidLater);
  const [steps, setSteps] = useState(false);
  const isPhone = window.matchMedia("(max-width: 767px)").matches;
  if (done || later || !isPhone || !(can || iphone)) return null;
  const dismiss = () => {
    setLater(true);
    try {
      localStorage.setItem(NOT_NOW, "1");
    } catch {
      // it comes back next time
    }
  };
  return (
    <div className="paper mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4">
      <span className="grid size-10 shrink-0 place-items-center bg-sunk">
        <Icon name="down" />
      </span>
      <span className="min-w-0 flex-1 basis-[200px]">
        <span className="block font-bold text-[16px] [font-stretch:112%]">{t("Put Ajo on your phone")}</span>
        <span className="block text-[14px] text-muted">{t("It opens like an app, and you can get alerts.")}</span>
      </span>
      <span className="flex items-center gap-3">
        <Button kind="ink" size="s" onClick={() => (can ? void install() : setSteps(true))}>
          {t("Add it")}
        </Button>
        <button type="button" onClick={dismiss} className="font-semibold text-[14px] underline underline-offset-4">
          {t("Not now")}
        </button>
      </span>
      {steps && <IphoneSteps onClose={() => setSteps(false)} />}
    </div>
  );
}

/** In Settings: alerts on this phone, and putting Ajo on it. */
export function PhoneAlertsCard() {
  const { t } = useLang();
  const { done, can, iphone, install } = useInstall();
  const [state, setState] = useState<PhoneAlerts | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState(false);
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
  const showInstall = !done && (can || iphone);
  if (!state || (state === "not-offered" && !showInstall)) return null;
  return (
    <Card className="mt-5 py-1">
      <ul className="divide-y divide-line">
        {state !== "not-offered" && (
          <li className="flex items-center justify-between gap-4 py-3.5">
            <span>
              <span className="block font-medium text-[15px]">{t("Phone alerts")}</span>
              <span className="block text-[13.5px] text-muted">
                {say[state] ?? t("The moment someone pays, joins or writes, even with Ajo closed")}
              </span>
            </span>
            {canSwitch && <Toggle label={t("Phone alerts")} on={state === "on"} onChange={(on) => !busy && flip(on)} />}
          </li>
        )}
        {showInstall && (
          <li className="flex items-center justify-between gap-4 py-3.5">
            <span>
              <span className="block font-medium text-[15px]">{t("Put Ajo on your phone")}</span>
              <span className="block text-[13.5px] text-muted">
                {t("It opens like an app, and you can get alerts.")}
              </span>
            </span>
            <Button kind="line" size="s" onClick={() => (can ? void install() : setSteps(true))}>
              {t("Add it")}
            </Button>
          </li>
        )}
      </ul>
      {error && <Notice tone="hot">{error}</Notice>}
      {steps && <IphoneSteps onClose={() => setSteps(false)} />}
    </Card>
  );
}
