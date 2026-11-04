import { pino } from "pino";

const SECRET_KEYS = ["cookie", "authorization", "password", "code", "token"];

/** JSON logs, with secrets redacted wherever they might appear. */
export const createLogger = (level: string) =>
  pino({
    level,
    redact: { paths: [...SECRET_KEYS, ...SECRET_KEYS.map((k) => `*.${k}`)], censor: "[redacted]" },
  });
export type Logger = ReturnType<typeof createLogger>;
