import type { LiveEvent, LiveRooms } from "./live.js";

/** Cloudflare's Durable Object namespace, as far as the live rooms use it. */
export type RoomNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: string | Request, init?: RequestInit): Promise<Response> };
};

/** Tells a circle's room (one Durable Object per circle) that something changed; the room fans it out. */
export class CloudflareLive implements LiveRooms {
  constructor(private readonly rooms: RoomNamespace) {}
  async publish(circleId: string, event: LiveEvent, to: string[] = []) {
    const room = this.rooms.get(this.rooms.idFromName(circleId));
    await room.fetch("https://room/publish", { method: "POST", body: JSON.stringify({ event, to }) });
  }
}
