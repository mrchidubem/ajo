import { StrictMode, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { isDemo } from "./lib/api";
import { looksSignedIn, RequireSession, SessionProvider, useSession } from "./lib/session";
import { Settings, Welcome } from "./screens/account";
import { Forgot, ResetPassword, SignIn, SignUp, VerifySignup } from "./screens/auth";
import { CircleDetail, Circles, Invite, NewCircle, PaymentReturn, Person } from "./screens/circle";
import { Admin, Help } from "./screens/help-admin";
import { Activity, Calendar, Home, Payments } from "./screens/home";
import { Landing, NotFound } from "./screens/landing";
import { Goals, ReceiptCheck, SharedRecord } from "./screens/tools";
import { InkFilter, Loading } from "./ui";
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter basename={isDemo ? "/demo" : undefined}>
      <SessionProvider>
        <InkFilter />
        <Routes>
          <Route path="/" element={<Root />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/signup/verify" element={<VerifySignup />} />
          <Route path="/forgot" element={<Forgot />} />
          <Route path="/reset" element={<ResetPassword />} />
          <Route path="/invites/:token" element={<Invite />} />
          <Route path="/r/:token" element={<ReceiptCheck />} />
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
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
