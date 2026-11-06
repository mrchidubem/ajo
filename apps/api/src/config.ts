import { z } from "zod";

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().default(8787),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1).default("redis://127.0.0.1:6379"),
    APP_URL: z.string().url().default("http://localhost:5173"),
    CSRF_SECRET: z.string().min(32),
    DATA_KEY: z.string().min(32),
    // Ajo never runs with a live key: the boot stops here instead
    PAYSTACK_SECRET_KEY: z
      .string()
      .startsWith("sk_test_", "must be a test key (sk_test_...). Ajo runs in test mode only"),
    PAYSTACK_BASE_URL: z.string().url().default("https://api.paystack.co"),
    PAYOUT_PROVIDER: z.enum(["paystack", "simulated"]).default("simulated"),
    EMAIL_PROVIDER: z.enum(["log", "resend"]).default("log"),
    RESEND_API_KEY: z.string().optional(),
    RESEND_BASE_URL: z.string().url().default("https://api.resend.com"),
    EMAIL_FROM: z.string().default("Ajo <no-reply@example.com>"),
    // the header holding the real client IP behind the platform's proxy, e.g. fly-client-ip
    CLIENT_IP_HEADER: z.string().optional(),
    ADMIN_EMAILS: z.string().default(""),
    BREACH_CHECK: z.enum(["on", "off"]).default("on"),
    SENTRY_DSN: z.string().optional(),
    TEXT_PROVIDER: z.enum(["none", "termii"]).default("none"),
    TERMII_API_KEY: z.string().optional(),
    TERMII_FROM: z.string().default("Ajo"),
    // a pot can't be sent to anyone whose identity hasn't been checked
    IDENTITY_REQUIRED: z.enum(["on", "off"]).default("on"),
    // comma-separated features to switch off without a deploy, such as "whatsapp,collector"
    FEATURES_OFF: z.string().default(""),
    // who may read /metrics
    METRICS_TOKEN: z.string().optional(),
    // phone notifications: both keys, or the feature stays hidden. npx web-push generate-vapid-keys makes a pair
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    // "Continue with Google": both, or the button stays hidden
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_AUTH_URL: z.string().url().default("https://accounts.google.com/o/oauth2/v2/auth"),
    GOOGLE_TOKEN_URL: z.string().url().default("https://oauth2.googleapis.com/token"),
  })
  .superRefine((c, ctx) => {
    if (c.NODE_ENV === "production" && c.EMAIL_PROVIDER === "log") {
      ctx.addIssue({
        code: "custom",
        path: ["EMAIL_PROVIDER"],
        message: "must not be 'log' in production: it would print sign-up codes",
      });
    }
    if (c.EMAIL_PROVIDER === "resend" && !c.RESEND_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "is required when EMAIL_PROVIDER is 'resend'",
      });
    }
  });

export type Config = Readonly<z.infer<typeof schema>>;

/** Validates the environment once. A missing or wrong variable stops the boot, naming it. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`);
    throw new Error(`Invalid environment: ${lines.join("; ")}`);
  }
  return Object.freeze(parsed.data);
}
