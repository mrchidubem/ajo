import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { type WebSocket, WebSocketServer } from "ws";
import { type LiveEvent, type LiveRooms, type LiveSignal, readTyping, useLivePass } from "./live.js";
import type { KeyValue } from "./ports.js";

type Guest = { ws: WebSocket; userId: string };

/**
 * The Node door's live rooms, in this process. One API process holds the sockets; with several, put the
 * Node API behind sticky sessions or run the rooms on Workers. The pass check is the same as on Workers.
 */
export class NodeLive implements LiveRooms {
  private readonly rooms = new Map<string, Set<Guest>>();
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });

  async publish(circleId: string, event: LiveEvent, to: string[] = []) {
    this.send(circleId, event, (g) => !to.length || to.includes(g.userId));
  }

  /** Answers upgrades on /api/v1/live with a valid pass; every other upgrade is closed. */
  attach(server: Server, kv: KeyValue) {
    server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(req.url ?? "/", "http://local");
      if (url.pathname !== "/api/v1/live") return socket.destroy();
      void useLivePass(kv, url.searchParams.get("pass")).then((guest) => {
        if (!guest) {
          socket.write("HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n");
          return socket.destroy();
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => this.join(guest.circleId, { ws, userId: guest.userId }));
      });
    });
  }

  private join(circleId: string, g: Guest) {
    const room = this.rooms.get(circleId) ?? new Set<Guest>();
    this.rooms.set(circleId, room);
    room.add(g);
    this.presence(circleId);
    g.ws.on("message", (raw) => {
      const typing = readTyping(raw);
      if (typing)
        this.send(circleId, { kind: "typing", userId: g.userId, ...typing }, (o) =>
          typing.to ? o.userId === typing.to : o.userId !== g.userId,
        );
    });
    g.ws.on("close", () => {
      room.delete(g);
      if (!room.size) this.rooms.delete(circleId);
      else this.presence(circleId);
    });
  }

  private presence(circleId: string) {
    const room = this.rooms.get(circleId);
    if (room) this.send(circleId, { kind: "presence", online: [...new Set([...room].map((g) => g.userId))] });
  }

  private send(circleId: string, signal: LiveSignal, who: (g: Guest) => boolean = () => true) {
    const text = JSON.stringify(signal);
    for (const g of this.rooms.get(circleId) ?? []) if (who(g) && g.ws.readyState === g.ws.OPEN) g.ws.send(text);
  }
}
