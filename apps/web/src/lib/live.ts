import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageDto, WallPostDto } from "@ajo/shared";
import { API_BASE, api, isDemo } from "./api";

/** What a circle's live room says: what was just written (or that something changed), who read, who's typing. */
export type LiveSignal =
  | { kind: "wall"; post?: WallPostDto }
  | { kind: "messages"; message?: MessageDto }
  | { kind: "read"; by: string }
  | { kind: "presence"; online: string[] }
  | { kind: "typing"; userId: string; to?: string };

const MAX_WAIT_MS = 30_000;

/** The room's address: same origin as the API, over wss when the page is https. */
function roomUrl(pass: string) {
  const base = new URL(API_BASE, window.location.href);
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
  base.pathname = `${base.pathname.replace(/\/$/, "")}/live`;
  base.search = `?pass=${encodeURIComponent(pass)}`;
  return base.toString();
}

/**
 * Keeps one live connection to a circle's room while the page is open. It reconnects on its own (waiting a
 * little longer each time), and every (re)connect asks for a catch-up, so nothing said while away is missed.
 */
export function useCircleLive(circleId: string, onSignal: (s: LiveSignal) => void) {
  const [state, setState] = useState<"connecting" | "live" | "off">(isDemo ? "live" : "connecting");
  const [online, setOnline] = useState<string[]>([]);
  const socket = useRef<WebSocket | null>(null);
  const handler = useRef(onSignal);
  handler.current = onSignal;

  useEffect(() => {
    if (isDemo || !circleId) return;
    let stopped = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const retry = () => {
      if (stopped) return;
      setState("off");
      timer = setTimeout(() => void open(), Math.min(MAX_WAIT_MS, 1000 * 2 ** tries++));
    };
    const open = async () => {
      if (stopped || (socket.current && socket.current.readyState <= WebSocket.OPEN)) return;
      setState("connecting");
      try {
        const { pass } = await api.post<{ pass: string }>(`/circles/${circleId}/live`, {});
        if (stopped) return;
        const ws = new WebSocket(roomUrl(pass));
        socket.current = ws;
        ws.onopen = () => {
          tries = 0;
          setState("live");
          // whatever was said while we were away
          handler.current({ kind: "wall" });
          handler.current({ kind: "messages" });
        };
        ws.onmessage = (e) => {
          try {
            const s = JSON.parse(String(e.data)) as LiveSignal;
            if (s.kind === "presence") setOnline(s.online);
            handler.current(s);
          } catch {}
        };
        ws.onclose = () => {
          if (socket.current === ws) socket.current = null;
          retry();
        };
      } catch {
        retry();
      }
    };
    // a phone that slept or lost signal reconnects as soon as it's back
    const wake = () => {
      if (document.visibilityState !== "visible") return;
      if (socket.current && socket.current.readyState <= WebSocket.OPEN) return;
      clearTimeout(timer);
      tries = 0;
      void open();
    };
    void open();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      socket.current?.close();
      socket.current = null;
    };
  }, [circleId]);

  /** "I'm typing", to the circle or to one person, at most every 2.5 seconds. */
  const last = useRef(0);
  const typing = useCallback((to?: string) => {
    const now = Date.now();
    if (now - last.current < 2500) return;
    last.current = now;
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ kind: "typing", to }));
  }, []);

  return { state, online, typing };
}
