import type { MeDto } from "@ajo/shared";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { ApiError, api, demoOnly, isDemo, setCsrfToken, whenSignedOut } from "./api";
import { applyAccountLanguage, type Lang } from "./lang";
import { clearSignedOutHere, markSignedOutHere, signedOutHere } from "./quick-unlock";
import { forgetAnswers } from "./use-query";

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
// Every open tab of Ajo hears when one of them signs out (or finds the session ended), and signs out too.
// Signing in is heard the same way, so a second tab doesn't stay on the sign-in page.
const tabs = (() => {
  try {
    return typeof BroadcastChannel === "undefined" || isDemo ? null : new BroadcastChannel("ajo-session");
  } catch {
    return null;
  }
})();
const tellOtherTabs = (what: "signed-out" | "signed-in") => {
  try {
    tabs?.postMessage(what);
  } catch {
    // a closed channel: the other tabs find out at their next request
  }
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
      clearSignedOutHere();
      setUnreachable(false);
      if (!isDemo) {
        if (!looksSignedIn()) tellOtherTabs("signed-in");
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

  // what this tab forgets when the session ends, however it ends
  const endHere = useCallback(() => {
    clearOfflineCopy();
    forgetAnswers();
    setCsrfToken("");
    setMe(null);
    remember(false);
  }, []);

  const signOut = useCallback(async () => {
    await api.post("/auth/signout").catch(() => {});
    markSignedOutHere();
    endHere();
    tellOtherTabs("signed-out");
  }, [endHere]);

  useEffect(() => {
    if (!tabs) return;
    const heard = (e: MessageEvent) => {
      if (e.data === "signed-out") {
        markSignedOutHere();
        endHere();
      }
      if (e.data === "signed-in") void refresh();
    };
    tabs.addEventListener("message", heard);
    return () => tabs.removeEventListener("message", heard);
  }, [endHere, refresh]);

  useEffect(() => {
    whenSignedOut(() => {
      endHere();
      tellOtherTabs("signed-out");
    });
    // a first-time visitor to the website has no session to ask about, so nothing is asked
    const front = ["/", "/signin", "/signup", "/forgot", "/start"].includes(window.location.pathname);
    const nobodyHere = (demoOnly && !isDemo) || (front && !looksSignedIn());
    if (nobodyHere) setChecking(false);
    else void refresh();
  }, [refresh, endHere]);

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
  // signed out on purpose: the start page, never a sign-in (or PIN) screen that would let the same person straight back in
  if (!me && signedOutHere()) return <Navigate to="/" replace />;
  if (!me) return <Navigate to={`/signin?next=${encodeURIComponent(pathname + search)}`} replace />;
  return <>{children}</>;
}
