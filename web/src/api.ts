const BASE = import.meta.env.VITE_API_URL ?? "";
let csrf = "";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
  field(path: string) {
    return this.fields.find((f) => f.path === path)?.message;
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const method = opts.method ?? "GET";
  let res: Response;
  try {
    res = await fetch(`${BASE}/api/v1${path}`, {
      method,
      credentials: "include",
      headers: {
        ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(method !== "GET" && csrf ? { "x-csrf-token": csrf } : {}),
        ...opts.headers,
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
  } catch {
    throw new ApiError(0, "network", "We could not reach Ajo. Check your connection and try again.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? "error", json?.error?.message ?? "Something went wrong. Please try again.", json?.error?.fields);
  return json as T;
}

export type Me = { id: string; name: string; email: string; payoutAccount: { bankCode: string; last4: string } | null };
export async function fetchMe(): Promise<Me | null> {
  try {
    const r = await api<{ user: Me; csrfToken: string }>("/users/me");
    csrf = r.csrfToken;
    return r.user;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}
export const clearCsrf = () => {
  csrf = "";
};
export const statementCsvUrl = (id: string) => `${BASE}/api/v1/circles/${id}/statement.csv`;

const fmt = new Intl.NumberFormat("en-NG", { maximumFractionDigits: 2 });
export const naira = (minor: number) => `₦${fmt.format(minor / 100)}`;
export const longDate = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00Z` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** "10,000.50" to kobo, without floating-point surprises. Null when it is not a valid amount. */
export function toKobo(input: string): number | null {
  const s = input.replace(/[,\s₦]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [w = "0", f = ""] = s.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
}
