import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "./api";

export type Query<T> = { data: T | null; error: ApiError | null; loading: boolean; reload: () => Promise<void> };

/** One GET, with loading and error states. A newer path or reload wins over an older answer. */
export function useQuery<T>(path: string | null): Query<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (path === null) return;
    const mine = ++latest.current;
    setLoading(true);
    try {
      const answer = await api.get<T>(path);
      if (mine !== latest.current) return;
      setData(answer);
      setError(null);
    } catch (e) {
      if (mine !== latest.current) return;
      setError(e instanceof ApiError ? e : new ApiError(0, "INTERNAL", "Something went wrong"));
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load };
}
