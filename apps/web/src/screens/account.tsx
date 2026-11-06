import {
  BANKS,
  ChangePassword,
  type NotifyPrefsDto,
  PayoutAccount,
  type SessionDto,
  type CircleSummaryDto,
} from "@ajo/shared";
import QRCode from "qrcode";
import { type FormEvent, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { deviceName, moment } from "../lib/format";
import { type Lang, LangToggle, useLang } from "../lib/lang";
import { safeNext, useMe, useSession } from "../lib/session";
import { useQuery } from "../lib/use-query";
import {
  Badge,
  Button,
  Card,
  CardHead,
  errorText,
  Field,
  fieldClass,
  Icon,
  Loaded,
  Notice,
  Page,
  Seats,
  Toggle,
} from "../ui";
import { Brand } from "../ui/shell";
import {
  AccountExtras,
  ChangeEmailCard,
  IdentityCard,
  NewMethodButtons,
  PhoneCard,
  PhotoCard,
  PreferencesCard,
  RecordCard,
} from "./account-tools";
import { check, useSubmit } from "./auth";

/** Read by the pay sheet: what the member said they'd like at first run. */
export const AUTOPAY_WISH = "ajo-autopay-wish";
export const wantsAutopay = () => {
  try {
    return localStorage.getItem(AUTOPAY_WISH) === "1";
  } catch {
    return false;
  }
};

export function BankSelect({
  value,
  onChange,
  error,
}: { value: string; onChange: (v: string) => void; error?: string }) {
  const { t } = useLang();
  return (
    <div>
      <label htmlFor="bank" className="font-semibold text-[14px] text-ink">
        {t("Bank")}
      </label>
      <select
        id="bank"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error || undefined}
        className={`${fieldClass} ${error ? "border-hot focus:border-hot" : ""}`}
      >
        <option value="">{t("Choose a bank")}</option>
        {BANKS.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
      {error && <p className="mt-1.5 text-[13.5px] text-hot">{error}</p>}
    </div>
  );
}

/** Check the name with the bank first; save only once the member has seen it. */
function PayoutForm({ onSaved, saveLabel }: { onSaved: () => void; saveLabel: string }) {
  const { t } = useLang();
  const [bankCode, setBank] = useState("");
  const [accountNumber, setNumber] = useState("");
  const [resolved, setResolved] = useState<string | null>(null);
  const f = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(PayoutAccount, { bankCode, accountNumber });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      if (!resolved) {
        const r = await api.post<{ accountName: string }>("/users/me/payout-account/resolve", v.data);
        setResolved(r.accountName);
      } else {
        await api.put("/users/me/payout-account", v.data);
        onSaved();
      }
    });
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <div className="grid gap-5 sm:grid-cols-2">
        <BankSelect
          value={bankCode}
          onChange={(v) => {
            setBank(v);
            setResolved(null);
          }}
          error={f.fields.bankCode}
        />
        <Field
          label={t("Account number")}
          inputMode="numeric"
          placeholder={t("10 digits")}
          maxLength={10}
          value={accountNumber}
          onChange={(e) => {
            setNumber(e.target.value);
            setResolved(null);
          }}
          error={f.fields.accountNumber}
        />
      </div>
      {resolved && (
        <p role="status" className="border-ink border-y-2 py-3">
          <span className="tiny-caps block text-muted">{t("Your bank says this account belongs to")}</span>
          <span className="font-bold text-[18px] [font-stretch:112%]">{resolved}</span>
        </p>
      )}
      {f.error && <Notice tone="hot">{f.error}</Notice>}
      <div>
        <Button kind="ink" type="submit" disabled={f.busy}>
          {resolved ? saveLabel : t("Check the account")}
        </Button>
      </div>
    </form>
  );
}

// ---------- First run: three questions, then you're in ----------
export function Welcome() {
  const { t } = useLang();
  const nav = useNavigate();
  const { refresh } = useSession();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(true);
  const titles = [t("Where should your pot land?"), t("Never be the late one."), t("Read it how you speak.")];
  const subs = [
    t("When it's your turn, this is the account we send your pot to. We check the name with your bank."),
    t(
      "Turn on autopay and we'll offer to keep your card at your first payment. Your share then goes out on each due date. You can switch it off any time.",
    ),
    t("Ajo can read in English, Pidgin, Yoruba, Igbo or Hausa."),
  ];
  const finish = () => {
    try {
      localStorage.setItem(AUTOPAY_WISH, auto ? "1" : "0");
    } catch {
      // the box just won't be ticked for them
    }
    void refresh();
    nav(next, { replace: true });
  };
  const advance = () => (step === 2 ? finish() : setStep(step + 1));
  return (
    <div className="flex min-h-svh flex-col bg-sunk">
      <div className="cover flex h-16 shrink-0 items-center justify-between gap-3 px-4 md:px-10">
        <Brand light />
        <Seats total={3} paid={step + 1} />
      </div>
      <main key={step} className="rise paper mx-auto my-auto w-[calc(100%-32px)] max-w-[680px] p-5 md:my-12 md:p-10">
        <p className="tiny-caps text-muted">{t("Question {a} of {b}", { a: step + 1, b: 3 })}</p>
        <h1 className="display mt-3 text-[34px] md:text-[52px]">{titles[step]}</h1>
        <p className="mt-4 max-w-[46ch] text-[17px] text-ink-2 leading-relaxed">{subs[step]}</p>
        <div className="mt-8">
          {step === 0 && <PayoutForm onSaved={advance} saveLabel={t("Save and continue")} />}
          {step === 1 && (
            <div className="flex w-full items-center justify-between gap-4 border-ink border-y-2 py-4 text-left">
              <span>
                <span className="block font-bold text-[18px] [font-stretch:112%]">{t("Pay automatically")}</span>
                <span className="block text-[14px] text-muted">{t("From your saved card, on each due date")}</span>
              </span>
              <Toggle label={t("Pay automatically")} on={auto} onChange={setAuto} />
            </div>
          )}
          {step === 2 && <LangToggle onChange={(language) => void api.put("/users/me", { language })} />}
        </div>
        <div className="mt-8 flex flex-wrap items-center gap-4">
          {step > 0 && (
            <Button kind="hot" size="l" onClick={advance}>
              {step === 2 ? t("Take me in") : t("Continue")} <Icon name="arrow" />
            </Button>
          )}
          {step < 2 && (
            <button type="button" onClick={advance} className="font-semibold text-[15px] underline underline-offset-4">
              {t("Do this later")}
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

// ---------- Settings ----------
const TABS = ["Profile", "Payout account", "Payment methods", "Security", "Notifications"] as const;

export function Settings() {
  const { t } = useLang();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((x) => x === params.get("tab")) ?? "Profile";
  return (
    <Page title={t("Settings")}>
      <div
        role="tablist"
        className="no-bar -mx-4 mb-5 flex overflow-x-auto border-ink/15 border-b px-4 [mask-image:linear-gradient(to_right,#000_calc(100%-36px),transparent)] md:mx-0 md:px-0 md:[mask-image:none]"
      >
        {TABS.map((name) => (
          <button
            key={name}
            role="tab"
            type="button"
            aria-selected={tab === name}
            onClick={() => setParams({ tab: name }, { replace: true })}
            className={`-mb-px min-h-12 whitespace-nowrap border-b-[3px] px-3 font-semibold text-[14px] transition-colors first:pl-0 md:px-4 md:first:pl-0 ${tab === name ? "border-hot" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t(name)}
          </button>
        ))}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
        {tab === "Profile" && <ProfileTab />}
        {tab === "Payout account" && <PayoutTab />}
        {tab === "Payment methods" && <PaymentMethodsTab />}
        {tab === "Security" && <SecurityTab />}
        {tab === "Notifications" && <NotificationsTab />}
      </div>
    </Page>
  );
}

function ProfileTab() {
  const { t } = useLang();
  const me = useMe();
  const nav = useNavigate();
  const { refresh, signOut } = useSession();
  const [name, setName] = useState(me.name);
  const [saved, setSaved] = useState(false);
  const f = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    void f.run(async () => {
      await api.put("/users/me", { name });
      await refresh();
      setSaved(true);
    });
  };
  return (
    <>
      <Card className="py-5 md:py-7">
        <form className="grid gap-4" onSubmit={submit} noValidate>
          <PhotoCard />
          <Field
            label={t("Full name")}
            value={name}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
            error={f.fields.name}
          />
          <ChangeEmailCard />
          <div>
            <p className="mb-2 font-semibold text-[14px]">{t("Language")}</p>
            <LangToggle onChange={(language: Lang) => void api.put("/users/me", { language })} />
          </div>
          {saved && <Notice>{t("Saved.")}</Notice>}
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div>
            <Button kind="ink" type="submit" disabled={f.busy}>
              {t("Save changes")}
            </Button>
          </div>
        </form>
      </Card>
      <PreferencesCard />
      <RecordCard />
      <AccountExtras />
      <Card className="py-4 md:py-6">
        <Button
          kind="line"
          onClick={() => {
            void signOut().then(() => nav("/", { replace: true }));
          }}
        >
          {t("Sign out")}
        </Button>
      </Card>
    </>
  );
}

function PayoutTab() {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
  const [changing, setChanging] = useState(false);
  const account = me.payoutAccount;
  return (
    <Card className="py-5 md:py-7">
      <h2 className="text-[17px]">{t("Where your pot goes")}</h2>
      {account && (
        <div className="mt-3 flex items-center gap-3 border-line border-y py-3.5">
          <span className="grid size-10 place-items-center bg-sunk">
            <Icon name="bank" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-[15px]">
              {account.bankName} •••• {account.last4}
            </span>
            <span className="block text-[13px] text-muted">{account.accountName}</span>
          </span>
          <Badge tone="good">{t("Verified")}</Badge>
        </div>
      )}
      {account && !changing ? (
        <Button kind="line" size="s" className="mt-4" onClick={() => setChanging(true)}>
          {t("Change account")}
        </Button>
      ) : (
        <div className="mt-4">
          <PayoutForm
            saveLabel={t("Save this account")}
            onSaved={() => {
              setChanging(false);
              void refresh();
            }}
          />
        </div>
      )}
      <p className="mt-3 text-[13px] text-muted">
        {t("We check the account name with your bank. Your full number is stored encrypted.")}
      </p>
    </Card>
  );
}

function PaymentMethodsTab() {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
  const circles = useQuery<{ circles: CircleSummaryDto[] }>("/circles");
  const [error, setError] = useState("");
  const toggle = async (id: string, on: boolean) => {
    setError("");
    try {
      await api.put(`/circles/${id}/autopay`, { on });
      await circles.reload();
    } catch (e) {
      setError(t(errorText(e)));
    }
  };
  return (
    <>
      <Card className="py-5 md:py-7">
        <h2 className="text-[17px]">{t("Saved card")}</h2>
        {me.card ? (
          <>
            <div className="mt-3 flex items-center justify-between gap-3 border-line border-y py-3">
              <span className="type text-[15px]">{me.card}</span>
              <Badge tone="warn">{t("Test card")}</Badge>
            </div>
            <Button
              kind="line"
              size="s"
              className="mt-3"
              onClick={() => {
                void api
                  .post("/users/me/card/remove")
                  .then(() => Promise.all([refresh(), circles.reload()]))
                  .catch((e) => setError(t(errorText(e))));
              }}
            >
              {t("Remove card")}
            </Button>
            <NewMethodButtons />
          </>
        ) : (
          <p className="mt-2 text-[15px] text-ink-2">
            {t('No card saved. When you next pay, tick "Pay automatically from next cycle" and we\'ll keep it.')}
          </p>
        )}
        {!me.card && <NewMethodButtons />}
        <p className="mt-3 text-[13px] text-muted">
          {t("Paystack keeps your card details. Ajo never sees the full number.")}
        </p>
      </Card>
      <Card>
        <CardHead title={t("Autopay")} sub={t("Your share goes out by the due date.")} />
        <Loaded query={circles}>
          {({ circles: list }) => {
            const running = list.filter((c) => c.status === "running");
            if (!running.length) return <p className="py-4 text-[15px] text-muted">{t("No running circles yet.")}</p>;
            return (
              <ul className="divide-y divide-line">
                {running.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-4 py-3">
                    <span className="font-semibold text-[15px]">{c.name}</span>
                    <Toggle
                      label={t("Autopay for {name}", { name: c.name })}
                      on={c.autopay}
                      disabled={!me.card}
                      onChange={(on) => void toggle(c.id, on)}
                    />
                  </li>
                ))}
              </ul>
            );
          }}
        </Loaded>
        {error && <Notice tone="hot">{error}</Notice>}
      </Card>
    </>
  );
}

function SecurityTab() {
  return (
    <>
      <IdentityCard />
      <TwoStepCard />
      <PasswordCard />
      <DevicesCard />
    </>
  );
}

function TwoStepCard() {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [turningOff, setTurningOff] = useState(false);
  const f = useSubmit();

  const begin = () =>
    void f.run(async () => {
      const r = await api.post<{ secret: string; otpauthUrl: string }>("/users/me/2fa/setup");
      setSetup({ secret: r.secret, qr: await QRCode.toDataURL(r.otpauthUrl, { margin: 1, width: 220 }) });
    });
  const enable = (e: FormEvent) => {
    e.preventDefault();
    void f.run(async () => {
      const r = await api.post<{ recoveryCodes: string[] }>("/users/me/2fa/enable", { code });
      setRecovery(r.recoveryCodes);
      setSetup(null);
      setCode("");
      await refresh();
    });
  };
  const disable = (e: FormEvent) => {
    e.preventDefault();
    void f.run(async () => {
      await api.post("/users/me/2fa/disable", { password });
      setTurningOff(false);
      setPassword("");
      setRecovery(null);
      await refresh();
    });
  };

  return (
    <Card className="py-5 md:py-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px]">{t("Two-step sign-in")}</h2>
          <p className="mt-0.5 text-[14px] text-ink-2">{t("Ask for an authenticator code every time you sign in.")}</p>
        </div>
        <Badge tone={me.twoStep ? "good" : "none"}>{me.twoStep ? t("On") : t("Off")}</Badge>
      </div>
      {!me.twoStep && !setup && (
        <Button kind="ink" size="s" className="mt-3" disabled={f.busy} onClick={begin}>
          {t("Turn it on")}
        </Button>
      )}
      {setup && (
        <form className="mt-4 grid gap-4" onSubmit={enable} noValidate>
          <p className="text-[14px] text-ink-2">
            {t("Scan this with your authenticator app, then enter the code it shows.")}
          </p>
          <img src={setup.qr} alt={t("QR code for your authenticator app")} width={220} height={220} />
          <p className="type break-all text-[13px] text-muted">{setup.secret}</p>
          <Field
            label={t("Code")}
            inputMode="numeric"
            maxLength={6}
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            error={f.fields.code}
          />
          <div>
            <Button kind="ink" type="submit" disabled={f.busy}>
              {t("Turn it on")}
            </Button>
          </div>
        </form>
      )}
      {recovery && (
        <div className="mt-4 border-ink border-y-2 py-4" role="status">
          <h3 className="text-[15px]">{t("Save these recovery codes now")}</h3>
          <p className="mt-1 text-[14px] text-ink-2">
            {t("Each works once if you lose your phone. They won't be shown again.")}
          </p>
          <ul className="type mt-3 grid grid-cols-2 gap-1 text-[15px]">
            {recovery.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {me.twoStep && !turningOff && (
        <Button kind="line" size="s" className="mt-3" onClick={() => setTurningOff(true)}>
          {t("Turn it off")}
        </Button>
      )}
      {turningOff && (
        <form className="mt-4 grid gap-4" onSubmit={disable} noValidate>
          <Field
            label={t("Your password")}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={f.fields.password}
          />
          <div>
            <Button kind="ink" type="submit" disabled={f.busy}>
              {t("Turn it off")}
            </Button>
          </div>
        </form>
      )}
      {f.error && (
        <div className="mt-3">
          <Notice tone="hot">{f.error}</Notice>
        </div>
      )}
    </Card>
  );
}

function PasswordCard() {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [saved, setSaved] = useState(false);
  const f = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(ChangePassword, { current, next });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post("/users/me/password", v.data);
      setSaved(true);
      setOpen(false);
      setCurrent("");
      setNext("");
    });
  };
  return (
    <Card className="py-5 md:py-7">
      <h2 className="text-[17px]">{t("Password")}</h2>
      {saved && <Notice>{t("Password changed. Your other devices have been signed out.")}</Notice>}
      {!open ? (
        <Button kind="line" size="s" className="mt-3" onClick={() => setOpen(true)}>
          {t("Change password")}
        </Button>
      ) : (
        <form className="mt-3 grid gap-4" onSubmit={submit} noValidate>
          <Field
            label={t("Current password")}
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            error={f.fields.current}
          />
          <Field
            label={t("New password")}
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            error={f.fields.next}
          />
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div>
            <Button kind="ink" type="submit" disabled={f.busy}>
              {t("Change password")}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function DevicesCard() {
  const { t } = useLang();
  const sessions = useQuery<{ sessions: SessionDto[] }>("/users/me/sessions");
  const act = (path: string) => void api.post(path).then(() => sessions.reload());
  return (
    <Card>
      <CardHead
        title={t("Signed-in devices")}
        right={
          <Button kind="line" size="s" onClick={() => act("/users/me/sessions/revoke-others")}>
            {t("Sign out everywhere else")}
          </Button>
        }
      />
      <Loaded query={sessions}>
        {({ sessions: rows }) => (
          <ul className="divide-y divide-line">
            {rows.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-3 text-[14px]">
                <span>
                  <span className="block font-medium">{deviceName(s.device)}</span>
                  <span className="block text-[13px] text-muted">
                    {s.current ? t("This device") : moment(s.lastSeenAt)}
                  </span>
                </span>
                {!s.current && (
                  <Button kind="ghost" size="s" onClick={() => act(`/users/me/sessions/${s.id}/revoke`)}>
                    {t("Sign out")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Card>
  );
}

function NotificationsTab() {
  return (
    <>
      <EmailChoices />
      <PhoneCard />
    </>
  );
}

function EmailChoices() {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
  const [prefs, setPrefs] = useState<NotifyPrefsDto>(me.notify);
  const [error, setError] = useState("");
  useEffect(() => setPrefs(me.notify), [me.notify]);
  const rows: [keyof NotifyPrefsDto, string, string][] = [
    ["reminders", t("Payment reminders"), t("3 days and 1 day before the due date")],
    ["receipts", t("Receipts"), t("When your payment is confirmed")],
    ["payouts", t("Payouts"), t("When your pot is sent")],
    ["joins", t("New members"), t("When someone joins a circle you own")],
    ["messages", t("Messages"), t("When someone in a circle writes to you")],
  ];
  const flip = (key: keyof NotifyPrefsDto, on: boolean) => {
    const next = { ...prefs, [key]: on };
    setPrefs(next);
    setError("");
    api
      .put("/users/me/notifications", next)
      .then(() => refresh())
      .catch((e) => {
        setPrefs(prefs);
        setError(t(errorText(e)));
      });
  };
  return (
    <Card>
      <ul className="divide-y divide-line">
        {rows.map(([key, title, sub]) => (
          <li key={key} className="flex items-center justify-between gap-4 py-3.5">
            <span>
              <span className="block font-medium text-[15px]">{title}</span>
              <span className="block text-[13.5px] text-muted">{sub}</span>
            </span>
            <Toggle label={title} on={prefs[key] !== false} onChange={(on) => flip(key, on)} />
          </li>
        ))}
      </ul>
      {error && <Notice tone="hot">{error}</Notice>}
    </Card>
  );
}
