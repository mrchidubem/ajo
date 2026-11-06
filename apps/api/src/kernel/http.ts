import type { Context, Hono, MiddlewareHandler } from "hono";
import { type ZodTypeAny, z } from "zod";

import { AppError, type ErrorCode, statusOf, titleOf } from "./errors.js";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  language: "en" | "pg" | "yo" | "ig" | "ha";
  notify: Record<string, boolean>;
  bank_code: string | null;
  account_last4: string | null;
  account_name: string | null;
  recipient_code: string | null;
  card_label: string | null;
  totp_enabled_at: string | null;
  has_photo: boolean;
  phone: string | null;
  text_channel: "off" | "sms" | "whatsapp";
  identity_status: "none" | "pending" | "verified" | "failed";
  has_password: boolean;
};
export type AppEnv = { Variables: { requestId: string; user: SessionUser; sessionToken: string; sessionHash: Buffer } };
export type Ctx = Context<AppEnv>;

export type GuardName = "public" | "session" | "admin" | "signature";
export type Guards = Record<GuardName, MiddlewareHandler<AppEnv>[]>;

export interface RouteSpec<S extends ZodTypeAny | undefined = undefined> {
  method: "get" | "post" | "put";
  path: string;
  summary: string;
  guard: GuardName;
  /** Extra checks that run after the guard, such as rate limits. */
  before?: MiddlewareHandler<AppEnv>[];
  body?: S;
  /** The errors this route can answer, beyond what every route shares. They are the contract in /docs. */
  errors?: ErrorCode[];
  handle: (c: Ctx, input: S extends ZodTypeAny ? z.infer<S> : undefined) => Promise<Response> | Response;
}

/**
 * One table holds each route: its guard, its schema and its errors. Registering a route is what
 * documents it, so the OpenAPI page can't drift from the code. Validation has one answer: 422.
 */
export class RouteTable {
  readonly specs: RouteSpec<any>[] = [];
  add<S extends ZodTypeAny | undefined = undefined>(spec: RouteSpec<S>) {
    this.specs.push(spec);
    return this;
  }
  mount(app: Hono<AppEnv>, guards: Guards) {
    for (const spec of this.specs) {
      const validate: MiddlewareHandler<AppEnv> = async (c) => {
        let input: unknown;
        if (spec.body) {
          const raw = await c.req.json().catch(() => ({}));
          input = (spec.body as ZodTypeAny).parse(raw);
        }
        return spec.handle(c, input);
      };
      app.on(spec.method.toUpperCase(), [spec.path], ...guards[spec.guard], ...(spec.before ?? []), validate);
    }
  }
}

export const zodFields = (e: z.ZodError) => e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));

const GUARD_ERRORS: Record<GuardName, ErrorCode[]> = {
  public: ["BAD_ORIGIN"],
  session: ["UNAUTHENTICATED", "CSRF", "BAD_ORIGIN"],
  admin: ["UNAUTHENTICATED", "CSRF", "BAD_ORIGIN", "NOT_FOUND"],
  signature: ["BAD_SIGNATURE", "TOO_LARGE"],
};

/** The OpenAPI document, generated from the route tables. */
export function openApi(tables: RouteTable[]) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const spec of tables.flatMap((t) => t.specs)) {
    const path = spec.path.replace(/:(\w+)/g, "{$1}");
    const codes = [
      ...new Set<ErrorCode>([
        ...GUARD_ERRORS[spec.guard],
        ...(spec.body ? (["VALIDATION"] as ErrorCode[]) : []),
        ...(spec.errors ?? []),
      ]),
    ];
    paths[path] ??= {};
    paths[path][spec.method] = {
      summary: spec.summary,
      security: spec.guard === "session" || spec.guard === "admin" ? [{ session: [], csrf: [] }] : [],
      "x-guard": spec.guard,
      ...(spec.body
        ? {
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: z.toJSONSchema(spec.body as ZodTypeAny, { target: "draft-7", io: "input" }),
                },
              },
            },
          }
        : {}),
      responses: {
        "2XX": { description: "Success" },
        ...Object.fromEntries(
          codes.map((code) => [
            `${statusOf(code)} ${code}`,
            {
              description: titleOf(code),
              content: { "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } } },
            },
          ]),
        ),
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Ajo API",
      version: "1.0.0",
      description:
        "Group savings you can check. Runs in Paystack test mode. Every write needs the session cookie and the X-CSRF-Token header, except the webhook, which proves itself with its signature.",
    },
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "__Host-session" },
        csrf: { type: "apiKey", in: "header", name: "X-CSRF-Token" },
      },
      schemas: {
        Problem: {
          type: "object",
          required: ["type", "title", "status", "detail", "code", "requestId"],
          properties: {
            type: { type: "string" },
            title: { type: "string" },
            status: { type: "integer" },
            detail: { type: "string" },
            code: { type: "string" },
            requestId: { type: "string" },
            errors: {
              type: "array",
              items: { type: "object", properties: { path: { type: "string" }, message: { type: "string" } } },
            },
          },
        },
      },
    },
    paths,
  };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[x]!);

/** A readable page over the same document, with no third-party script. */
export function docsPage(doc: ReturnType<typeof openApi>) {
  const rows = Object.entries(doc.paths)
    .flatMap(([path, ops]) =>
      Object.entries(ops).map(([method, op]) => {
        const o = op as { summary: string; "x-guard": string; responses: Record<string, unknown> };
        const errs = Object.keys(o.responses)
          .filter((r) => r !== "2XX")
          .map(esc)
          .join("<br>");
        return `<tr><td><b>${method.toUpperCase()}</b></td><td><code>${esc(path)}</code></td><td>${esc(o["x-guard"])}</td><td>${esc(o.summary)}</td><td class="e">${errs}</td></tr>`;
      }),
    )
    .join("");
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ajo API</title>
<style>body{font:15px/1.5 system-ui;margin:40px auto;max-width:1120px;padding:0 20px;color:#111}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #ddd;padding:8px 10px;vertical-align:top}code{font-size:13px}.e{font:12px monospace;color:#555}</style>
<h1>${esc(doc.info.title)}</h1><p>${esc(doc.info.description)}</p><p>Machine-readable: <code>/openapi.json</code></p><table>${rows}</table>`;
}

export const uuidParam = (c: Ctx, name: string) => {
  const parsed = z.string().uuid().safeParse(c.req.param(name));
  if (!parsed.success) throw new AppError("NOT_FOUND");
  return parsed.data;
};
