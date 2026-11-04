import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(8787),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  WEB_ORIGIN: z.string().url().default("http://localhost:5173"),
  APP_SECRET: z.string().min(32),
  PAYSTACK_SECRET_KEY: z.string().min(1),
  PAYSTACK_BASE_URL: z.string().url().default("https://api.paystack.co"),
  PAYOUT_PROVIDER: z.enum(["paystack", "simulated"]).default("simulated"),
  EMAIL_PROVIDER: z.enum(["log", "resend"]).default("log"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Ajo <no-reply@example.com>"),
  TRUST_PROXY: z.enum(["0", "1"]).default("0"),
  SENTRY_DSN: z.string().optional(),
});
export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cfg = schema.parse(env);
  // Ajo never touches real money in this version: refuse a live key outright.
  if (cfg.PAYSTACK_SECRET_KEY.startsWith("sk_live_")) throw new Error("Ajo runs in Paystack test mode only: a live key was supplied");
  return cfg;
}
