import type { HomeDto } from "@ajo/shared";
import { type ReactNode, useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { demoOnly, inPreview, isDemo } from "../lib/api";
import { useLang } from "../lib/lang";
import { useMe } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { Icon } from ".";
import { Brand } from "./brand";
import { Bell } from "./live";
import { Search } from "./search";

/** A quiet line that says you can't reach us, and goes when you're back. */
function OfflineLine() {
  const { t } = useLang();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  if (online) return null;
  return (
    <p role="status" className="tiny-caps bg-ink px-4 py-2 text-center text-white">
      {t("You're offline. Your circles are safe.")}
    </p>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  const { t } = useLang();
  const { pathname } = useLocation();
  const home = useQuery<HomeDto>("/me/home");
  const owed = home.data?.owed.length ?? 0;

  // the count follows you round the app, and every new screen starts at the top
  // biome-ignore lint/correctness/useExhaustiveDependencies: run on navigation
  useEffect(() => {
    window.scrollTo(0, 0);
    void home.reload();
  }, [pathname]);

  const nav = [
    { to: "/", label: t("Home") },
    { to: "/circles", label: t("Circles") },
    { to: "/calendar", label: t("Coming up") },
    { to: "/payments", label: t("Payments") },
    { to: "/activity", label: t("Activity") },
  ];
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex h-16 items-center whitespace-nowrap border-b-[3px] font-semibold text-[14px] lg:text-[15px] transition-colors [font-stretch:112%] ${isActive ? "border-[#ff6a3d] text-white" : "border-transparent text-white/70 hover:text-white"}`;

  return (
    <div className="app min-h-svh bg-white pb-[calc(60px+env(safe-area-inset-bottom))] md:pb-0">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">
        {t("Skip to the page")}
      </a>
      <OfflineLine />
      {isDemo && !inPreview && (
        <p className="flex flex-wrap items-center justify-center gap-x-2 bg-hot px-3 py-1.5 text-center font-medium text-[12px] text-white">
          {t("Demo: sample data, and nothing is saved.")}
          <a href={demoOnly ? "/demo/start" : "/start"} className="font-bold underline underline-offset-2">
            {t("Start a real circle")}
          </a>
        </p>
      )}
      <header className="cover sticky top-0 z-30 border-white/15 border-b">
        <div className="mx-auto flex h-16 max-w-[1320px] items-center gap-4 px-4 md:px-5 lg:gap-5 lg:px-6 xl:gap-8 xl:px-10">
          <Link to="/" aria-label="Ajo home">
            <Brand light />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-3 md:flex lg:gap-4 xl:gap-7">
            {nav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === "/"}
                // on a tablet the bell is the way to Activity
                className={(state) => `${link(state)} ${n.to === "/activity" ? "md:hidden lg:flex" : ""}`}
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 text-[14px] md:gap-2 lg:gap-3 xl:gap-4">
            <span className="tiny-caps hidden text-warn xl:inline">{t("Test mode")}</span>
            {owed > 0 && (
              <Link
                to="/activity"
                className="tiny-caps whitespace-nowrap rounded-md bg-hot px-2 py-1 font-bold text-white"
              >
                {t("{n} needs you", { n: owed })}
              </Link>
            )}
            <Search />
            <Bell />
            <NavLink to="/help" className="hidden font-medium text-white/80 hover:text-white lg:inline">
              {t("Help")}
            </NavLink>
            {me.isAdmin && (
              <NavLink to="/admin" className="hidden font-medium text-white/80 hover:text-white lg:inline">
                {t("Admin")}
              </NavLink>
            )}
            <NavLink
              to="/settings"
              className="hidden max-w-[84px] truncate font-medium text-white/80 hover:text-white md:inline lg:max-w-[110px] xl:max-w-[180px]"
            >
              {me.name}
            </NavLink>
          </div>
        </div>
      </header>
      <main id="main" className="px-4 pt-7 pb-14 md:px-10 md:pt-12 md:pb-24">
        {children}
      </main>
      <nav
        aria-label="Main"
        className="tabbar no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-line border-t pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {(
          [
            [nav[0]!.to, nav[0]!.label, "home"],
            [nav[1]!.to, nav[1]!.label, "ring"],
            [nav[3]!.to, nav[3]!.label, "card"],
            ["/settings", t("Settings"), "sliders"],
          ] as const
        ).map(([to, label, icon]) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              `flex min-h-[58px] flex-col items-center justify-center gap-1 text-[11.5px] transition-colors ${isActive ? "font-semibold text-ink" : "font-medium text-muted"}`
            }
          >
            <Icon name={icon} size={22} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
