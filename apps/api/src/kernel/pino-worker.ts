// Stands in for pino on Workers (see "alias" in wrangler.jsonc): the same calls and the same redaction, written to
// console.log as JSON, which is what Cloudflare's logs collect.

const LEVELS = ["debug", "info", "warn", "error"];
const SECRET = /^(cookie|authorization|password|code|token)$/i;

const clean = (v: unknown, depth = 0): unknown => {
  if (!v || typeof v !== "object" || depth > 4) return v;
  if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1));
  return Object.fromEntries(
    Object.entries(v as Record<string, unknown>).map(([k, x]) => [
      k,
      SECRET.test(k) ? "[redacted]" : clean(x, depth + 1),
    ]),
  );
};

export function pino(options: { level?: string }) {
  const floor = LEVELS.indexOf(options.level ?? "info");
  const at = (level: string) => (object: object, message?: string) => {
    if (LEVELS.indexOf(level) >= floor)
      console.log(JSON.stringify({ level, msg: message, ...(clean(object) as object) }));
  };
  return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}
