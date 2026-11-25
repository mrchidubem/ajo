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
    <p role="status" className="tiny-caps bg-ink px-4 py-1.5 text-center text-white">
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
    `flex h-[54px] items-center whitespace-nowrap border-b-2 font-medium text-[13.5px] transition-colors ${isActive ? "border-[#ff6a3d] font-semibold text-white" : "border-transparent text-white/70 hover:text-white"}`;

  return (
    <div className="app min-h-svh bg-white pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">
        {t("Skip to the page")}
      </a>
      <OfflineLine />
      {isDemo && !inPreview && (
        <p className="flex flex-wrap items-center justify-center gap-x-2 border-white/10 border-b bg-[#06080d] px-3 py-1.5 text-center font-medium text-[12px] text-white/85">
          {t("Demo: sample data, and nothing is saved.")}
          <a
            href={demoOnly ? "/demo/start" : "/start"}
            className="font-semibold text-white underline underline-offset-2 hover:text-[#ff7a52]"
          >
            {t("Start a real circle")}
          </a>
        </p>
      )}
      <header className="cover cover-nav sticky top-0 z-30">
        <div className="mx-auto flex h-[54px] max-w-[1280px] items-center gap-4 px-4 md:px-6 lg:gap-5 xl:gap-7 xl:px-10">
          <Link to="/" aria-label="Ajo home">
            <Brand light />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-3 md:flex lg:gap-4 xl:gap-6">
            {nav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === "/"}
                className={(state) => `${link(state)} ${n.to === "/activity" ? "md:hidden lg:flex" : ""}`}
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 text-[13px] md:gap-2 lg:gap-3">
            <span className="tiny-caps hidden text-warn xl:inline">{t("Test mode")}</span>
            {owed > 0 && (
              <Link
                to="/activity"
                className="tiny-caps whitespace-nowrap rounded-[4px] bg-hot px-2 py-1 font-semibold text-white hover:bg-hot-2"
              >
                {t("{n} needs you", { n: owed })}
              </Link>
            )}
            <Search />
            <Bell />
            <NavLink to="/help" className="tap hidden font-medium text-white/75 hover:text-white lg:inline">
              {t("Help")}
            </NavLink>
            {me.isAdmin && (
              <NavLink to="/admin" className="tap hidden font-medium text-white/75 hover:text-white lg:inline">
                {t("Admin")}
              </NavLink>
            )}
            <NavLink
              to="/settings"
              className="hidden items-center gap-2 rounded-[5px] border border-white/14 bg-white/[0.05] py-1 pr-2.5 pl-1.5 font-medium text-[12.5px] text-white/90 transition-colors hover:border-white/25 hover:bg-white/[0.1] md:inline-flex"
            >
              <span
                aria-hidden
                className="type grid size-5 shrink-0 place-items-center rounded-[3px] bg-[#ff6a3d]/20 font-bold text-[#ff7a52] text-[10px]"
              >
                {me.name
                  .split(" ")
                  .map((w) => w[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </span>
              <span className="max-w-[84px] truncate lg:max-w-[110px] xl:max-w-[150px]">{me.name}</span>
            </NavLink>
          </div>
        </div>
      </header>
      <main id="main" className="px-4 pt-6 pb-14 md:px-10 md:pt-9 md:pb-20">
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
              `flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[11px] transition-colors ${isActive ? "font-semibold text-ink" : "font-medium text-muted"}`
            }
          >
            <Icon name={icon} size={19} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
