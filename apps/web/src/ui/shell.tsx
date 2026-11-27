import type { HomeDto } from "@ajo/shared";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigationType } from "react-router-dom";
import { useBusy } from "../lib/busy";
import { demoOnly, inPreview, isDemo } from "../lib/api";
import { useLang } from "../lib/lang";
import { useMe } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { Avatar, Icon, PageLoading, ThemeToggle } from ".";
import { Brand, BrandMark } from "./brand";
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

/** The sidebar's width as last chosen: full, or icons only. */
const sidebarMini = () => {
  try {
    return localStorage.getItem("ajo-sidebar") === "mini";
  } catch {
    return false;
  }
};

// scroll positions by history entry, for this tab only
const scrolled = new Map<string, number>();

export function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  const { t } = useLang();
  const { pathname, search, key } = useLocation();
  const navType = useNavigationType();
  const working = useBusy();
  const [mini, setMiniState] = useState(sidebarMini);
  const setMini = (on: boolean) => {
    setMiniState(on);
    try {
      localStorage.setItem("ajo-sidebar", on ? "mini" : "full");
    } catch {
      // no storage: the choice lasts until the page is reloaded
    }
  };
  const mainRef = useRef<HTMLElement>(null);
  const home = useQuery<HomeDto>("/me/home");
  const owed = home.data?.owed.length ?? 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: run on navigation
  useEffect(() => {
    void home.reload();
  }, [pathname]);

  // where each page was scrolled to, so Back returns there; a new page starts at the top
  useEffect(() => {
    const save = () => scrolled.set(key, window.scrollY);
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [key]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: run on navigation
  useEffect(() => {
    const y = navType === "POP" ? (scrolled.get(key) ?? 0) : 0;
    window.scrollTo({ top: y, behavior: "instant" });
    // a second try after the page's own answer is drawn
    const again = requestAnimationFrame(() =>
      requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" })),
    );
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      mainRef.current?.animate(
        [
          { opacity: 0, transform: "translateY(6px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 220, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
      );
    }
    return () => cancelAnimationFrame(again);
  }, [pathname]);

  const nav = [
    { to: "/", label: t("Home"), icon: "home" },
    { to: "/circles", label: t("Circles"), icon: "ring" },
    { to: "/calendar", label: t("Coming up"), icon: "calendar" },
    { to: "/payments", label: t("Payments"), icon: "card" },
    { to: "/activity", label: t("Activity"), icon: "bell" },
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

  const side = ({ isActive }: { isActive: boolean }) => `side-link ${isActive ? "active" : ""}`;
  const label = (text: string) => <span className={mini ? "sr-only" : "truncate"}>{text}</span>;
  const item = (to: string, icon: Parameters<typeof Icon>[0]["name"], text: string, extra?: ReactNode) => (
    <NavLink key={to} to={to} end={to === "/"} className={side} title={mini ? text : undefined}>
      <Icon name={icon} size={20} />
      {label(text)}
      {extra}
    </NavLink>
  );
  const byPath = Object.fromEntries(nav.map((n) => [n.to, n]));
  const badge =
    owed > 0 ? (
      mini ? (
        <span aria-hidden className="absolute top-2 right-2.5 size-2 rounded-full bg-hot ring-2 ring-card" />
      ) : (
        <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-hot px-1.5 font-semibold text-[11px] text-white">
          {owed}
        </span>
      )
    ) : null;

  return (
    <div
      className={`app min-h-svh bg-white pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0 ${mini ? "lg:pl-[64px]" : "lg:pl-[280px]"}`}
    >
      <aside
        aria-label="Main"
        className={`app-side no-print fixed inset-y-0 left-0 z-40 hidden flex-col border-line border-r bg-card lg:flex ${mini ? "mini w-[64px]" : "w-[280px]"}`}
      >
        <div className={`flex h-[72px] shrink-0 items-center ${mini ? "justify-center" : "px-6"}`}>
          <Link to="/" aria-label="Ajo home">
            {mini ? <BrandMark size={30} /> : <Brand size={32} />}
          </Link>
        </div>
        <div className={mini ? "px-3" : "px-4"}>
          <Link
            to="/circles/new"
            title={mini ? t("New circle") : undefined}
            className={`btn-hot flex items-center justify-center gap-2 rounded-[12px] font-semibold text-[14.5px] shadow-[0_10px_22px_-14px_rgb(33_63_145/0.9)] ${mini ? "mx-auto size-10 px-0" : "h-11 w-full px-4"}`}
          >
            <Icon name="plus" size={18} />
            {label(t("New circle"))}
          </Link>
        </div>
        <nav aria-label={t("Main")} className={`side-nav mt-5 flex-1 overflow-y-auto ${mini ? "px-2" : "px-4"}`}>
          <div className="grid gap-0.5">
            {item("/", byPath["/"]!.icon, byPath["/"]!.label)}
            {item("/circles", byPath["/circles"]!.icon, byPath["/circles"]!.label)}
            {item("/activity", byPath["/activity"]!.icon, byPath["/activity"]!.label, badge)}
          </div>
          {mini ? <div className="mx-2 my-3 border-line border-t" /> : <p className="side-label">{t("Money")}</p>}
          <div className="grid gap-0.5">
            {item("/calendar", byPath["/calendar"]!.icon, byPath["/calendar"]!.label)}
            {item("/payments", byPath["/payments"]!.icon, byPath["/payments"]!.label)}
            {item("/goals", "target", t("Goals"))}
          </div>
          {mini ? <div className="mx-2 my-3 border-line border-t" /> : <p className="side-label">{t("Account")}</p>}
          <div className="grid gap-0.5">
            {item("/help", "help", t("Help"))}
            {me.isAdmin && item("/admin", "shield", t("Admin"))}
            {item("/settings", "sliders", t("Settings"))}
          </div>
        </nav>
        <div className={`grid gap-2 border-line border-t ${mini ? "p-2" : "p-4"}`}>
          <button
            type="button"
            onClick={() => setMini(!mini)}
            aria-label={mini ? t("Expand the sidebar") : t("Collapse the sidebar")}
            title={mini ? t("Expand the sidebar") : undefined}
            className="side-link"
          >
            <span className={`grid transition-transform duration-200 ${mini ? "rotate-180" : ""}`}>
              <Icon name="left" size={18} />
            </span>
            {label(t("Collapse"))}
          </button>
          <NavLink
            to="/settings"
            title={mini ? me.name : undefined}
            className={`side-profile ${mini ? "justify-center border-transparent bg-transparent p-1" : "p-2.5"}`}
          >
            <span className="relative shrink-0">
              <Avatar name={me.name} size={mini ? 32 : 40} photoOf={me.hasPhoto ? me.id : null} />
              <span
                aria-hidden
                className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full bg-warn ring-2 ring-card"
              />
            </span>
            {!mini && (
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-[14px] text-ink">{me.name}</span>
                <span className="block truncate text-[12.5px] text-muted">{me.email}</span>
              </span>
            )}
            {!mini && (
              <span aria-hidden className="text-muted">
                <Icon name="right" size={16} />
              </span>
            )}
          </NavLink>
          {!mini && (
            <p className="flex items-center gap-1.5 px-1 text-[12px] text-muted">
              <span aria-hidden className="size-1.5 rounded-full bg-warn" />
              {t("Test mode")}
            </p>
          )}
        </div>
      </aside>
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
        <div className="mx-auto flex h-[54px] max-w-[1240px] items-center gap-3 px-4 md:gap-4 md:px-6 lg:h-[64px] lg:max-w-none lg:gap-5 lg:px-10">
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
          <span className="hidden lg:block">
            <Search wide />
          </span>
          <Link to="/" aria-label="Ajo home" className="hidden md:inline-flex lg:hidden">
            <Brand />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-3 md:flex lg:hidden">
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
            {owed > 0 && (
              <Link
                to="/activity"
                className="tap hidden items-center gap-1.5 whitespace-nowrap font-semibold text-[13px] text-hot hover:underline sm:inline-flex lg:hidden"
              >
                <span aria-hidden className="size-1.5 rounded-full bg-hot" />
                {t("{n} needs you", { n: owed })}
              </Link>
            )}
            <span className="lg:hidden">
              <Search />
            </span>
            <Bell />
            <ThemeToggle />
            <NavLink
              to="/settings"
              className="hidden items-center gap-2 rounded-[6px] border border-line bg-card py-1 pr-2.5 pl-1.5 font-medium text-[12.5px] text-ink transition-colors hover:border-ink/25 hover:bg-sunk md:inline-flex lg:hidden"
            >
              <Avatar name={me.name} size={20} photoOf={me.hasPhoto ? me.id : null} />
              <span className="max-w-[80px] truncate lg:max-w-[105px] xl:max-w-[145px]">{me.name}</span>
            </NavLink>
          </div>
        </div>
      </header>

      <div aria-hidden className={`top-progress ${working ? "on" : ""}`} />
      <main ref={mainRef} id="main" className="px-4 pt-3.5 pb-14 md:px-10 md:pt-8 md:pb-20">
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
              `flex min-h-[64px] flex-col items-center justify-center gap-1 px-1 text-[11.5px] transition-colors active:scale-95 ${
                isActive ? "font-semibold text-hot" : "font-medium text-muted"
              }`
            }
          >
            <Icon name={icon} size={23} />
            <span className="max-w-full truncate">{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

/** While Ajo checks who you are: the app's frame (sidebar, top bar, tabs) with soft placeholders. */
export function ShellSkeleton({ note }: { note?: ReactNode }) {
  return (
    <div
      className={`app min-h-svh bg-white pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0 ${sidebarMini() ? "lg:pl-[64px]" : "lg:pl-[280px]"}`}
    >
      <aside
        aria-hidden
        className={`app-side fixed inset-y-0 left-0 z-40 hidden flex-col border-line border-r bg-card lg:flex ${sidebarMini() ? "w-[64px]" : "w-[280px]"}`}
      >
        <div className="flex h-[68px] items-center px-6">
          <Brand size={30} />
        </div>
        <div className="grid gap-3 px-5 pt-3">
          {[64, 52, 60, 56, 48, 44].map((w) => (
            <div key={w} className="flex items-center gap-3">
              <span className="skel size-5 rounded-[6px]" />
              <span className="skel h-3.5" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
      </aside>
      <header aria-hidden className="shell-bar sticky top-0 z-30">
        <div className="mx-auto flex h-[54px] items-center gap-3 px-4 md:px-6 lg:h-[68px] lg:px-10">
          <span className="skel size-7 rounded-full md:hidden" />
          <span className="skel h-3.5 w-28 md:hidden" />
          <span className="hidden md:inline-flex lg:hidden">
            <Brand />
          </span>
          <span className="ml-auto flex items-center gap-3">
            <span className="skel size-8 rounded-full" />
            <span className="skel size-8 rounded-full" />
          </span>
        </div>
      </header>
      <main className="px-4 pt-3.5 pb-14 md:px-10 md:pt-8 md:pb-20">
        <PageLoading />
        {note}
      </main>
      <nav
        aria-hidden
        className="tabbar fixed inset-x-0 bottom-0 z-40 h-[calc(64px+env(safe-area-inset-bottom))] border-line border-t md:hidden"
      />
    </div>
  );
}
