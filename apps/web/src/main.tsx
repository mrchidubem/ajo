import { Component, type ComponentType, lazy, type ReactElement, type ReactNode, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { checksWithoutEval } from "@ajo/shared";
import { demoOnly, inPreview, isDemo } from "./lib/api";
import { languageReady } from "./lib/lang";
import "./lib/install";
import { applyLowData } from "./lib/low-data";
import { InkFilter } from "./ui";
import { BootSplash, Brand } from "./ui/brand";
import { ShellSkeleton } from "./ui/shell";
import { quickUnlockHint, signedOutHere } from "./lib/quick-unlock";
import { looksSignedIn, RequireSession, SessionProvider, useSession } from "./lib/session";
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const account = () => import("./screens/account");
const auth = () => import("./screens/auth");
const circle = () => import("./screens/circle");
const helpAdmin = () => import("./screens/help-admin");
const homeScreens = () => import("./screens/home");
const landing = () => import("./screens/landing");
const tools = () => import("./screens/tools");
const Settings = page(account, "Settings");
const Forgot = page(auth, "Forgot");
const ResetPassword = page(auth, "ResetPassword");
const SignIn = page(auth, "SignIn");
const SignUp = page(auth, "SignUp");
const VerifySignup = page(auth, "VerifySignup");
const CircleDetail = page(circle, "CircleDetail");
const Circles = page(circle, "Circles");
const Invite = page(circle, "Invite");
const NewCircle = page(circle, "NewCircle");
const StartCircle = page(circle, "StartCircle");
const PaymentReturn = page(circle, "PaymentReturn");
const Person = page(circle, "Person");
const Admin = page(helpAdmin, "Admin");
const Help = page(helpAdmin, "Help");
const Activity = page(homeScreens, "Activity");
const Calendar = page(homeScreens, "Calendar");
const Home = page(homeScreens, "Home");
const Payments = page(homeScreens, "Payments");
const Landing = page(landing, "Landing");
const NotFound = page(landing, "NotFound");
const Protection = page(landing, "Protection");
const Goals = page(tools, "Goals");
const ReceiptCheck = page(tools, "ReceiptCheck");
const SharedRecord = page(tools, "SharedRecord");
const Status = page(tools, "Status");

const Shell = lazy(() => import("./ui/shell").then((m) => ({ default: m.Shell })));
import "./index.css";

checksWithoutEval();

const signedIn = (screen: ReactElement) => (
  <RequireSession fallback={<CheckingSession />}>
    <Shell>{screen}</Shell>
  </RequireSession>
);

function CheckingSession() {
  const { unreachable } = useSession();
  return (
    <ShellSkeleton
      note={
        unreachable && (
          <p className="mx-auto mt-3 max-w-[1240px] text-[15px] text-muted">
            We can't reach Ajo right now. Check your connection, then refresh.
          </p>
        )
      }
    />
  );
}

/**
 * A screen that can't load, because the network dropped or a new version went up, gets a way out, never a spinner for ever.
 * Plain English on purpose: this has to work when everything else, the dictionaries included, may not have loaded.
 */
class ScreenFailed extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto max-w-[560px] p-6 md:p-12">
        <h1 className="display text-[26px] md:text-[30px]">This page didn't load.</h1>
        <p className="mt-2 text-[14.5px] text-ink-2">Your circles are safe. Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn-ink mt-4 min-h-9 rounded-[6px] bg-ink px-4 font-semibold text-[13.5px] text-white"
        >
          Try again
        </button>
      </main>
    );
  }
}

/** On the public demo, everything that would need a real account lands here. */
function NotOpenYet() {
  return (
    <main className="grid min-h-svh place-items-center bg-sunk p-6 text-ink">
      <div className="paper max-w-[540px] p-7 sm:p-9">
        <a href="/" aria-label="Ajo">
          <Brand />
        </a>
        <h1 className="display mt-5 text-[28px] md:text-[36px]">Real accounts aren't open yet.</h1>
        <p className="mt-2.5 max-w-[46ch] text-[14.5px] text-ink-2 leading-relaxed">
          This is a demo. Every screen works, with sample people and no real money. Accounts open when Ajo has a
          licensed payments partner.
        </p>
        <a
          href="/demo"
          className="mt-5 inline-flex min-h-[40px] items-center rounded-[6px] bg-hot px-5 font-semibold text-[14px] text-white transition-colors hover:bg-hot-2"
        >
          Try the live demo
        </a>
      </div>
    </main>
  );
}
const open = (screen: ReactElement) => (demoOnly && !isDemo ? <NotOpenYet /> : screen);

/** The website for visitors; your own page once you're signed in. */
function Root() {
  const { me, checking } = useSession();
  if (isDemo) return signedIn(<Home />);
  if (me)
    return (
      <Shell>
        <Home />
      </Shell>
    );
  if (checking && looksSignedIn()) return <CheckingSession />;
  if (!checking && quickUnlockHint() && !signedOutHere()) return <Navigate to="/signin" replace />;
  return ReadyLanding ? <ReadyLanding /> : <Landing />;
}

applyLowData();
// the service worker on every page of the real site, the demo too, so a phone installs Ajo as a full-screen app
// rather than a browser shortcut; never in preview frames or a laptop's dev server. It only saves account reads.
if (import.meta.env.PROD && !inPreview && "serviceWorker" in navigator) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

// public/theme.js has already painted the top of the website. Don't replace it until the real one is ready to go up.
let ReadyLanding: ComponentType | null = null;
const started = window as Window & { __firstHero?: number; __firstHeroWanted?: boolean; __appStarted?: boolean };
const ready = started.__firstHeroWanted
  ? landing().then((m) => {
      ReadyLanding = m.Landing;
    })
  : languageReady();

void ready.finally(() => {
  // from here on the page is the app's. If the first paint happened, carry its opening movement on from where it is
  started.__appStarted = true;
  if (started.__firstHero) {
    document.documentElement.style.setProperty("--elapsed", `${performance.now() - started.__firstHero}ms`);
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter basename={isDemo ? "/demo" : undefined}>
        <SessionProvider>
          <InkFilter />
          <ScreenFailed>
            <Suspense fallback={<BootSplash />}>
              <Routes>
                <Route path="/" element={<Root />} />
                <Route path="/signin" element={open(<SignIn />)} />
                <Route path="/signup" element={open(<SignUp />)} />
                <Route path="/signup/verify" element={open(<VerifySignup />)} />
                <Route path="/forgot" element={open(<Forgot />)} />
                <Route path="/reset" element={open(<ResetPassword />)} />
                <Route path="/invites/:token" element={open(<Invite />)} />
                <Route path="/r/:token" element={open(<ReceiptCheck />)} />
                <Route path="/status" element={open(<Status />)} />
                <Route path="/protection" element={<Protection />} />
                <Route path="/record/:token" element={open(<SharedRecord />)} />
                <Route path="/start" element={open(<StartCircle />)} />
                <Route path="/welcome" element={<Navigate to="/" replace />} />
                <Route path="/circles" element={open(signedIn(<Circles />))} />
                <Route path="/circles/new" element={open(signedIn(<NewCircle />))} />
                <Route path="/circles/:id/paid" element={open(signedIn(<PaymentReturn />))} />
                <Route path="/circles/:id/:tab?" element={open(signedIn(<CircleDetail />))} />
                <Route path="/people/:circleId/:userId" element={open(signedIn(<Person />))} />
                <Route path="/calendar" element={open(signedIn(<Calendar />))} />
                <Route path="/goals" element={open(signedIn(<Goals />))} />
                <Route path="/payments" element={open(signedIn(<Payments />))} />
                <Route path="/activity" element={open(signedIn(<Activity />))} />
                <Route path="/settings" element={open(signedIn(<Settings />))} />
                <Route path="/help" element={open(signedIn(<Help />))} />
                <Route path="/admin" element={open(signedIn(<Admin />))} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ScreenFailed>
        </SessionProvider>
      </BrowserRouter>
    </StrictMode>,
  );
});
