import { useCallback, useEffect, useRef, useState } from "react";
import { FRESH } from "./activity";
import { ApiError, api } from "./api";
import { busy } from "./busy";

export type Query<T> = {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload: () => Promise<void>;
  /** Changes what is on screen at once (a message that just arrived), without asking the server again. */
  update: (fn: (d: T) => T) => void;
};

// First loads of the same path at the same moment share one request: the shell and the home screen both
// read /me/home, and each Worker request opens its own database connection.
// A reload never joins one: it follows a change, so it must ask again.
const inFlight = new Map<string, Promise<unknown>>();
const shared = <T>(path: string): Promise<T> => {
  let pending = inFlight.get(path);
  if (!pending) {
    pending = api.get<T>(path).finally(() => inFlight.delete(path));
    inFlight.set(path, pending);
  }
  return pending as Promise<T>;
};

// The last answer for each path, kept in memory only (never on disk) for this tab. Going back to a screen
// shows it at once while a fresh answer is fetched behind it. Signing out empties it.
const lastAnswer = new Map<string, unknown>();
export const forgetAnswers = () => lastAnswer.clear();

// Coming back to the app after this long asks again, so a balance never sits out of date.
const STALE_AFTER_MS = 30_000;

const remembered = <T>(path: string | null) => (path ? ((lastAnswer.get(path) as T | undefined) ?? null) : null);

/** One GET, with loading and error states. A newer path or reload wins over an older answer. */
export function useQuery<T>(path: string | null): Query<T> {
  const [data, setData] = useState<T | null>(() => remembered<T>(path));
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const latest = useRef(0);
  const askedAt = useRef(0);
  const [shownPath, setShownPath] = useState(path);

  // a new path shows its own last answer (or nothing), never the previous path's
  if (shownPath !== path) {
    setShownPath(path);
    setData(remembered<T>(path));
    setError(null);
  }

  const fetchInto = useCallback(
    async (first: boolean) => {
      if (path === null) return;
      const mine = ++latest.current;
      askedAt.current = Date.now();
      setLoading(true);
      busy.start();
      try {
        const answer = first ? await shared<T>(path) : await api.get<T>(path);
        if (mine !== latest.current) return;
        lastAnswer.set(path, answer);
        setData(answer);
        setError(null);
      } catch (e) {
        if (mine !== latest.current) return;
        // a quiet refresh that fails keeps the answer already on screen
        setError(e instanceof ApiError ? e : new ApiError(0, "INTERNAL", "Something went wrong"));
      } finally {
        busy.done();
        if (mine === latest.current) setLoading(false);
      }
    },
    [path],
  );
  const reload = useCallback(() => fetchInto(false), [fetchInto]);

  useEffect(() => {
    void fetchInto(true);
  }, [fetchInto]);

  // someone joined, paid or left: what is on screen updates without a reload
  useEffect(() => {
    const again = () => void fetchInto(false);
    window.addEventListener(FRESH, again);
    return () => window.removeEventListener(FRESH, again);
  }, [fetchInto]);

  // back in the app after a while, or back online: ask again quietly
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible" && Date.now() - askedAt.current > STALE_AFTER_MS) {
        void fetchInto(false);
      }
    };
    const online = () => void fetchInto(false);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", online);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", online);
    };
  }, [fetchInto]);

  const update = useCallback(
    (fn: (d: T) => T) =>
      setData((d) => {
        if (d === null) return d;
        const next = fn(d);
        if (path) lastAnswer.set(path, next);
        return next;
      }),
    [path],
  );

  return { data, error, loading, reload, update };
}
