import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { me } from "./data";

export const Brand = ({ light }: { light?: boolean }) => <span className={`display text-[26px] tracking-[-0.05em] ${light ? "text-white" : ""}`}>ajo<span className="text-hot">.</span></span>;

const nav = [
  { to: "/home", label: "Home" },
  { to: "/circles", label: "Circles" },
  { to: "/calendar", label: "Coming up" },
  { to: "/payments", label: "Payments" },
  { to: "/activity", label: "Activity" },
];

export function Shell({ children }: { children: ReactNode }) {
  const link = ({ isActive }: { isActive: boolean }) => `flex h-16 items-center border-b-[3px] text-[15px] font-semibold [font-stretch:112%] transition-colors ${isActive ? "border-ink" : "border-transparent text-ink-2 hover:text-hot"}`;
  return (
    <div className="min-h-svh bg-white pb-[calc(60px+env(safe-area-inset-bottom))] md:pb-0">
      <header className="sticky top-0 z-30 border-b-2 border-ink bg-white">
        <div className="mx-auto flex h-16 max-w-[1320px] items-center gap-8 px-4 md:px-10">
          <Link to="/home" aria-label="Ajo home"><Brand /></Link>
          <nav aria-label="Main" className="hidden items-center gap-7 md:flex">{nav.map((n) => <NavLink key={n.to} to={n.to} className={link}>{n.label}</NavLink>)}</nav>
          <div className="ml-auto flex items-center gap-4 text-[14px]">
            <span className="tiny-caps hidden text-warn lg:inline">Test mode</span>
            <Link to="/activity" className="tiny-caps font-bold text-hot">1 needs you</Link>
            <NavLink to="/help" className="hidden font-medium hover:text-hot md:inline">Help</NavLink>
            <NavLink to="/admin" className="hidden font-medium hover:text-hot md:inline">Admin</NavLink>
            <NavLink to="/settings" className="hidden font-medium hover:text-hot md:inline">{me.name}</NavLink>
          </div>
        </div>
      </header>
      <main id="main" className="px-4 pt-7 pb-14 md:px-10 md:pt-12 md:pb-24">{children}</main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t-2 border-ink bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {[nav[0]!, nav[1]!, nav[3]!, { to: "/settings", label: "Settings" }].map((n) => (<NavLink key={n.to} to={n.to} className={({ isActive }) => `flex min-h-[58px] items-center justify-center text-[13.5px] font-semibold [font-stretch:110%] ${isActive ? "bg-ink text-white" : "text-ink"}`}>{n.label}</NavLink>))}
      </nav>
    </div>
  );
}
