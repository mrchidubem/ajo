import {
  type AuthOptionsDto,
  Forgot as ForgotSchema,
  PASSWORD_MIN,
  Reset as ResetSchema,
  SignIn as SignInSchema,
  SignUp as SignUpSchema,
  type VerifyCodeDto,
  VerifyCode as VerifyCodeSchema,
} from "@ajo/shared";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { ZodTypeAny, z } from "zod";
import { API_BASE, ApiError, api, type FieldErrors, isDemo } from "../lib/api";
import { type DeviceStatus, quickUnlockHint, setQuickUnlockHint } from "../lib/quick-unlock";
import { PinPad } from "../ui/pin";
import { useLang } from "../lib/lang";
import { safeNext, useSession } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { Art, Avatar, Badge, Button, Field, fieldClass, ICON_ART, Icon, Notice, Stamp, ThemeToggle } from "../ui";
import { BrandMark } from "../ui/brand";
import { LangSelect } from "../ui/pickers";
import { SealMeter } from "../ui/seal";
import { Brand } from "../ui/brand";

/** The same rules the API uses, so the form says the same thing the server would. */
export function check<S extends ZodTypeAny>(
  schema: S,
  value: unknown,
): { ok: true; data: z.infer<S> } | { ok: false; fields: FieldErrors } {
  const parsed = schema.safeParse(value);
  if (parsed.success) return { ok: true, data: parsed.data };
  const fields: FieldErrors = {};
  for (const issue of parsed.error.issues) fields[issue.path.join(".")] ??= issue.message;
  return { ok: false, fields };
}

/** Form state: which fields are wrong, the message for the whole form, and whether it's sending. */
export function useSubmit() {
  const { t } = useLang();
  const [fields, setFields] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setFields({});
    try {
      await action();
    } catch (e) {
      if (e instanceof ApiError) {
        setFields(Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k, t(v)])));
        if (!Object.keys(e.fields).length) setError(t(e.message));
      } else {
        setError(t("Something went wrong"));
      }
    } finally {
      setBusy(false);
    }
  }
  const invalid = (f: FieldErrors) => setFields(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, t(v)])));
  return { fields, error, busy, run, invalid, setError };
}

function AuthFrame({
  title,
  sub,
  children,
  foot,
}: { title: string; sub: string; children: ReactNode; foot?: ReactNode }) {
  const { t } = useLang();
  const pillars = [
    [
      "shield",
      t("No one can change the record."),
      t(
        "Every kobo is written twice in a ledger that only ever grows. If the books don't balance, the database refuses the entry.",
      ),
    ],
    [
      "check",
      t("A retry can't pay twice."),
      t("One claim, one reference. Run the payout a hundred times and it still pays once."),
    ],
    [
      "lock",
      t("Paystack's word gets checked."),
      t("Every confirmation is signature-checked, then verified again before it counts."),
    ],
  ] as const;

  return (
    <div className="flex min-h-svh flex-col bg-sunk text-ink">
      <header className="shell-bar shrink-0">
        <div className="mx-auto flex h-[54px] max-w-[1160px] items-center justify-between gap-4 px-4 md:px-8">
          <Link to="/" aria-label="Ajo home" viewTransition>
            <Brand />
          </Link>
          <div className="flex items-center gap-2">
            <LangSelect />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-[1160px] flex-1 items-center gap-8 px-4 py-8 md:px-8 lg:grid-cols-[minmax(0,430px)_minmax(0,1fr)] lg:gap-12">
        <main className="paper rise mx-auto w-full max-w-[430px] p-6 shadow-[0_8px_28px_-12px_rgb(15_23_42/0.08)] sm:p-8">
          <BrandMark size={48} />
          <h1 className="display mt-5 text-[27px] md:text-[31px]">{title}</h1>
          <p className="mt-2 mb-7 text-[15.5px] text-ink-2 leading-relaxed">{sub}</p>
          {children}
          {foot && <p className="mt-5 border-line border-t pt-4 text-[13.5px] text-ink-2">{foot}</p>}
        </main>

        <aside aria-label="Ajo security" className="paper hidden overflow-hidden lg:block">
          <div className="paper-head flex items-center justify-between gap-3 px-6 py-3.5">
            <span className="font-semibold text-[14px] tracking-[-0.01em]">{t("Every kobo, on one page.")}</span>
            <Stamp>{t("SEALED")}</Stamp>
          </div>
          <div className="flex items-center gap-5 border-line border-b bg-sunk/50 px-6 py-5">
            <SealMeter
              seed="ajo-auth-ring"
              total={5}
              done={4}
              hot={4}
              hero
              label={t("{a} of {b} paid", { a: 4, b: 5 })}
              className="size-[72px]"
            />
            <div className="min-w-0 flex-1">
              <p className="tiny-caps text-muted">{t("Each pot")}</p>
              <p className="display mt-1 text-[24px]">₦50,000</p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                <span>{t("{a} of {b} paid", { a: 4, b: 5 })}</span>
                <span>·</span>
                <Badge tone="good">SHA-256</Badge>
              </div>
            </div>
          </div>
          <ul className="divide-y divide-line px-6">
            {pillars.map(([icon, heading, copy]) => (
              <li key={heading} className="flex items-center gap-4 py-4">
                <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-[16px] bg-brand-tint">
                  <Art name={ICON_ART[icon] ?? "shield"} size={44} />
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-[15.5px] tracking-[-0.015em]">{heading}</p>
                  <p className="mt-0.5 text-[14px] text-ink-2 leading-relaxed">{copy}</p>
                </div>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}

/** Where to carry on from: a link someone was sent, usually. */
const useNext = () => {
  const [params] = useSearchParams();
  return safeNext(params.get("next"));
};
const withNext = (to: string, next: string) => (next === "/" ? to : `${to}?next=${encodeURIComponent(next)}`);

const CodeField = ({
  label,
  value,
  onChange,
  error,
  maxLength,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  maxLength?: number;
  autoComplete?: string;
  inputMode?: "numeric" | "text";
}) => {
  const [focused, setFocused] = useState(false);
  const boxes = maxLength === 6;
  const at = Math.min(value.length, 5);
  return (
    <div>
      <label htmlFor="code" className="font-medium text-[12.5px] text-ink-2">
        {label}
      </label>
      <div className={boxes ? "relative mt-1.5 grid grid-cols-6 gap-2" : ""}>
        {boxes &&
          Array.from({ length: 6 }, (_, i) => (
            <span
              key={i}
              aria-hidden
              className={`num grid aspect-[5/6] max-h-13 place-items-center rounded-[6px] border bg-white font-bold text-[20px] transition-[border-color,box-shadow] ${
                error
                  ? "border-hot"
                  : focused && i === at
                    ? "border-ink shadow-[0_0_0_2px_rgb(15_23_42/0.08)]"
                    : "border-line"
              }`}
            >
              {value[i] ?? ""}
            </span>
          ))}
        <input
          id="code"
          value={value}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-invalid={!!error || undefined}
          {...rest}
          className={
            boxes
              ? "absolute inset-0 size-full cursor-text text-transparent caret-transparent opacity-0 outline-none"
              : `${fieldClass} font-mono min-h-12 min-w-0 text-center text-[19px] tracking-[0.18em] ${error ? "border-hot focus:border-hot" : ""}`
          }
        />
      </div>
      {error && <p className="mt-1.5 text-[12.5px] text-hot">{error}</p>}
    </div>
  );
};

/** Continue with Google. Shown only where Google has been switched on. */
function GoogleButton({ next }: { next: string }) {
  const { t } = useLang();
  const options = useQuery<AuthOptionsDto>("/auth/options");
  if (!options.data?.google) return null;
  return (
    <>
      <a
        href={`${API_BASE}/auth/google?next=${encodeURIComponent(next)}`}
        className="btn-line flex min-h-[40px] items-center justify-center gap-2.5 rounded-[6px] border border-line bg-white font-semibold text-[13.5px] text-ink shadow-[0_1px_1px_rgb(15_23_42/0.03)] transition-colors hover:border-ink/25 hover:bg-sunk"
      >
        <svg viewBox="0 0 24 24" aria-hidden className="size-4">
          <path
            fill="#4285F4"
            d="M23.5 12.3c0-.8-.1-1.600-.2-2.300H12v4.500h6.500a5.500 5.500 0 0 1-2.400 3.600v3h3.900c2.300-2.100 3.500-5.200 3.500-8.800Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.200 0 6-1.100 8-2.900l-3.900-3c-1.100.7-2.500 1.200-4.100 1.200-3.100 0-5.800-2.100-6.700-5H1.200v3.100A12 12 0 0 0 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.300 14.300a7.200 7.200 0 0 1 0-4.600V6.600H1.200a12 12 0 0 0 0 10.800l4.100-3.100Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.800c1.800 0 3.300.6 4.600 1.800l3.400-3.400A12 12 0 0 0 1.200 6.600l4.100 3.100c1-2.900 3.600-4.900 6.700-4.900Z"
          />
        </svg>
        {t("Continue with Google")}
      </a>
      <p className="my-4 flex items-center gap-3 text-[12.5px] text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
        {t("or")}
      </p>
    </>
  );
}

/** Password if you chose one, or a code we email you if you never did. For the things that can't be undone. */
export function SecretField({
  value,
  onChange,
  error,
  label,
}: { value: string; onChange: (v: string) => void; error?: string; label?: string }) {
  const { t } = useLang();
  const { me } = useSession();
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState("");
  if (me?.hasPassword) {
    return (
      <Field
        label={label ?? t("Your password")}
        type="password"
        autoComplete="current-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        error={error}
      />
    );
  }
  const send = () => {
    setFailed("");
    api
      .post("/users/me/confirm-code")
      .then(() => setSent(true))
      .catch((e) => setFailed(e instanceof ApiError ? t(e.message) : t("Something went wrong")));
  };
  return (
    <div>
      <Field
        label={t("The code we email you")}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        error={error}
      />
      <button type="button" onClick={send} className="mt-2 font-semibold text-[14px] underline underline-offset-4">
        {sent ? t("Sent. Send it again") : t("Email me the code")}
      </button>
      {failed && <Notice tone="hot">{failed}</Notice>}
    </div>
  );
}

export function SignIn() {
  const { t } = useLang();
  const { me, refresh } = useSession();
  const nav = useNavigate();
  const next = useNext();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [ticketId, setTicketId] = useState<string | null>(params.get("ticket"));
  const [code, setCode] = useState("");
  const f = useSubmit();
  const googleFailed = params.get("failed") === "google";
  const [anotherWay, setAnotherWay] = useState(false);
  const [lockedNote, setLockedNote] = useState("");
  const device = useQuery<DeviceStatus>(quickUnlockHint() && !anotherWay ? "/auth/device" : null);

  if (me && !f.busy) return <Navigate to={next} replace />;
  if (quickUnlockHint() && !anotherWay && !device.data && !device.error) return null;
  if (device.data?.trusted && !anotherWay)
    return (
      <Unlock
        name={device.data.name}
        onAnotherWay={(note) => {
          setLockedNote(note ?? "");
          setAnotherWay(true);
        }}
      />
    );

  const sendCode = (e: FormEvent) => {
    e.preventDefault();
    const v = check(ForgotSchema, { email });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      const r = await api.post<{ ticketId: string }>("/auth/code", { email: v.data.email });
      const state: CodeState = { ticketId: r.ticketId, email: v.data.email, next };
      nav("/signup/verify", { state });
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(SignInSchema, { email, password });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      const r = await api.post<{ twoStep: boolean; ticketId?: string }>("/auth/signin", v.data);
      if (r.twoStep) setTicketId(r.ticketId ?? null);
      else {
        await refresh();
        nav(next, { replace: true });
      }
    });
  };
  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    void f.run(async () => {
      await api.post("/auth/2fa", { ticketId, code });
      await refresh();
      nav(next, { replace: true });
    });
  };

  if (ticketId) {
    return (
      <AuthFrame title={t("One more step")} sub={t("Enter the code from your authenticator app, or a recovery code.")}>
        <form className="grid gap-4" onSubmit={submitCode} noValidate>
          <CodeField
            label={t("Code")}
            value={code}
            onChange={setCode}
            maxLength={20}
            autoComplete="one-time-code"
            error={f.fields.code}
          />
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <Button kind="ink" size="l" type="submit" disabled={f.busy}>
            {t("Sign in")}
          </Button>
        </form>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame
      title={t("Welcome back")}
      sub={t("Sign in to see your circles.")}
      foot={
        <>
          {t("New to Ajo?")}{" "}
          <Link to={withNext("/signup", next)} className="font-medium underline">
            {t("Create an account")}
          </Link>
        </>
      }
    >
      {lockedNote && (
        <div className="mb-4">
          <Notice tone="hot">{lockedNote}</Notice>
        </div>
      )}
      {googleFailed && (
        <div className="mb-4">
          <Notice tone="hot">{t("Google couldn't sign you in. Try again, or use your email.")}</Notice>
        </div>
      )}
      <GoogleButton next={next} />
      <form className="grid gap-5" onSubmit={usePassword ? submit : sendCode} noValidate>
        <Field
          label={t("Email")}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={f.fields.email}
        />
        {usePassword && (
          <>
            <Field
              label={t("Password")}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={f.fields.password}
            />
            <div className="text-right">
              <Link to="/forgot" className="text-[13px] underline">
                {t("Forgot password?")}
              </Link>
            </div>
          </>
        )}
        {f.error && <Notice tone="hot">{f.error}</Notice>}
        <Button kind="ink" size="l" type="submit" disabled={f.busy}>
          {usePassword ? t("Continue") : t("Send me a code")}
        </Button>
        <button
          type="button"
          onClick={() => setUsePassword(!usePassword)}
          className="justify-self-center font-semibold text-[14px] underline underline-offset-4"
        >
          {usePassword ? t("Email me a code instead") : t("Use my password instead")}
        </button>
      </form>
    </AuthFrame>
  );
}

type CodeState = { ticketId: string; email: string; name?: string; next: string };

export function SignUp() {
  const { t } = useLang();
  const nav = useNavigate();
  const next = useNext();
  const { me } = useSession();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const f = useSubmit();
  if (me) return <Navigate to={next} replace />;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(SignUpSchema, { name, email });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      const r = await api.post<{ ticketId: string }>("/auth/code", v.data);
      const state: CodeState = { ticketId: r.ticketId, email: v.data.email, name: v.data.name, next };
      nav("/signup/verify", { state });
    });
  };
  return (
    <AuthFrame
      title={t("Create your account")}
      sub={t("Your name and your email. No password to remember.")}
      foot={
        <>
          {t("Already have an account?")}{" "}
          <Link to={withNext("/signin", next)} className="font-medium underline">
            {t("Sign in")}
          </Link>
        </>
      }
    >
      <GoogleButton next={next} />
      <form className="grid gap-5" onSubmit={submit} noValidate>
        <Field
          label={t("Full name")}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={f.fields.name}
        />
        <Field
          label={t("Email")}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={f.fields.email}
        />
        {f.error && <Notice tone="hot">{f.error}</Notice>}
        <Button kind="ink" size="l" type="submit" disabled={f.busy}>
          {t("Send my code")}
        </Button>
      </form>
    </AuthFrame>
  );
}

/** The code, whichever door you came through. It signs you in, or starts your account. */
export function VerifySignup() {
  const { t, lang } = useLang();
  const { refresh } = useSession();
  const nav = useNavigate();
  const { state } = useLocation() as { state: CodeState | null };
  const [ticketId, setTicketId] = useState(state?.ticketId ?? "");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [needName, setNeedName] = useState(false);
  const [resent, setResent] = useState(false);
  const f = useSubmit();
  if (!state) return <Navigate to="/signup" replace />;

  const send = (typed: string, typedName?: string) => {
    const v = check(VerifyCodeSchema, {
      ticketId,
      code: typed,
      name: typedName || state.name || undefined,
      language: lang,
    });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      const r = await api.post<VerifyCodeDto>("/auth/code/verify", v.data);
      if ("needName" in r) {
        setNeedName(true);
        return;
      }
      if (r.twoStep) {
        nav(`/signin?${new URLSearchParams({ ticket: r.ticketId, next: state.next })}`, { replace: true });
        return;
      }
      await refresh();
      nav(state.next, { replace: true });
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(code, name);
  };
  const type = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    // six digits are all it needs: no button to find with your thumb
    if (digits.length === 6 && !needName && !f.busy) send(digits);
  };
  const resend = () =>
    void f.run(async () => {
      const r = await api.post<{ ticketId: string }>("/auth/code", {
        email: state.email,
        ...(state.name ? { name: state.name } : {}),
      });
      setTicketId(r.ticketId);
      setCode("");
      setResent(true);
    });

  if (needName) {
    return (
      <AuthFrame title={t("What should we call you?")} sub={t("This is the name your circle will see.")}>
        <form className="grid gap-5" onSubmit={submit} noValidate>
          <Field
            label={t("Full name")}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={f.fields.name}
          />
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <Button kind="ink" size="l" type="submit" disabled={f.busy}>
            {t("Continue")}
          </Button>
        </form>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame
      title={t("Check your email")}
      sub={t("We sent a 6-digit code to {email}. It expires in 10 minutes.", { email: state.email })}
      foot={
        <>
          {t("Nothing yet?")}{" "}
          <button type="button" onClick={resend} disabled={f.busy} className="font-medium underline">
            {t("Send it again")}
          </button>
        </>
      }
    >
      <form className="grid gap-5" onSubmit={submit} noValidate>
        <CodeField
          label={t("Code")}
          value={code}
          onChange={type}
          maxLength={6}
          inputMode="numeric"
          autoComplete="one-time-code"
          error={f.fields.code}
        />
        {isDemo && <p className="text-[14px] text-muted">{t("This is the demo: any 6 digits will do.")}</p>}
        {resent && !f.error && <Notice>{t("A new code is on its way.")}</Notice>}
        {f.error && <Notice tone="hot">{f.error}</Notice>}
        <Button kind="ink" size="l" type="submit" disabled={f.busy}>
          {t("Continue")}
        </Button>
      </form>
    </AuthFrame>
  );
}

export function Forgot() {
  const { t } = useLang();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const f = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(ForgotSchema, { email });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post("/auth/forgot", v.data);
      setSent(true);
    });
  };
  return (
    <AuthFrame
      title={t("Reset your password")}
      sub={
        sent
          ? t("If that email has an account, a reset link is on its way. It expires in 30 minutes.")
          : t("Enter your email and we'll send a reset link.")
      }
      foot={
        <Link to="/signin" className="font-medium underline">
          {t("Back to sign in")}
        </Link>
      }
    >
      {!sent && (
        <form className="grid gap-5" onSubmit={submit} noValidate>
          <Field
            label={t("Email")}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={f.fields.email}
          />
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <Button kind="ink" size="l" type="submit" disabled={f.busy}>
            {t("Send reset link")}
          </Button>
        </form>
      )}
    </AuthFrame>
  );
}

export function ResetPassword() {
  const { t } = useLang();
  const [params] = useSearchParams();
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const f = useSubmit();
  const token = params.get("token") ?? "";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(ResetSchema, { token, password });
    if (!v.ok) {
      if (v.fields.token) return f.setError(t("This link has expired. Ask for a new one."));
      return f.invalid(v.fields);
    }
    void f.run(async () => {
      await api.post("/auth/reset", v.data);
      setDone(true);
    });
  };
  if (done) {
    return (
      <AuthFrame
        title={t("Password changed")}
        sub={t("Every device has been signed out. Sign in with your new password.")}
      >
        <Link
          to="/signin"
          className="btn-ink inline-flex min-h-[42px] items-center rounded-[6px] bg-ink px-5 font-semibold text-[14px] text-white hover:bg-[#26262b]"
        >
          {t("Sign in")}
        </Link>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame
      title={t("Choose a new password")}
      sub={t("At least {n} characters. A short sentence works well.", { n: PASSWORD_MIN })}
    >
      <form className="grid gap-5" onSubmit={submit} noValidate>
        <Field
          label={t("New password")}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={f.fields.password}
        />
        {f.error && <Notice tone="hot">{f.error}</Notice>}
        <Button kind="ink" size="l" type="submit" disabled={f.busy}>
          {t("Save new password")}
        </Button>
      </form>
    </AuthFrame>
  );
}

/** On a trusted device: the PIN opens Ajo again. "Sign in another way" and "use another account" are always there. */
function Unlock({ name, onAnotherWay }: { name: string; onAnotherWay: (note?: string) => void }) {
  const { t } = useLang();
  const { refresh } = useSession();
  const nav = useNavigate();
  const next = useNext();
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const [note, setNote] = useState("");
  const tryPin = async (pin: string) => {
    setBusy(true);
    setNote("");
    try {
      await api.post("/auth/unlock", { pin });
      await refresh();
      nav(next, { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.code === "WRONG_PIN") {
        const left = Number(e.fields.pin ?? 0);
        setNote(
          left === 1 ? t("That PIN is wrong. 1 try left.") : t("That PIN is wrong. {n} tries left.", { n: left }),
        );
        setShake((n) => n + 1);
      } else if (e instanceof ApiError && (e.code === "DEVICE_LOCKED" || e.code === "NOT_TRUSTED")) {
        setQuickUnlockHint(false);
        onAnotherWay(t(e.message));
      } else {
        setNote(e instanceof ApiError ? t(e.message) : t("Something went wrong"));
        setShake((n) => n + 1);
      }
    } finally {
      setBusy(false);
    }
  };
  const anotherAccount = async () => {
    await api.post("/auth/device/forget").catch(() => {});
    setQuickUnlockHint(false);
    onAnotherWay();
  };
  return (
    <main className="unlock-screen grid min-h-svh place-items-center px-5 py-10">
      <div className="grid w-full max-w-[360px] justify-items-center text-center">
        <BrandMark size={40} />
        <div className="mt-8">
          <Avatar name={name} size={64} />
        </div>
        <h1 className="display mt-4 text-[26px]">{t("Welcome back, {name}", { name })}</h1>
        <p className="mt-1.5 text-[15px] text-ink-2">{t("Enter your PIN to open Ajo")}</p>
        <p role="alert" className="mt-3 min-h-6 font-semibold text-[14px] text-danger">
          {note}
        </p>
        <div className="mt-3">
          <PinPad label={t("Your PIN")} onDone={(pin) => void tryPin(pin)} busy={busy} shake={shake} />
        </div>
        <div className="mt-9 grid gap-2.5">
          <button
            type="button"
            onClick={() => onAnotherWay()}
            className="font-semibold text-[14.5px] text-hot hover:underline"
          >
            {t("Sign in another way")}
          </button>
          <button type="button" onClick={() => void anotherAccount()} className="text-[14px] text-muted hover:text-ink">
            {t("Use another account")}
          </button>
        </div>
      </div>
    </main>
  );
}
