import {
  Forgot as ForgotSchema,
  PASSWORD_MIN,
  Reset as ResetSchema,
  SignIn as SignInSchema,
  SignUp as SignUpSchema,
  Verify as VerifySchema,
} from "@ajo/shared";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { ZodTypeAny, z } from "zod";
import { ApiError, api, type FieldErrors } from "../lib/api";
import { useLang } from "../lib/lang";
import { safeNext, useSession } from "../lib/session";
import { Button, Field, Notice } from "../ui";
import { Brand } from "../ui/shell";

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
      <div className="flex flex-col px-5 py-6 md:px-12 md:py-8">
        <Link to="/" aria-label="Ajo home">
          <Brand />
        </Link>
        <main className="rise mx-auto my-auto w-full max-w-[380px] py-10">
          <h1 className="display text-[44px]">{title}</h1>
          <p className="mt-3 mb-7 text-[16px] text-ink-2">{sub}</p>
          {children}
          {foot && <p className="mt-6 text-[14px] text-ink-2">{foot}</p>}
        </main>
      </div>
      <div className="relative hidden overflow-hidden bg-ink p-12 text-white md:block">
        <img src="/img/market-hero.webp" alt="" className="absolute inset-0 size-full object-cover object-[32%_30%]" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink/10 via-ink/30 to-ink/90" />
        <p className="display relative max-w-[10ch] text-[64px]">{t("Every kobo, on one page.")}</p>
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
  ...rest
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  maxLength?: number;
  autoComplete?: string;
  inputMode?: "numeric" | "text";
}) => (
  <div>
    <label htmlFor="code" className="tiny-caps">
      {label}
    </label>
    <input
      id="code"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={!!error || undefined}
      {...rest}
      className={`type mt-1 min-h-16 w-full min-w-0 border-0 border-b-2 bg-transparent px-0 text-[36px] tracking-[0.3em] outline-none focus:border-hot ${error ? "border-hot" : "border-ink"}`}
    />
    {error && <p className="mt-1 text-[13px] text-hot">{error}</p>}
  </div>
);

export function SignIn() {
  const { t } = useLang();
  const { me, refresh } = useSession();
  const nav = useNavigate();
  const next = useNext();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const f = useSubmit();

  if (me && !f.busy) return <Navigate to={next} replace />;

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
      <form className="grid gap-5" onSubmit={submit} noValidate>
        <Field
          label={t("Email")}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={f.fields.email}
        />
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
        {f.error && <Notice tone="hot">{f.error}</Notice>}
        <Button kind="ink" size="l" type="submit" disabled={f.busy}>
          {t("Continue")}
        </Button>
      </form>
    </AuthFrame>
  );
}

type SignupState = { ticketId: string; email: string; name: string; next: string };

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
      const r = await api.post<{ ticketId: string }>("/auth/signup", v.data);
      const state: SignupState = { ticketId: r.ticketId, email: v.data.email, name: v.data.name, next };
      nav("/signup/verify", { state });
    });
  };
  return (
    <AuthFrame
      title={t("Create your account")}
      sub={t("Start a circle, or join one you were invited to.")}
      foot={
        <>
          {t("Already have an account?")}{" "}
          <Link to={withNext("/signin", next)} className="font-medium underline">
            {t("Sign in")}
          </Link>
        </>
      }
    >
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

export function VerifySignup() {
  const { t } = useLang();
  const { refresh } = useSession();
  const nav = useNavigate();
  const { state } = useLocation() as { state: SignupState | null };
  const [ticketId, setTicketId] = useState(state?.ticketId ?? "");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [resent, setResent] = useState(false);
  const f = useSubmit();
  if (!state) return <Navigate to="/signup" replace />;
  const left = PASSWORD_MIN - password.length;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(VerifySchema, { ticketId, code, password });
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      await api.post("/auth/verify", v.data);
      await refresh();
      nav(state.next === "/" ? "/welcome" : `/welcome?next=${encodeURIComponent(state.next)}`, { replace: true });
    });
  };
  const resend = () =>
    void f.run(async () => {
      const r = await api.post<{ ticketId: string }>("/auth/signup", { email: state.email, name: state.name });
      setTicketId(r.ticketId);
      setResent(true);
    });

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
          onChange={setCode}
          maxLength={6}
          inputMode="numeric"
          autoComplete="one-time-code"
          error={f.fields.code}
        />
        <Field
          label={t("Choose a password")}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={f.fields.password}
          hint={
            left > 0
              ? t("{n} more characters. A short sentence works well.", { n: left })
              : t("Long enough. We'll check it hasn't been in a data breach.")
          }
        />
        {resent && !f.error && <Notice>{t("A new code is on its way.")}</Notice>}
        {f.error && <Notice tone="hot">{f.error}</Notice>}
        <Button kind="ink" size="l" type="submit" disabled={f.busy}>
          {t("Verify and continue")}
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
          className="inline-flex min-h-14 items-center bg-ink px-6 font-semibold text-[16px] text-white [font-stretch:112%] hover:bg-hot"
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
