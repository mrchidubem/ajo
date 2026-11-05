import type { Config } from "../../config.js";
import { sameText } from "../../kernel/crypto.js";
import { AppError } from "../../kernel/errors.js";
import { RouteTable } from "../../kernel/http.js";
import type { OpsService } from "./service.js";

export function opsRoutes(ops: OpsService, cfg: Config) {
  return new RouteTable()
    .add({
      method: "get",
      path: "/api/v1/status",
      summary: "Is Ajo working, and when were the books last checked? Public",
      guard: "public",
      handle: async (c) => {
        c.header("cache-control", "public, max-age=30");
        return c.json(await ops.status());
      },
    })
    .add({
      method: "get",
      path: "/metrics",
      summary: "Numbers for alerts. Needs the metrics token, and doesn't exist without one",
      guard: "public",
      errors: ["NOT_FOUND"],
      handle: async (c) => {
        const sent = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
        if (!cfg.METRICS_TOKEN || !sameText(sent, cfg.METRICS_TOKEN)) throw new AppError("NOT_FOUND");
        return c.text(await ops.metrics());
      },
    });
}
