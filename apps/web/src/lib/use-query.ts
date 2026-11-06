import { useCallback, useEffect, useRef, useState } from "react";
import { FRESH } from "./activity";
import { ApiError, api } from "./api";

export type Query<T> = { data: T | null; error: ApiError | null; loading: boolean; reload: () => Promise<void> };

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

/** One GET, with loading and error states. A newer path or reload wins over an older answer. */
export function useQuery<T>(path: string | null): Query<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const latest = useRef(0);

  const fetchInto = useCallback(
    async (first: boolean) => {
      if (path === null) return;
      const mine = ++latest.current;
      setLoading(true);
      try {
        const answer = first ? await shared<T>(path) : await api.get<T>(path);
        if (mine !== latest.current) return;
        setData(answer);
        setError(null);
      } catch (e) {
        if (mine !== latest.current) return;
        setError(e instanceof ApiError ? e : new ApiError(0, "INTERNAL", "Something went wrong"));
      } finally {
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

  return { data, error, loading, reload };
}
