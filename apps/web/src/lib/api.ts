import type { ProblemDto } from "@ajo/shared";

/** The demo lives under /demo and answers from the browser. Nothing there reaches a server. */
export const isDemo = window.location.pathname === "/demo" || window.location.pathname.startsWith("/demo/");
/** The public demo: there is no API behind it, so nothing outside /demo may ask for one. */
export const demoOnly = import.meta.env.VITE_DEMO_ONLY === "1";
/** Running inside a device frame on the landing page. */
export const inPreview = window.self !== window.top;

export const API_BASE = `${import.meta.env.VITE_API_URL ?? ""}/api/v1`;
const BASE = API_BASE;
const TIMEOUT_MS = 10_000;

export type FieldErrors = Record<string, string>;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    detail: string,
    readonly fields: FieldErrors = {},
    readonly requestId = "",
  ) {
    super(detail);
  }
}

let csrfToken = "";
export const setCsrfToken = (token: string) => {
  csrfToken = token;
};

let onSignedOut = () => {};
export const whenSignedOut = (fn: () => void) => {
  onSignedOut = fn;
};

function toError(status: number, p: Partial<ProblemDto> | null) {
  const fields: FieldErrors = {};
  for (const e of p?.errors ?? []) fields[e.path] ??= e.message;
  return new ApiError(status, p?.code ?? "INTERNAL", p?.detail ?? "Something went wrong", fields, p?.requestId);
}

async function send(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
  keepalive = false,
) {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: "include",
      keepalive,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(method !== "GET" && csrfToken ? { "x-csrf-token": csrfToken } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, "OFFLINE", "We can't reach Ajo right now. Check your connection and try again.");
  }
  if (res.ok) return res;
  const problem = (await res.json().catch(() => null)) as Partial<ProblemDto> | null;
  // losing a session mid-way sends you to sign in; the sign-in form's own 401 stays on the form
  if (res.status === 401 && problem?.code === "UNAUTHENTICATED") onSignedOut();
  throw toError(res.status, problem);
}

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
  keepalive?: boolean,
): Promise<T> {
  if (isDemo) {
    const { demoRequest } = await import("./demo");
    return demoRequest<T>(method, path, body);
  }
  return (await send(method, path, body, headers, keepalive)).json() as Promise<T>;
}

export const api = {
  get: <T>(path: string) => call<T>("GET", path),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) => call<T>("POST", path, body, headers),
  put: <T>(path: string, body?: unknown) => call<T>("PUT", path, body),
  /** A small choice the person may leave straight after making: the browser finishes sending it even if the page goes. */
  putBeforeLeaving: <T>(path: string, body?: unknown) => call<T>("PUT", path, body, undefined, true),
  /** A picture, as a URL only this page can use. Null for anyone without one. */
  async picture(path: string) {
    if (isDemo) {
      const { demoPhotoUrl } = await import("./demo");
      return demoPhotoUrl();
    }
    try {
      const res = await send("GET", path);
      return URL.createObjectURL(await res.blob());
    } catch {
      return null;
    }
  },
  /** A file from the API, saved in the browser. */
  async download(path: string, filename: string) {
    if (isDemo) {
      const { demoRequest } = await import("./demo");
      // a demo receipt is plain text, and says so
      return saveText(await demoRequest<string>("GET", path), filename.replace(/\.pdf$/, ".txt"));
    }
    const res = await send("GET", path);
    saveBlob(await res.blob(), filename);
  },
};

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
export const saveText = (text: string, filename: string) =>
  saveBlob(new Blob([text], { type: "text/csv;charset=utf-8" }), filename);

/** A spreadsheet must never run a cell someone typed: formula characters get a leading quote. */
export const csvCell = (v: string | number) => {
  if (typeof v === "number") return String(v);
  return `"${v.replaceAll('"', '""').replace(/^([=+\-@])/, "'$1")}"`;
};
