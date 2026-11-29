import { randomBytes } from "node:crypto";
import type { KeyValue } from "./ports.js";

/**
 * Live rooms: one per circle. A room never carries what was written, only that something changed, so each phone
 * fetches it through the normal, checked API. A private message to the owner can't leak to the rest of the circle.
 */
export type LiveEvent =
  | { kind: "wall"; post?: unknown }
  | { kind: "messages"; message?: unknown }
  | { kind: "read"; by: string };
/** What a room sends to phones: a change, who is here, or who is typing. */
export type LiveSignal =
  | LiveEvent
  | { kind: "presence"; online: string[] }
  | { kind: "typing"; userId: string; to?: string };

export interface LiveRooms {
  /** Tell the room something changed. `to` limits it to those people (a private message); empty means everyone. */
  publish(circleId: string, event: LiveEvent, to?: string[]): Promise<void>;
}

/** No live rooms: phones still catch up when they come back to the page. */
export class NoLive implements LiveRooms {
  async publish() {}
}

/** Whoever opens a room: proved by the session when the pass was made, so the socket itself needs no cookie. */
export type LiveGuest = { circleId: string; userId: string };

const PASS_SECONDS = 60;

/** A one-time pass to open the circle's room. Made by a signed-in, checked request; good for one minute, once. */
export async function makeLivePass(kv: KeyValue, guest: LiveGuest) {
  const pass = randomBytes(24).toString("base64url");
  await kv.set(`live:${pass}`, JSON.stringify(guest), PASS_SECONDS);
  return pass;
}

/** Spends the pass. Null when it is unknown, used or old. */
export async function useLivePass(kv: KeyValue, pass: string | null): Promise<LiveGuest | null> {
  if (!pass || !/^[\w-]{20,64}$/.test(pass)) return null;
  const raw = await kv.get(`live:${pass}`);
  if (!raw) return null;
  await kv.del(`live:${pass}`);
  try {
    const g = JSON.parse(raw) as LiveGuest;
    return typeof g.circleId === "string" && typeof g.userId === "string" ? g : null;
  } catch {
    return null;
  }
}

/**
 * The one thing a phone may send into a room: "I'm typing", to everyone or to one person (a private chat).
 * Null for anything else, which is ignored.
 */
export const readTyping = (raw: unknown): { to?: string } | null => {
  try {
    const m = JSON.parse(String(raw)) as { kind?: string; to?: unknown };
    if (m.kind !== "typing") return null;
    return typeof m.to === "string" && /^[\w-]{1,64}$/.test(m.to) ? { to: m.to } : {};
  } catch {
    return null;
  }
};
