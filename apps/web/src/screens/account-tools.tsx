import {
  ChangeEmailConfirm,
  ChangeEmailStart,
  CheckIdentity,
  type RecordDto,
  type RecordShareDto,
  SavePhone,
} from "@ajo/shared";
import { type FormEvent, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { api, ApiError, isDemo, saveText } from "../lib/api";
import { dayFull } from "../lib/format";
import { useLang } from "../lib/lang";
import { lowData, setLowData } from "../lib/low-data";
import { shrinkImage, SOUND_KEY, soundOn } from "../lib/media";
import { useMe, useSession } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { savedTheme, setTheme, type Theme } from "../lib/theme";
import { Avatar, Badge, Button, Card, CardHead, errorText, Field, Loaded, Notice, Spinner, Toggle } from "../ui";
import { check, SecretField, useSubmit } from "./auth";
import { RecordFigures } from "./tools";

// ---------- Change photo (from the approved design) ----------

export function PhotoCard() {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      await api.put("/users/me/photo", { base64: await shrinkImage(file, 256, 44_000) });
      await refresh();
      setVersion(version + 1);
    } catch (e) {
      setError(e instanceof ApiError ? t(e.message) : t("We couldn't read that picture. Try another one."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Avatar key={version} name={me.name} size={46} photoOf={me.hasPhoto ? me.id : null} />
      <label className="btn-line inline-flex min-h-8 cursor-pointer items-center justify-center rounded-[6px] border border-ink/18 bg-white px-3 font-semibold text-[12.5px] shadow-[0_1px_1px_rgb(13_13_13/0.04)] transition-colors hover:border-ink/35 hover:bg-sunk">
        {busy ? <Spinner /> : t("Change photo")}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label={t("Change photo")}
          className="sr-only"
          onChange={(e) => void pick(e.target.files?.[0])}
        />
      </label>
      {me.hasPhoto && (
        <Button
          kind="ghost"
          size="s"
          onClick={() => {
            void api
              .post("/users/me/photo/remove")
              .then(() => refresh())
              .then(() => setVersion(version + 1));
          }}
        >
          {t("Remove")}
        </Button>
      )}
      {error && <Notice tone="hot">{error}</Notice>}
    </div>
  );
}

// ---------- Change email: a code to both addresses ----------

export function ChangeEmailCard() {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
  const [step, setStep] = useState<"show" | "start" | "codes">("show");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ticketId, setTicket] = useState("");
  const [oldCode, setOld] = useState("");
  const [newCode, setNew] = useState("");
  const [done, setDone] = useState(false);
  const f = useSubmit();
  const start = () => {
    const v = check(ChangeEmailStart, { email, password });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      const r = await api.post<{ ticketId: string }>("/users/me/email", v.data);
      setTicket(r.ticketId);
      setPassword("");
      setStep("codes");
    });
  };
  const confirm = () => {
    const v = check(ChangeEmailConfirm, { ticketId, oldCode, newCode });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post("/users/me/email/confirm", v.data);
      await refresh();
      setStep("show");
      setDone(true);
      setOld("");
      setNew("");
    });
  };
  return (
    <div>
      {step === "show" && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <Field label={t("Email")} value={me.email} disabled readOnly />
          </div>
          <Button
            kind="line"
            size="s"
            onClick={() => {
              setDone(false);
              setStep("start");
            }}
          >
            {t("Change email")}
          </Button>
        </div>
      )}
      {done && <Notice>{t("Your email has changed. Your other devices were signed out.")}</Notice>}
      {step === "start" && (
        <div className="grid gap-3 border-ink border-y-2 py-4">
          <Field
            label={t("New email")}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={f.fields.email}
          />
          <SecretField value={password} onChange={setPassword} error={f.fields.password} />
          <p className="text-[13px] text-muted">
            {t("We send one code to your current address and one to the new one.")}
          </p>
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div className="flex gap-2">
            <Button kind="ink" size="s" disabled={f.busy} onClick={start}>
              {t("Send the codes")}
            </Button>
            <Button kind="ghost" size="s" onClick={() => setStep("show")}>
              {t("Cancel")}
            </Button>
          </div>
        </div>
      )}
      {step === "codes" && (
        <div className="grid gap-3 border-ink border-y-2 py-4">
          <Field
            label={t("Code sent to {email}", { email: me.email })}
            inputMode="numeric"
            maxLength={6}
            autoComplete="off"
            value={oldCode}
            onChange={(e) => setOld(e.target.value)}
            error={f.fields.oldCode}
          />
          <Field
            label={t("Code sent to {email}", { email })}
            inputMode="numeric"
            maxLength={6}
            autoComplete="off"
            value={newCode}
            onChange={(e) => setNew(e.target.value)}
            error={f.fields.newCode}
          />
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div className="flex gap-2">
            <Button kind="ink" size="s" disabled={f.busy} onClick={confirm}>
              {t("Change my email")}
            </Button>
            <Button kind="ghost" size="s" onClick={() => setStep("show")}>
              {t("Cancel")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Change card, or a bank mandate ----------

export function NewMethodButtons({ remove }: { remove?: ReactNode } = {}) {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
  const [params, setParams] = useSearchParams();
  const f = useSubmit();
  const [note, setNote] = useState("");
  const reference = params.get("method");
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, for this return from Paystack
  useEffect(() => {
    if (!reference || reference === "mandate") return;
    let stop = false;
    const tick = async (tries: number) => {
      if (stop) return;
      try {
        const r = await api.get<{ status: string }>(`/users/me/payment-method/${encodeURIComponent(reference)}`);
        if (r.status === "done") {
          setNote(t("Saved. Autopay will use this from now on."));
          await refresh();
          return;
        }
        if (r.status === "failed")
          return setNote(t("That didn't work, and any check charge is being refunded. Try again."));
      } catch {
        // keep asking a little longer
      }
      if (tries > 0) setTimeout(() => void tick(tries - 1), 2000);
      else setNote(t("Still waiting for Paystack. Check back shortly."));
    };
    setNote(t("Checking with Paystack"));
    void tick(14);
    return () => {
      stop = true;
    };
  }, [reference]);
  const start = (kind: "card" | "direct_debit") =>
    void f.run(async () => {
      const r = await api.post<{ authorizationUrl: string }>("/users/me/payment-method", { kind });
      if (isDemo) {
        setNote(t("In the demo nothing is charged."));
        setParams({ tab: "Payment methods" }, { replace: true });
        return;
      }
      window.location.assign(r.authorizationUrl);
      await new Promise(() => {});
    });
  return (
    <div className="mt-3">
      {/* on a phone the buttons share the width evenly; the long one takes a row of its own */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {remove}
        <Button
          kind="line"
          size="s"
          className={`w-full justify-center sm:w-auto ${remove ? "" : "col-span-2"}`}
          disabled={f.busy}
          onClick={() => start("card")}
        >
          {me.card ? t("Change card") : t("Add a card")}
        </Button>
        <Button
          kind="line"
          size="s"
          className="col-span-2 w-full justify-center sm:w-auto"
          disabled={f.busy}
          onClick={() => start("direct_debit")}
        >
          {t("Pay from my bank by direct debit")}
        </Button>
      </div>
      <p className="mt-1 text-[13px] text-muted">
        {t("A card is proved with a ₦50 charge, refunded straight away. A bank mandate is approved at your bank.")}
      </p>
      {note && <Notice>{note}</Notice>}
      {f.error && <Notice tone="hot">{f.error}</Notice>}
    </div>
  );
}

// ---------- Phone, for SMS and WhatsApp ----------

export function PhoneCard() {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
  const [phone, setPhone] = useState(me.phone ?? "+234");
  const [channel, setChannel] = useState<"sms" | "whatsapp">("whatsapp");
  const [ticketId, setTicket] = useState("");
  const [code, setCode] = useState("");
  const f = useSubmit();
  const start = (e: FormEvent) => {
    e.preventDefault();
    const v = check(SavePhone, { phone, channel });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      const r = await api.post<{ ticketId: string }>("/users/me/phone", v.data);
      setTicket(r.ticketId);
    });
  };
  const confirm = (e: FormEvent) => {
    e.preventDefault();
    void f.run(async () => {
      await api.post("/users/me/phone/confirm", { ticketId, code });
      setTicket("");
      setCode("");
      await refresh();
    });
  };
  return (
    <Card className="py-5 md:py-7">
      <h2 className="text-[16px]">{t("Reminders by SMS or WhatsApp")}</h2>
      {!me.textsAvailable ? (
        <p className="mt-1 text-[14px] text-ink-2">
          {t("These aren't switched on yet. Reminders and receipts come by email until they are.")}
        </p>
      ) : me.textChannel !== "off" && !ticketId ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <span className="type text-[15px]">
            {me.phone} · {me.textChannel === "whatsapp" ? "WhatsApp" : "SMS"}
          </span>
          <Button
            kind="line"
            size="s"
            onClick={() => {
              void api.post("/users/me/phone/remove").then(() => refresh());
            }}
          >
            {t("Stop texts")}
          </Button>
        </div>
      ) : ticketId ? (
        <form className="mt-3 grid gap-3" onSubmit={confirm} noValidate>
          <Field
            label={t("The code we sent to {phone}", { phone })}
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div>
            <Button kind="ink" size="s" type="submit" disabled={f.busy}>
              {t("Confirm")}
            </Button>
          </div>
        </form>
      ) : (
        <form className="mt-3 grid gap-3" onSubmit={start} noValidate>
          <Field
            label={t("Your phone number")}
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            error={f.fields.phone}
          />
          <div className="grid grid-cols-2 gap-0.5 rounded-[6px] border border-line bg-sunk p-0.5">
            {(["whatsapp", "sms"] as const).map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={channel === x}
                onClick={() => setChannel(x)}
                className={`min-h-9 px-2 text-[13px] ${channel === x ? "seg-on font-semibold" : "text-ink-2 hover:text-ink"}`}
              >
                {x === "whatsapp" ? "WhatsApp" : "SMS"}
              </button>
            ))}
          </div>
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div>
            <Button kind="ink" size="s" type="submit" disabled={f.busy}>
              {t("Send me a code")}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// ---------- Identity, before a pot can be sent ----------

export function IdentityCard() {
  const { t } = useLang();
  const me = useMe();
  const { refresh } = useSession();
  const [bvn, setBvn] = useState("");
  const f = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(CheckIdentity, { bvn });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post("/users/me/identity", v.data);
      setBvn("");
      await refresh();
    });
  };
  const word = {
    none: [t("Not checked"), "none"],
    pending: [t("Checking"), "warn"],
    verified: [t("Checked"), "good"],
    failed: [t("Didn't match"), "hot"],
  } as const;
  const [label, tone] = word[me.identity];
  return (
    <Card className="py-5 md:py-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px]">{t("Identity check")}</h2>
          <p className="mt-0.5 text-[14px] text-ink-2">
            {t(
              "We check your BVN matches your bank account before your pot is sent, so nobody can collect as someone else.",
            )}
          </p>
        </div>
        <Badge tone={tone}>{label}</Badge>
      </div>
      {me.identity !== "verified" && me.identity !== "pending" && (
        <form className="mt-3 grid gap-3" onSubmit={submit} noValidate>
          <Field
            label={t("Your BVN")}
            inputMode="numeric"
            maxLength={11}
            autoComplete="off"
            value={bvn}
            onChange={(e) => setBvn(e.target.value)}
            error={f.fields.bvn}
            hint={t("It goes to the checking service and nowhere else. Ajo doesn't store it.")}
          />
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div>
            <Button kind="ink" size="s" type="submit" disabled={f.busy}>
              {t("Check my identity")}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// ---------- Your record, by your own link ----------

export function RecordCard() {
  const { t } = useLang();
  const record = useQuery<RecordDto>("/me/record");
  const links = useQuery<{ links: RecordShareDto[] }>("/me/record/links");
  const [made, setMade] = useState("");
  const [copied, setCopied] = useState(false);
  const f = useSubmit();
  const create = () =>
    void f.run(async () => {
      const r = await api.post<{ url: string }>("/me/record/links");
      setMade(r.url);
      setCopied(false);
      await links.reload();
    });
  return (
    <Card className="pb-5">
      <CardHead title={t("Your payment record")} sub={t("It follows you. Only you decide who sees it.")} />
      <div className="py-3">
        <Loaded query={record}>{(r) => <RecordFigures r={r} />}</Loaded>
      </div>
      <Button kind="line" size="s" disabled={f.busy} onClick={create}>
        {t("Make a link for 30 days")}
      </Button>
      {made && (
        <div className="mt-3 flex items-center gap-2">
          <input
            readOnly
            aria-label={t("Link to your record")}
            value={made}
            onFocus={(e) => e.target.select()}
            className="type min-h-9 min-w-0 flex-1 rounded-[6px] border border-line bg-sunk px-3 text-[13px]"
          />
          <Button
            kind="line"
            size="s"
            onClick={() => {
              void navigator.clipboard.writeText(made).then(() => setCopied(true));
            }}
          >
            {copied ? t("Copied") : t("Copy")}
          </Button>
        </div>
      )}
      {f.error && <Notice tone="hot">{f.error}</Notice>}
      <Loaded query={links}>
        {({ links: rows }) =>
          rows.length > 0 ? (
            <ul className="mt-3 divide-y divide-line border-line border-t">
              {rows.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 py-2 text-[14px]">
                  <span>
                    {t("Stops on {date}", { date: dayFull(l.expiresAt.slice(0, 10)) })}
                    <span className="type block text-[13px] text-muted">{t("Opened {n} times", { n: l.views })}</span>
                  </span>
                  <Button
                    kind="ghost"
                    size="s"
                    onClick={() => {
                      void api.post(`/me/record/links/${l.id}/revoke`).then(() => links.reload());
                    }}
                  >
                    {t("Stop it now")}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null
        }
      </Loaded>
    </Card>
  );
}

// ---------- Low data and sound ----------

export function PreferencesCard() {
  const { t } = useLang();
  const [low, setLow] = useState(lowData());
  const [sound, setSound] = useState(soundOn());
  const [theme, setChosen] = useState(savedTheme);
  const themes: [Theme, string][] = [
    ["light", t("Light")],
    ["dark", t("Dark")],
    ["system", t("Match my phone")],
  ];
  return (
    <Card>
      <ul className="divide-y divide-line">
        <li className="py-3">
          <span className="block font-medium text-[14.5px]">{t("Appearance")}</span>
          <div
            role="group"
            aria-label={t("Appearance")}
            className="mt-2 grid grid-cols-3 gap-0.5 rounded-[6px] border border-line bg-sunk p-0.5"
          >
            {themes.map(([x, word]) => (
              <button
                key={x}
                type="button"
                aria-pressed={theme === x}
                onClick={() => {
                  setChosen(x);
                  setTheme(x);
                }}
                className={`min-h-9 px-1 text-[13px] leading-tight ${theme === x ? "seg-on font-semibold" : "text-ink-2 hover:text-ink"}`}
              >
                {word}
              </button>
            ))}
          </div>
        </li>
        <li className="flex items-center justify-between gap-4 py-3.5">
          <span>
            <span className="block font-medium text-[15px]">{t("Low-data mode")}</span>
            <span className="block text-[13px] text-muted">{t("No large pictures and no moving parts")}</span>
          </span>
          <Toggle
            label={t("Low-data mode")}
            on={low}
            onChange={(on) => {
              setLow(on);
              setLowData(on);
            }}
          />
        </li>
        <li className="flex items-center justify-between gap-4 py-3.5">
          <span>
            <span className="block font-medium text-[15px]">{t("Sound on the stamp")}</span>
            <span className="block text-[13px] text-muted">{t("A small thud when your pot lands")}</span>
          </span>
          <Toggle
            label={t("Sound on the stamp")}
            on={sound}
            onChange={(on) => {
              setSound(on);
              try {
                localStorage.setItem(SOUND_KEY, on ? "1" : "0");
              } catch {
                // it stays off
              }
            }}
          />
        </li>
      </ul>
    </Card>
  );
}

// ---------- Your data ----------

export function AccountExtras() {
  const { t } = useLang();
  const { signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const f = useSubmit();
  const [exportError, setExportError] = useState("");
  const download = () => {
    setExportError("");
    if (isDemo) return saveText("{}", "my-ajo-data.json");
    void api.download("/users/me/export", "my-ajo-data.json").catch((e) => setExportError(t(errorText(e))));
  };
  const remove = (e: FormEvent) => {
    e.preventDefault();
    void f.run(async () => {
      await api.post("/users/me/delete", { password });
      await signOut();
      window.location.assign("/");
    });
  };
  return (
    <Card className="py-5 md:py-7">
      <h2 className="text-[16px]">{t("Your data")}</h2>
      <p className="mt-1 text-[14px] text-ink-2">
        {t(
          "Everything Ajo holds about you is yours to see. You can leave when your circles are finished and nothing is owed.",
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button kind="line" size="s" onClick={download}>
          {t("Download my data")}
        </Button>
        <Button kind="ghost" size="s" onClick={() => setOpen(!open)}>
          {t("Delete my account")}
        </Button>
      </div>
      {exportError && <Notice tone="hot">{exportError}</Notice>}
      {open && (
        <form className="mt-4 grid gap-3 border-hot border-t-2 pt-4" onSubmit={remove} noValidate>
          <p className="text-[14px] text-ink-2">
            {t(
              "Your name, email, bank details, photo and messages go for good. The money record stays, with no name on it, because it is also other people's money and the law asks us to keep it.",
            )}
          </p>
          <SecretField value={password} onChange={setPassword} />
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div>
            <Button kind="hot" size="s" type="submit" disabled={f.busy}>
              {t("Delete it for good")}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
