import { Nudge, UploadChatFile, WallPost } from "@ajo/shared";
import { RouteTable, uuidParam } from "../../kernel/http.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import type { GroupService } from "./service.js";

export function groupRoutes(group: GroupService, rate: RateLimiter) {
  const ok = { ok: true };
  return new RouteTable()
    .add({
      method: "post",
      path: "/api/v1/circles/:id/live",
      summary: "A one-minute, one-time pass to open the circle's live room (wss /api/v1/live?pass=)",
      guard: "session",
      errors: ["NOT_FOUND", "RATE_LIMITED"],
      handle: async (c) => {
        await rate.check(`live:${c.get("user").id}`, 120, 3600);
        return c.json(await group.livePass(uuidParam(c, "id"), c.get("user").id), 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/files",
      summary: "Upload a photo (JPG, PNG, WebP) or a PDF, up to 2 MB, to send in this circle's chats",
      guard: "session",
      body: UploadChatFile,
      errors: ["NOT_FOUND", "BAD_FILE", "TOO_LARGE", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`chatfile:${c.get("user").id}`, 60, 3600);
        return c.json(await group.upload(uuidParam(c, "id"), c.get("user"), b.name, b.base64), 201);
      },
    })
    .add({
      method: "get",
      path: "/api/v1/circles/:id/files/:fileId",
      summary: "A chat file, for someone who can see the message it came with",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => {
        const f = await group.file(uuidParam(c, "id"), uuidParam(c, "fileId"), c.get("user").id);
        const inline = f.type.startsWith("image/");
        return new Response(new Uint8Array(f.bytes), {
          headers: {
            "content-type": f.type,
            "content-disposition": `${inline ? "inline" : "attachment"}; filename="${encodeURIComponent(f.name)}"`,
            "cache-control": "private, max-age=86400",
            "x-content-type-options": "nosniff",
          },
        });
      },
    })
    .add({
      method: "get",
      path: "/api/v1/circles/:id/wall",
      summary: "What the circle has said to each other, newest first",
      guard: "session",
      errors: ["NOT_FOUND"],
      handle: async (c) => c.json({ posts: await group.wall(uuidParam(c, "id"), c.get("user").id) }),
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/wall",
      summary: "Write on the circle's wall. Everyone in the circle sees it",
      guard: "session",
      body: WallPost,
      errors: ["NOT_FOUND", "RATE_LIMITED"],
      handle: async (c, b) => {
        await rate.check(`wall:${c.get("user").id}`, 30, 3600);
        await group.post(uuidParam(c, "id"), c.get("user"), b.body, b.fileId);
        return c.json(ok, 201);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/wall/:postId/remove",
      summary: "Take a post down: your own, or any if you run the circle",
      guard: "session",
      errors: ["NOT_FOUND", "NOT_OWNER"],
      handle: async (c) => {
        await group.removePost(uuidParam(c, "id"), c.get("user").id, uuidParam(c, "postId"));
        return c.json(ok);
      },
    })
    .add({
      method: "post",
      path: "/api/v1/circles/:id/nudge",
      summary: "Remind a member who hasn't paid. Once per cycle, within 3 days of the due date",
      guard: "session",
      body: Nudge,
      errors: [
        "NOT_FOUND",
        "NOT_A_MEMBER",
        "CYCLE_CLOSED",
        "ALREADY_DONE",
        "TOO_EARLY",
        "ALREADY_REMINDED",
        "RATE_LIMITED",
      ],
      handle: async (c, b) => {
        await rate.check(`nudge:${c.get("user").id}`, 60, 3600);
        await group.nudge(uuidParam(c, "id"), c.get("user"), b.userId);
        return c.json(ok, 201);
      },
    });
}
