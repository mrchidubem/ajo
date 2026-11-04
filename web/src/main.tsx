import { createContext, StrictMode, useContext, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api, clearCsrf, fetchMe, type Me } from "./api";
import { Landing, SignIn, SignUp } from "./auth";
import { CirclePage, Statement } from "./circle";
import { Dashboard, Join, NewCircle, Settings } from "./pages";
import { Alert, Button, Logo, Skeleton, TestMode } from "./ui";
import "./index.css";

type Auth = { me: Me | null; refresh: () => Promise<void> };
const AuthCtx = createContext<Auth>({ me: null, refresh: async () => {} });
export const useAuth = () => useContext(AuthCtx);

function Shell({ children }: { children: ReactNode }) {
  const { me, refresh } = useAuth();
  const nav = useNavigate();
  const out = async () => {
    await api("/auth/signout", { method: "POST" }).catch(() => {});
    clearCsrf();
    await refresh();
    nav("/");
  };
  return (
    <div className="min-h-svh bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-ink focus:px-3 focus:py-2 focus:text-white">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between gap-3 px-4 md:px-6">
          <Link to="/circles" aria-label="Ajo home"><Logo /></Link>
          <div className="flex items-center gap-2 md:gap-3">
            <TestMode />
            {me && (
              <>
                <NavLink to="/settings" className="hidden rounded-full px-3 py-2 text-[14px] text-ink-2 hover:bg-tile sm:block">{me.name}</NavLink>
                <NavLink to="/settings" aria-label="Settings" className="grid size-10 place-items-center rounded-full text-ink-2 hover:bg-tile sm:hidden">
                  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" strokeLinecap="round" /></svg>
                </NavLink>
                <button onClick={out} className="hidden min-h-10 rounded-full px-3 text-[14px] text-ink-2 hover:bg-tile sm:block">Sign out</button>
              </>
            )}
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-[1120px] px-4 pt-6 pb-16 md:px-6 md:pt-10">{children}</main>
    </div>
  );
}

function Private({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const loc = useLocation();
  if (!me) return <Navigate to={`/signin?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <Shell>{children}</Shell>;
}

function App() {
  const [state, setState] = useState<{ me: Me | null; ready: boolean; failed?: boolean }>({ me: null, ready: false });
  const refresh = async () => {
    try {
      setState({ me: await fetchMe(), ready: true });
    } catch {
      setState({ me: null, ready: true, failed: true });
    }
  };
  useEffect(() => {
    void refresh();
  }, []);
  if (!state.ready) return <div className="mx-auto max-w-[1120px] p-6"><Skeleton className="h-10 w-28" /></div>;
  if (state.failed)
    return (
      <div className="mx-auto grid min-h-svh max-w-md content-center gap-4 p-6">
        <Logo />
        <Alert>We could not reach Ajo. Check your connection and try again.</Alert>
        <Button onClick={() => void refresh()}>Try again</Button>
      </div>
    );
  return (
    <AuthCtx.Provider value={{ me: state.me, refresh }}>
      <Routes>
        <Route path="/" element={state.me ? <Navigate to="/circles" replace /> : <Landing />} />
        <Route path="/signup" element={<SignUp />} />
        <Route path="/signin" element={<SignIn />} />
        <Route path="/circles" element={<Private><Dashboard /></Private>} />
        <Route path="/circles/new" element={<Private><NewCircle /></Private>} />
        <Route path="/circles/:id" element={<Private><CirclePage /></Private>} />
        <Route path="/circles/:id/statement" element={<Private><Statement /></Private>} />
        <Route path="/join/:token" element={<Private><Join /></Private>} />
        <Route path="/settings" element={<Private><Settings /></Private>} />
        <Route path="*" element={<div className="grid min-h-svh place-items-center p-6 text-center"><div><h1 className="text-[32px]">Page not found</h1><Link to="/" className="mt-3 inline-block text-brand underline">Back to Ajo</Link></div></div>} />
      </Routes>
    </AuthCtx.Provider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
