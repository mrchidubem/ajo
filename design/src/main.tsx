import { StrictMode, useEffect, useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { Forgot, Join, Landing, SignIn, SignUp, Verify } from "./public";
import { Activity, Admin, CircleDetail, Circles, Home, NewCircle, Payments, Settings, States } from "./screens";
import { Shell } from "./shell";
import { Icon } from "./ui";
import "./index.css";

const inShell = (el: ReactElement) => <Shell>{el}</Shell>;

// The tour: every screen in the product, one click away. Part of the design review, not the product.
const screens = [
  ["Website", "/"], ["Sign in", "/signin"], ["Sign up", "/signup"], ["Email code", "/verify"], ["Forgot password", "/forgot"], ["Invite", "/join"],
  ["Home", "/home"], ["Circles", "/circles"], ["New circle", "/circles/new"], ["Circle: press Pay here", "/circles/office"], ["Forming circle", "/circles/forming"],
  ["Payments and receipts", "/payments"], ["Activity", "/activity"], ["Settings", "/settings"], ["Admin", "/admin"], ["Error and empty states", "/states"],
];
function Tour() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="fixed right-3 bottom-[84px] z-[60] md:right-5 md:bottom-5">
      {open && (
        <nav aria-label="All screens" className="rise mb-2 max-h-[70svh] w-[240px] overflow-y-auto rounded-xl border border-line bg-card p-1.5 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.4)]">
          {screens.map(([n, to]) => (<Link key={to} to={to!} className={`block rounded-lg px-3 py-2 text-[13.5px] hover:bg-sunk ${pathname === to ? "bg-sunk font-medium" : ""}`}>{n}</Link>))}
        </nav>
      )}
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-auto flex min-h-10 items-center gap-2 rounded-full bg-ink px-4 text-[13px] font-medium text-white shadow-[0_10px_30px_-10px_rgb(0_0_0/0.6)]"><Icon name={open ? "x" : "list"} size={15} />All screens</button>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/signin" element={<SignIn />} />
        <Route path="/signup" element={<SignUp />} />
        <Route path="/verify" element={<Verify />} />
        <Route path="/forgot" element={<Forgot />} />
        <Route path="/join" element={<Join />} />
        <Route path="/home" element={inShell(<Home />)} />
        <Route path="/circles" element={inShell(<Circles />)} />
        <Route path="/circles/new" element={inShell(<NewCircle />)} />
        <Route path="/circles/:id" element={inShell(<CircleDetail />)} />
        <Route path="/payments" element={inShell(<Payments />)} />
        <Route path="/activity" element={inShell(<Activity />)} />
        <Route path="/settings" element={inShell(<Settings />)} />
        <Route path="/admin" element={inShell(<Admin />)} />
        <Route path="/states" element={inShell(<States />)} />
      </Routes>
      <Tour />
    </BrowserRouter>
  </StrictMode>,
);
