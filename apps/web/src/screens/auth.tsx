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
import { useLang } from "../lib/lang";
import { safeNext, useSession } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { Button, Field, fieldClass, Notice } from "../ui";
import { LangSelect } from "../ui/pickers";
import { Seal } from "../ui/seal";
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
  return (
    <div className="grid min-h-svh bg-white md:grid-cols-[1fr_1fr]">
      <div className="flex flex-col">
        <div className="cover flex h-[54px] items-center justify-between border-white/12 border-b px-4 md:hidden">
          <Link to="/" aria-label="Ajo home">
            <Brand light />
          </Link>
          <LangSelect light />
        </div>
        <div className="hidden items-center justify-between px-10 pt-7 md:flex">
          <Link to="/" aria-label="Ajo home">
            <Brand />
          </Link>
          <LangSelect />
        </div>
        <main className="rise mx-auto my-auto w-full max-w-[380px] px-5 py-8 md:px-0">
          <h1 className="display text-[24px] md:text-[28px]">{title}</h1>
          <p className="mt-2 mb-6 text-[14.5px] text-ink-2">{sub}</p>
          {children}
          {foot && <p className="mt-5 text-[13.5px] text-ink-2">{foot}</p>}
        </main>
      </div>
      <div className="cover relative hidden overflow-hidden border-white/10 border-l p-12 md:block">
        <Seal
          seed="ajo"
          fine
          className="seal-in absolute top-1/2 left-1/2 w-[min(118%,900px)] max-w-none -translate-x-1/3 -translate-y-1/3 opacity-45"
        />
        <p className="display relative max-w-[12ch] text-[clamp(26px,2.4vw,34px)]">{t("Every kobo, on one page.")}</p>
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
  // a recovery code is longer, and has letters: that one stays a plain box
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
              className={`type grid aspect-[5/6] max-h-13 place-items-center rounded-[6px] border bg-white font-bold text-[20px] transition-[border-color,box-shadow] ${
                error
                  ? "border-hot"
                  : focused && i === at
                    ? "border-ink shadow-[0_0_0_2px_rgb(13_13_13/0.08)]"
                    : "border-ink/18"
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
              : `${fieldClass} type min-h-12 min-w-0 text-center text-[20px] tracking-[0.2em] ${error ? "border-hot focus:border-hot" : ""}`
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
        className="btn-line flex min-h-[42px] items-center justify-center gap-2.5 rounded-[6px] border border-ink/18 bg-white font-semibold text-[14px] text-ink shadow-[0_1px_1px_rgb(13_13_13/0.04)] transition-colors hover:border-ink/35 hover:bg-sunk"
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

  if (me && !f.busy) return <Navigate to={next} replace />;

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
