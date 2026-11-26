import type { HomeDto } from "@ajo/shared";
import { type ReactNode, useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { demoOnly, inPreview, isDemo } from "../lib/api";
import { useLang } from "../lib/lang";
import { useMe } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { Avatar, Icon, ThemeToggle } from ".";
import { Brand } from "./brand";
import { Bell } from "./live";
import { Search } from "./search";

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
    <p role="status" className="tiny-caps border-line border-b bg-warn-tint px-4 py-1.5 text-center text-warn">
      {t("You're offline. Your circles are safe.")}
    </p>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  const { t } = useLang();
  const { pathname, search } = useLocation();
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
  const isRootTab =
    pathname === "/" ||
    pathname === "/circles" ||
    pathname === "/calendar" ||
    pathname === "/payments" ||
    (pathname === "/settings" && !search.includes("tab="));
  const inCircle = pathname.startsWith("/circles/") && pathname !== "/circles/new";
  const backTo = inCircle ? "/circles" : "/";
  const backLabel = inCircle ? t("Circles") : t("Home");

  const link = ({ isActive }: { isActive: boolean }) =>
    `flex h-[54px] items-center whitespace-nowrap border-b-2 font-medium text-[13.5px] transition-colors ${
      isActive ? "border-ink font-semibold text-ink" : "border-transparent text-muted hover:text-ink"
    }`;

  return (
    <div className="app min-h-svh bg-white pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">
        {t("Skip to the page")}
      </a>
      <OfflineLine />
      {isDemo && !inPreview && (
        <p className="flex flex-wrap items-center justify-center gap-x-2 border-line border-b bg-sunk px-3 py-1.5 text-center font-medium text-[12px] text-ink-2">
          <span aria-hidden className="size-1.5 rounded-full bg-warn" />
          {t("Demo: sample data, and nothing is saved.")}
          <a
            href={demoOnly ? "/demo/start" : "/start"}
            className="font-semibold text-ink underline underline-offset-2 hover:text-hot"
          >
            {t("Start a real circle")}
          </a>
        </p>
      )}
      <header className="shell-bar sticky top-0 z-30">
        <div className="mx-auto flex h-[54px] max-w-[1240px] items-center gap-3 px-4 md:gap-4 md:px-6 lg:gap-5 xl:gap-6 xl:px-10">
          {/* Mobile: Context-Aware App Bar (Identity on Root Tabs, Back Button on Sub-Routes) */}
          {isRootTab ? (
            <Link to="/settings" className="flex min-w-0 items-center gap-2.5 md:hidden">
              <Avatar name={me.name} size={28} photoOf={me.hasPhoto ? me.id : null} />
              <span className="truncate font-semibold text-[13.5px] text-ink">{me.name}</span>
            </Link>
          ) : (
            <Link
              to={backTo}
              className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-[13.5px] text-ink md:hidden"
            >
              <Icon name="left" size={16} />
              <span>{backLabel}</span>
            </Link>
          )}

          {/* Desktop: Institutional Brand + Workspace Navigation */}
          <Link to="/" aria-label="Ajo home" className="hidden md:inline-flex">
            <Brand />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-3 md:flex lg:gap-4 xl:gap-5">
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

          <div className="ml-auto flex shrink-0 items-center gap-1 text-[13px] md:gap-1.5 lg:gap-2.5">
            <span className="hidden items-center gap-1.5 text-[12px] text-muted xl:inline-flex">
              <span aria-hidden className="size-1.5 rounded-full bg-warn" />
              {t("Test mode")}
            </span>
            {owed > 0 && (
              <Link
                to="/activity"
                className="tap hidden items-center gap-1.5 whitespace-nowrap font-semibold text-[13px] text-hot hover:underline sm:inline-flex"
              >
                <span aria-hidden className="size-1.5 rounded-full bg-hot" />
                {t("{n} needs you", { n: owed })}
              </Link>
            )}
            <Search />
            <Bell />
            <ThemeToggle />
            <NavLink to="/help" className="tap hidden font-medium text-ink-2 hover:text-ink lg:inline">
              {t("Help")}
            </NavLink>
            {me.isAdmin && (
              <NavLink to="/admin" className="tap hidden font-medium text-ink-2 hover:text-ink lg:inline">
                {t("Admin")}
              </NavLink>
            )}
            <NavLink
              to="/settings"
              className="hidden items-center gap-2 rounded-[6px] border border-line bg-card py-1 pr-2.5 pl-1.5 font-medium text-[12.5px] text-ink transition-colors hover:border-ink/25 hover:bg-sunk md:inline-flex"
            >
              <Avatar name={me.name} size={20} photoOf={me.hasPhoto ? me.id : null} />
              <span className="max-w-[80px] truncate lg:max-w-[105px] xl:max-w-[145px]">{me.name}</span>
            </NavLink>
          </div>
        </div>
      </header>

      <main id="main" className="px-4 pt-3.5 pb-14 md:px-10 md:pt-8 md:pb-20">
        {children}
      </main>

      {/* Calm Monochrome 5-Tab Mobile Bar (zero orange pills) */}
      <nav
        aria-label="Main"
        className="tabbar no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-line border-t pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {(
          [
            [nav[0]!.to, nav[0]!.label, "home"],
            [nav[1]!.to, nav[1]!.label, "ring"],
            [nav[2]!.to, nav[2]!.label, "calendar"],
            [nav[3]!.to, nav[3]!.label, "card"],
            ["/settings", t("Settings"), "sliders"],
          ] as const
        ).map(([to, label, icon]) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              `flex min-h-[54px] flex-col items-center justify-center gap-1 border-t-2 px-1 text-[10.5px] transition-colors ${
                isActive ? "border-ink font-semibold text-ink" : "border-transparent font-medium text-muted"
              }`
            }
          >
            <Icon name={icon} size={17} />
            <span className="max-w-full truncate">{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
