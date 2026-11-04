import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { me } from "./data";
import { Avatar, Icon, Ring } from "./ui";

export const Mark = ({ size = 24 }: { size?: number }) => <Ring size={size} weight={size * 0.26} segs={["paid", "paid", "paid", "paid", "paid"]} label="" />;
export const Brand = () => <span className="inline-flex items-center gap-2 text-[18px] font-semibold tracking-[-0.03em]"><Mark /> Ajo</span>;

const nav = [
  { to: "/home", icon: "home", label: "Home" },
  { to: "/circles", icon: "ring", label: "Circles" },
  { to: "/payments", icon: "card", label: "Payments" },
  { to: "/activity", icon: "bell", label: "Activity", badge: 1 },
];
const navItem = "flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-[14px] transition-colors";
const active = ({ isActive }: { isActive: boolean }) => `${navItem} ${isActive ? "bg-sunk font-medium text-ink" : "text-ink-2 hover:bg-sunk"}`;

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-page md:grid md:grid-cols-[232px_minmax(0,1fr)]">
      <aside className="hidden flex-col border-r border-line bg-card p-3 md:sticky md:top-0 md:flex md:h-svh">
        <Link to="/home" className="px-2.5 py-2" aria-label="Ajo home"><Brand /></Link>
        <nav aria-label="Main" className="mt-3 grid gap-0.5">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} className={active}>
              <Icon name={n.icon} /><span className="flex-1">{n.label}</span>
              {n.badge && <span className="grid size-5 place-items-center rounded-full bg-hot text-[11px] font-medium text-white">{n.badge}</span>}
            </NavLink>
          ))}
        </nav>
        <p className="mt-6 px-2.5 text-[11.5px] font-medium tracking-wide text-muted uppercase">Workspace</p>
        <nav aria-label="Workspace" className="mt-1 grid gap-0.5">
          <NavLink to="/settings" className={active}><Icon name="gear" /> Settings</NavLink>
          <NavLink to="/admin" className={active}><Icon name="shield" /> Admin</NavLink>
        </nav>
        <div className="mt-auto rounded-lg border border-warn-tint bg-warn-tint px-3 py-2 text-[12.5px] leading-snug text-warn"><b className="font-medium">Test mode.</b> No real money moves.</div>
        <Link to="/settings" className="mt-2 flex items-center gap-2.5 rounded-lg p-2 hover:bg-sunk">
          <Avatar name={me.name} /><span className="min-w-0"><span className="block truncate text-[13px] font-medium">{me.name}</span><span className="block truncate text-[12px] text-muted">{me.email}</span></span>
        </Link>
      </aside>

      <div className="min-w-0 pb-[calc(72px+env(safe-area-inset-bottom))] md:pb-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-page/90 px-4 backdrop-blur-xl md:px-8">
          <Link to="/home" aria-label="Ajo home" className="md:hidden"><Mark /></Link>
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-card px-2.5 text-muted md:max-w-[380px]">
            <Icon name="search" size={16} />
            <span className="sr-only">Search</span>
            <input placeholder="Search circles, people, references" className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-muted" />
          </label>
          <span className="hidden flex-1 md:block" />
          <Link to="/activity" aria-label="Activity, 1 needs you" className="relative grid size-10 place-items-center rounded-lg text-ink-2 hover:bg-sunk"><Icon name="bell" /><span className="absolute top-2 right-2 size-2 rounded-full bg-hot" /></Link>
        </header>
        <main id="main" className="px-4 py-5 md:px-8 md:py-8">{children}</main>
      </div>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        {[...nav.slice(0, 3), { to: "/settings", icon: "gear", label: "Settings" }].map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => `flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-[11.5px] ${isActive ? "font-medium text-ink" : "text-muted"}`}><Icon name={n.icon} size={21} />{n.label}</NavLink>
        ))}
      </nav>
    </div>
  );
}
