import { Component, type ComponentType, lazy, type ReactElement, type ReactNode, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { inPreview, isDemo } from "./lib/api";
import displayFont from "@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?url";
import { languageReady } from "./lib/lang";
import { applyLowData } from "./lib/low-data";
import { InkFilter, Loading } from "./ui";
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
const Welcome = page(account, "Welcome");
const Forgot = page(auth, "Forgot");
const ResetPassword = page(auth, "ResetPassword");
const SignIn = page(auth, "SignIn");
const SignUp = page(auth, "SignUp");
const VerifySignup = page(auth, "VerifySignup");
const CircleDetail = page(circle, "CircleDetail");
const Circles = page(circle, "Circles");
const Invite = page(circle, "Invite");
const NewCircle = page(circle, "NewCircle");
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
const Goals = page(tools, "Goals");
const ReceiptCheck = page(tools, "ReceiptCheck");
const SharedRecord = page(tools, "SharedRecord");
const Status = page(tools, "Status");

import { Shell } from "./ui/shell";
import "./index.css";

const signedIn = (screen: ReactElement) => (
  <RequireSession fallback={<CheckingSession />}>
    <Shell>{screen}</Shell>
  </RequireSession>
);
const alone = (screen: ReactElement) => <RequireSession fallback={<CheckingSession />}>{screen}</RequireSession>;

function CheckingSession() {
  const { unreachable } = useSession();
  return (
    <main className="p-6 md:p-12">
      <Loading />
      {unreachable && (
        <p className="mx-auto mt-3 max-w-[1240px] text-[15px] text-muted">
          We can't reach Ajo right now. Check your connection, then refresh.
        </p>
      )}
    </main>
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
      <main className="mx-auto max-w-[640px] p-6 md:p-12">
        <h1 className="display text-[38px]">This page didn't load.</h1>
        <p className="mt-3 text-[16px] text-ink-2">Your circles are safe. Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 min-h-12 bg-ink px-5 font-semibold text-[15px] text-white"
        >
          Try again
        </button>
      </main>
    );
  }
}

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
  return <Landing />;
}

applyLowData();
// the headline font, fetched first: without it the biggest words on the page jump when it arrives
const font = document.createElement("link");
font.rel = "preload";
font.as = "font";
font.type = "font/woff2";
font.crossOrigin = "anonymous";
font.href = displayFont;
document.head.append(font);
// the offline copy is for real accounts on the real site: never the demo, the preview frames, or a laptop's dev server
if (import.meta.env.PROD && !isDemo && !inPreview && "serviceWorker" in navigator) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

void languageReady().finally(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter basename={isDemo ? "/demo" : undefined}>
        <SessionProvider>
          <InkFilter />
          <ScreenFailed>
            <Suspense
              fallback={
                <main className="p-6 md:p-12">
                  <Loading />
                </main>
              }
            >
              <Routes>
                <Route path="/" element={<Root />} />
                <Route path="/signin" element={<SignIn />} />
                <Route path="/signup" element={<SignUp />} />
                <Route path="/signup/verify" element={<VerifySignup />} />
                <Route path="/forgot" element={<Forgot />} />
                <Route path="/reset" element={<ResetPassword />} />
                <Route path="/invites/:token" element={<Invite />} />
                <Route path="/r/:token" element={<ReceiptCheck />} />
                <Route path="/status" element={<Status />} />
                <Route path="/record/:token" element={<SharedRecord />} />
                <Route path="/welcome" element={alone(<Welcome />)} />
                <Route path="/circles" element={signedIn(<Circles />)} />
                <Route path="/circles/new" element={signedIn(<NewCircle />)} />
                <Route path="/circles/:id/paid" element={signedIn(<PaymentReturn />)} />
                <Route path="/circles/:id/:tab?" element={signedIn(<CircleDetail />)} />
                <Route path="/people/:circleId/:userId" element={signedIn(<Person />)} />
                <Route path="/calendar" element={signedIn(<Calendar />)} />
                <Route path="/goals" element={signedIn(<Goals />)} />
                <Route path="/payments" element={signedIn(<Payments />)} />
                <Route path="/activity" element={signedIn(<Activity />)} />
                <Route path="/settings" element={signedIn(<Settings />)} />
                <Route path="/help" element={signedIn(<Help />)} />
                <Route path="/admin" element={signedIn(<Admin />)} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ScreenFailed>
        </SessionProvider>
      </BrowserRouter>
    </StrictMode>,
  ),
);
