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
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { deviceName, moment } from "../lib/format";
import { type Lang, useLang } from "../lib/lang";
import { setQuickUnlockHint } from "../lib/quick-unlock";
import { useMe, useSession } from "../lib/session";
import { useQuery } from "../lib/use-query";
import {
  Art,
  Avatar,
  Badge,
  Button,
  Card,
  CardHead,
  errorText,
  Field,
  Icon,
  Loaded,
  Notice,
  Page,
  Toggle,
} from "../ui";
import { PinPad } from "../ui/pin";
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
import { InstallRow, PhoneAlertsCard } from "../ui/phone";
import { LanguagePicker, Picker } from "../ui/pickers";
import { check, SecretField, useSubmit } from "./auth";

export function BankSelect({
  value,
  onChange,
  error,
}: { value: string; onChange: (v: string) => void; error?: string }) {
  const { t } = useLang();
  return (
    <Picker
      label={t("Bank")}
      value={value}
      onChange={onChange}
      error={error}
      placeholder={t("Choose a bank")}
      options={BANKS.map(([code, name]) => ({ value: code, label: name }))}
    />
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
          <span className="font-bold text-[18px]">{resolved}</span>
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
// ---------- Settings ----------
const SECTIONS = [
  ["Profile", "user"],
  ["Payout account", "bank"],
  ["Payment methods", "card"],
  ["Security", "lock"],
  ["Notifications", "bell"],
  ["Preferences", "sliders"],
  ["Your data", "down"],
] as const;
type Section = (typeof SECTIONS)[number][0];

/** What each row says at a glance, so you often don't need to open it. */
function useSummaries(): Partial<Record<Section, string>> {
  const { t } = useLang();
  const me = useMe();
  return {
    Profile: me.name,
    "Payout account": me.payoutAccount
      ? `${me.payoutAccount.bankName} •••• ${me.payoutAccount.last4}`
      : t("Not added yet"),
    "Payment methods": me.card ?? t("None saved"),
    Security: me.twoStep ? t("Two-step sign-in is on") : t("Two-step sign-in is off"),
  };
}

export function Settings() {
  const { t } = useLang();
  const me = useMe();
  const nav = useNavigate();
  const { signOut } = useSession();
  const [params] = useSearchParams();
  const summaries = useSummaries();
  const asked = SECTIONS.find(([name]) => name === params.get("tab"))?.[0];
  const tab: Section = asked ?? "Profile";
  return (
    <Page title={t("Settings")}>
      <div className="grid items-start gap-5 lg:grid-cols-[252px_minmax(0,1fr)] lg:gap-7">
        {/* on a phone this is the whole first screen; on a computer it stays beside what you're reading */}
        <nav aria-label={t("Settings")} className={asked ? "hidden lg:block" : ""}>
          <div className="paper mb-3 flex items-center gap-3 p-3.5 lg:hidden">
            <Avatar name={me.name} size={48} photoOf={me.hasPhoto ? me.id : null} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold text-[16px] text-ink tracking-[-0.015em]">{me.name}</p>
              <p className="truncate text-[13.5px] text-muted">{me.email}</p>
            </div>
          </div>
          <ul className="paper divide-y divide-line">
            {SECTIONS.map(([name, icon]) => {
              const open = tab === name;
              return (
                <li key={name}>
                  <Link
                    to={`?tab=${encodeURIComponent(name)}`}
                    replace={!!asked}
                    aria-current={open ? "page" : undefined}
                    className={`flex min-h-[50px] items-center gap-3 px-3.5 py-2 transition-colors hover:bg-sunk active:bg-sunk ${open ? "lg:bg-sunk" : ""}`}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-brand-tint text-hot">
                      <Icon name={icon} size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-[14px]">
                        {name === "Preferences"
                          ? t("Language and display")
                          : name === "Your data"
                            ? t("Download or delete your data")
                            : t(name)}
                      </span>
                      {summaries[name] && (
                        <span className="block truncate text-[12.5px] text-muted lg:hidden">{summaries[name]}</span>
                      )}
                    </span>
                    <Icon name="right" size={15} className="text-muted lg:hidden" />
                  </Link>
                </li>
              );
            })}
          </ul>
          {/* a phone's bottom bar has no room for these, so they live here */}
          <ul className="paper mt-3.5 divide-y divide-line lg:hidden">
            {(
              [
                ["/help", "help", t("Help"), t("Answers, and how to reach us")],
                ...(me.isAdmin
                  ? ([["/admin", "shield", t("Admin"), t("Audit log, problems and reports")]] as const)
                  : []),
              ] as const
            ).map(([to, icon, name, sub]) => (
              <li key={to}>
                <Link to={to} className="flex min-h-[50px] items-center gap-3 px-3.5 py-2 hover:bg-sunk active:bg-sunk">
                  <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-brand-tint text-hot">
                    <Icon name={icon} size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-[14px]">{name}</span>
                    <span className="block truncate text-[12.5px] text-muted">{sub}</span>
                  </span>
                  <Icon name="right" size={15} className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-3.5 lg:hidden">
            <InstallRow />
          </div>
          <Button
            kind="line"
            className="mt-3.5 w-full"
            onClick={() => {
              void signOut().then(() => nav("/", { replace: true }));
            }}
          >
            {t("Sign out")}
          </Button>
        </nav>
        <div className={asked ? "min-w-0" : "hidden min-w-0 lg:block"}>
          {asked && (
            <Link
              to="/settings"
              replace
              className="mb-3 inline-flex min-h-9 items-center gap-1.5 font-semibold text-[13.5px] lg:hidden"
            >
              <Icon name="left" size={15} />
              {t("Settings")}
            </Link>
          )}
          <h2 className="mb-3.5 font-semibold text-[18px] tracking-[-0.015em] lg:text-[20px]">{t(tab)}</h2>
          <div className="grid max-w-[700px] gap-4">
            {tab === "Profile" && <ProfileTab />}
            {tab === "Payout account" && <PayoutTab />}
            {tab === "Payment methods" && <PaymentMethodsTab />}
            {tab === "Security" && <SecurityTab />}
            {tab === "Notifications" && <NotificationsTab />}
            {tab === "Preferences" && (
              <>
                <PreferencesCard />
                <InstallRow />
              </>
            )}
            {tab === "Your data" && (
              <>
                <RecordCard />
                <AccountExtras />
              </>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}

function ProfileTab() {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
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
          <LanguagePicker onChange={(language: Lang) => void api.putBeforeLeaving("/users/me", { language })} />
          {saved && <Notice>{t("Saved.")}</Notice>}
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div>
            <Button kind="ink" type="submit" disabled={f.busy}>
              {t("Save changes")}
            </Button>
          </div>
        </form>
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
      <h2 className="text-[16px]">{t("Where your pot goes")}</h2>
      {account && (
        <div className="mt-3 flex items-center gap-3 border-line border-y py-3">
          <span className="grid size-10 place-items-center rounded-[12px] bg-brand-tint text-hot">
            <Icon name="bank" size={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-[14.5px]">
              {account.bankName} •••• {account.last4}
            </span>
            <span className="block text-[12.5px] text-muted">{account.accountName}</span>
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
        <h2 className="text-[16px]">{t("Three ways to pay")}</h2>
        <p className="mt-1 text-[13.5px] text-ink-2">{t("Pick what suits you. You can change it any time.")}</p>
        <ul className="pay-options mt-4">
          {(
            [
              [
                "wallet",
                t("Pay each time"),
                t("The default. You pay yourself by transfer, USSD or card, and nothing is saved."),
                true,
              ],
              [
                "card",
                t("Autopay from a card"),
                t("Paystack keeps the card and charges it on each due date. Ajo never sees the number."),
                !!me.card && !me.card.startsWith("Direct debit"),
              ],
              [
                "bank",
                t("Direct debit from your bank"),
                t(
                  "Your bank approves it once. It's the strongest promise, and circles can ask for it for early turns.",
                ),
                !!me.card?.startsWith("Direct debit"),
              ],
            ] as const
          ).map(([icon, title, line, on], i) => (
            <li key={title} className="pay-option">
              <span aria-hidden className="pay-method-icon">
                <Icon name={icon} size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-[14.5px] text-ink">{title}</span>
                <span className="mt-0.5 block text-[13px] text-ink-2 leading-snug">{line}</span>
              </span>
              {i === 0 ? (
                <span className="trust-chip on">{t("Always on")}</span>
              ) : (
                on && <span className="trust-chip">{t("Saved")}</span>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-muted">
          {t("Reminders come 3 days before, the day before, and on the due day, whichever way you pay.")}
        </p>
      </Card>
      <Card className="py-5 md:py-7">
        <h2 className="text-[16px]">{t("Saved card or bank mandate")}</h2>
        {me.card ? (
          <>
            <div className="mt-3 flex items-center justify-between gap-3 border-line border-y py-3">
              <span className="type text-[15px]">{me.card}</span>
              <Badge tone="warn">{t("Test card")}</Badge>
            </div>
            <NewMethodButtons
              remove={
                <Button
                  kind="line"
                  size="s"
                  className="w-full justify-center sm:w-auto"
                  onClick={() => {
                    void api
                      .post("/users/me/card/remove")
                      .then(() => Promise.all([refresh(), circles.reload()]))
                      .catch((e) => setError(t(errorText(e))));
                  }}
                >
                  {t("Remove card")}
                </Button>
              }
            />
          </>
        ) : (
          <p className="mt-2 text-[15px] text-ink-2">
            {t('Nothing saved. Add one below, or turn on "Pay automatically each time" when you next pay by card.')}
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
      <QuickUnlockCard />
      <TwoStepCard />
      <PasswordCard />
      <DevicesCard />
    </>
  );
}

/** Quick unlock: a 6-digit PIN opens Ajo on this device when the session has ended. */
function QuickUnlockCard() {
  const { t } = useLang();
  const mine = useQuery<{ on: boolean }>("/auth/device/mine");
  const [step, setStep] = useState<"off" | "choose" | "again" | "confirm">("off");
  const [first, setFirst] = useState("");
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [shake, setShake] = useState(0);
  const [mismatch, setMismatch] = useState(false);
  const f = useSubmit();
  const on = !!mine.data?.on;
  const reset = () => {
    setStep("off");
    setFirst("");
    setPin("");
    setPassword("");
    setMismatch(false);
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void f.run(async () => {
      await api.post("/auth/device", { pin, password });
      setQuickUnlockHint(true);
      reset();
      await mine.reload();
    });
  };
  const turnOff = () =>
    void f.run(async () => {
      await api.post("/auth/device/forget");
      setQuickUnlockHint(false);
      await mine.reload();
    });
  return (
    <Card className="py-5 md:py-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-[14px] bg-brand-tint">
            <Art name="lock" size={38} />
          </span>
          <div className="min-w-0">
            <h2 className="text-[16px]">{t("Quick unlock")}</h2>
            <p className="mt-0.5 text-[14px] text-ink-2">
              {t("Open Ajo with a 6-digit PIN on this device, instead of signing in again.")}
            </p>
          </div>
        </div>
        <Badge tone={on ? "good" : "none"}>{on ? t("On") : t("Off")}</Badge>
      </div>
      {step === "off" &&
        (on ? (
          <Button kind="line" size="s" className="mt-4" disabled={f.busy} onClick={turnOff}>
            {t("Turn it off")}
          </Button>
        ) : (
          <Button
            kind="ink"
            size="s"
            className="mt-4"
            disabled={f.busy || mine.loading}
            onClick={() => setStep("choose")}
          >
            {t("Set a PIN")}
          </Button>
        ))}
      {(step === "choose" || step === "again") && (
        <div className="mt-6 grid justify-items-center gap-3 text-center">
          <p className="font-semibold text-[15.5px]">
            {step === "choose" ? t("Choose a 6-digit PIN") : t("Enter it again")}
          </p>
          <p role="alert" className="min-h-5 text-[13.5px] text-danger">
            {mismatch ? t("The PINs don't match. Choose one again.") : ""}
          </p>
          <PinPad
            key={step}
            label={step === "choose" ? t("Choose a 6-digit PIN") : t("Enter it again")}
            shake={shake}
            onDone={(p) => {
              if (step === "choose") {
                setFirst(p);
                setMismatch(false);
                setStep("again");
              } else if (p === first) {
                setPin(p);
                setStep("confirm");
              } else {
                setMismatch(true);
                setShake((n) => n + 1);
                setFirst("");
                setStep("choose");
              }
            }}
          />
          <Button kind="ghost" size="s" onClick={reset}>
            {t("Cancel")}
          </Button>
        </div>
      )}
      {step === "confirm" && (
        <form className="mt-5 grid gap-4" onSubmit={save} noValidate>
          <p className="text-[14px] text-ink-2">{t("Last step: confirm it's you.")}</p>
          <SecretField value={password} onChange={setPassword} error={f.fields.password} />
          {f.fields.pin && <Notice tone="hot">{f.fields.pin}</Notice>}
          <div className="flex flex-wrap gap-2.5">
            <Button kind="ink" type="submit" disabled={f.busy}>
              {t("Turn on quick unlock")}
            </Button>
            <Button kind="ghost" onClick={reset}>
              {t("Cancel")}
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
          <h2 className="text-[16px]">{t("Two-step sign-in")}</h2>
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
          <SecretField value={password} onChange={setPassword} error={f.fields.password} />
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
  const me = useMe();
  const { refresh } = useSession();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [saved, setSaved] = useState(false);
  const f = useSubmit();
  const action = me.hasPassword ? t("Change password") : t("Add a password");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(ChangePassword, { current, next });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post("/users/me/password", v.data);
      await refresh();
      setSaved(true);
      setOpen(false);
      setCurrent("");
      setNext("");
    });
  };
  return (
    <Card className="py-5 md:py-7">
      <h2 className="text-[16px]">{t("Password")}</h2>
      {!me.hasPassword && !saved && (
        <p className="mt-1 text-[14px] text-ink-2">
          {t("You sign in with a code we email you. You can add a password as well, if you'd like one.")}
        </p>
      )}
      {saved && <Notice>{t("Password changed. Your other devices have been signed out.")}</Notice>}
      {!open ? (
        <Button kind="line" size="s" className="mt-3" onClick={() => setOpen(true)}>
          {action}
        </Button>
      ) : (
        <form className="mt-3 grid gap-4" onSubmit={submit} noValidate>
          <SecretField value={current} onChange={setCurrent} error={f.fields.current} label={t("Current password")} />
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
              {action}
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
      <PhoneAlertsCard />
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
              <span className="block text-[13px] text-muted">{sub}</span>
            </span>
            <Toggle label={title} on={prefs[key] !== false} onChange={(on) => flip(key, on)} />
          </li>
        ))}
      </ul>
      {error && <Notice tone="hot">{error}</Notice>}
    </Card>
  );
}
