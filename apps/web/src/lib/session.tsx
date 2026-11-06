import type { MeDto } from "@ajo/shared";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { ApiError, api, demoOnly, isDemo, setCsrfToken, whenSignedOut } from "./api";
import { applyAccountLanguage, type Lang } from "./lang";

type Session = {
  me: MeDto["user"] | null;
  /** True until we know whether someone is signed in. */
  checking: boolean;
  /** The server couldn't be reached: not the same as being signed out. */
  unreachable: boolean;
  refresh: () => Promise<MeDto["user"] | null>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<Session | null>(null);

// A hint only, to avoid flashing the website at someone signed in. The server still decides.
const HINT = "ajo-signed-in";
const remember = (on: boolean) => {
  try {
    if (on) localStorage.setItem(HINT, "1");
    else localStorage.removeItem(HINT);
  } catch {
    // no storage: at worst the website flashes first
  }
};
const clearOfflineCopy = () => {
  void navigator.serviceWorker?.ready.then((r) => r.active?.postMessage("clear-data")).catch(() => {});
};
// back from signing in somewhere else, with only this to say so
if (new URLSearchParams(window.location.search).has("signed-in")) {
  remember(true);
  window.history.replaceState(null, "", window.location.pathname);
}
export const looksSignedIn = () => {
  try {
    return localStorage.getItem(HINT) === "1";
  } catch {
    return false;
  }
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeDto["user"] | null>(null);
  const [checking, setChecking] = useState(true);
  const [unreachable, setUnreachable] = useState(false);

  const refresh = useCallback(async () => {
    // a language tapped while this was in flight wins over the account's older answer
    const askedAt = performance.now();
    try {
      const answer = await api.get<MeDto>("/users/me");
      setCsrfToken(answer.csrfToken);
      setMe(answer.user);
      setUnreachable(false);
      if (!isDemo) {
        remember(true);
        applyAccountLanguage(answer.user.language as Lang, askedAt);
      }
      return answer.user;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setMe(null);
        setUnreachable(false);
        remember(false);
      } else {
        setUnreachable(true);
      }
      return null;
    } finally {
      setChecking(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    await api.post("/auth/signout").catch(() => {});
    clearOfflineCopy();
    setCsrfToken("");
    setMe(null);
    remember(false);
  }, []);

  useEffect(() => {
    whenSignedOut(() => {
      clearOfflineCopy();
      setCsrfToken("");
      setMe(null);
      remember(false);
    });
    // a first-time visitor to the website has no session to ask about, so nothing is asked
    const nobodyHere = (demoOnly && !isDemo) || (window.location.pathname === "/" && !looksSignedIn());
    if (nobodyHere) setChecking(false);
    else void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ me, checking, unreachable, refresh, signOut }),
    [me, checking, unreachable, refresh, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}
/** The signed-in person, on a screen behind RequireSession. */
export function useMe() {
  const { me } = useSession();
  if (!me) throw new Error("useMe needs a signed-in user");
  return me;
}

/** Only a path inside this app may be returned to: never another site. */
export const safeNext = (next: string | null) =>
  next?.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/";

export function RequireSession({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const { me, checking, unreachable } = useSession();
  const { pathname, search } = useLocation();
  if (checking || (unreachable && !me)) return <>{fallback}</>;
  if (!me) return <Navigate to={`/signin?next=${encodeURIComponent(pathname + search)}`} replace />;
  return <>{children}</>;
}
