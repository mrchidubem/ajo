import type { ActivityDto, ActivityRowDto } from "@ajo/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { activityIcon, activityLink, activityTitle, FRESH } from "../lib/activity";
import { api } from "../lib/api";
import { moment } from "../lib/format";
import { useLang } from "../lib/lang";
import { useMe } from "../lib/session";
import { Icon, TextLink } from ".";

const LOOK_EVERY_MS = 25_000;
const TOAST_MS = 8000;

/**
 * Keeps an eye on the member's circles while the page is open. Something new rings the bell, says so once, and tells
 * every screen on view to look again, so nobody has to reload to see that someone joined.
 */
function useLiveActivity() {
  const me = useMe();
  const [data, setData] = useState<ActivityDto | null>(null);
  const [toast, setToast] = useState<ActivityRowDto | null>(null);
  const newest = useRef<string | null>(null);

  const look = useCallback(async () => {
    const a = await api.get<ActivityDto>("/me/activity").catch(() => null);
    if (!a) return;
    // this answer may have left the server before the bell was read: it mustn't bring the count back
    setData((d) => ({ ...a, seenAt: [a.seenAt, d?.seenAt].filter(Boolean).sort().at(-1) ?? null }));
    const top = a.rows[0]?.at ?? "";
    const before = newest.current;
    if (before !== null && top > before) {
      window.dispatchEvent(new Event(FRESH));
      const fresh = a.rows.find((r) => r.at > before && r.who !== me.name);
      if (fresh) setToast(fresh);
    }
    newest.current = top;
  }, [me.name]);

  useEffect(() => {
    void look();
    const tick = () => {
      if (document.visibilityState === "visible") void look();
    };
    const timer = window.setInterval(tick, LOOK_EVERY_MS);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [look]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const markRead = useCallback(() => {
    setData((d) => (d ? { ...d, seenAt: new Date().toISOString() } : d));
    void api.post("/me/activity/seen").catch(() => {});
  }, []);
  return { data, toast, closeToast: () => setToast(null), markRead };
}

const Row = ({ r, fresh, onGo }: { r: ActivityRowDto; fresh: boolean; onGo: () => void }) => {
  const { t } = useLang();
  return (
    <li className="border-line border-b last:border-b-0">
      <Link
        to={activityLink(r)}
        onClick={onGo}
        className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-sunk"
      >
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[10px] bg-sunk text-ink-2">
          <Icon name={activityIcon(r.kind)} size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block text-[14.5px] leading-snug ${fresh ? "font-semibold" : ""}`}>
            {activityTitle(r, t)}
          </span>
          <span className="block text-[13px] text-muted">
            {r.circle} · {moment(r.at)}
          </span>
        </span>
        {fresh && <span aria-hidden className="mt-2 size-2 shrink-0 bg-hot" />}
      </Link>
    </li>
  );
};

/** The bell in the top bar, and the alert that appears when something happens. */
export function Bell() {
  const { t } = useLang();
  const me = useMe();
  const { data, toast, closeToast, markRead } = useLiveActivity();
  const [open, setOpen] = useState(false);
  // what counted as new when the panel opened stays marked while it is open
  const [seenWhenOpened, setSeenWhenOpened] = useState<string | null>(null);
  const isNew = (r: ActivityRowDto, seen: string | null) => r.who !== me.name && (!seen || r.at > seen);
  const unread = data?.rows.filter((r) => isNew(r, data.seenAt)).length ?? 0;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const toggle = () => {
    if (!open) {
      setSeenWhenOpened(data?.seenAt ?? null);
      if (unread) markRead();
    }
    setOpen(!open);
  };

  return (
    <div className="md:relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={unread ? t("Notifications, {n} new", { n: unread }) : t("Notifications")}
        className="relative grid size-10 place-items-center text-white/85 transition-colors hover:text-white"
      >
        <Icon name="bell" size={20} />
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute top-0.5 right-0.5 grid h-[18px] min-w-[18px] place-items-center bg-hot px-1 font-bold text-[11px] text-white"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-30 cursor-default"
          />
          <div className="uncover paper rise absolute inset-x-2 top-full z-40 md:inset-x-auto md:right-0 md:w-[400px]">
            <div className="flex items-baseline justify-between gap-3 border-line border-b px-4 py-3">
              <h2 className="text-[17px]">{t("Notifications")}</h2>
              <span onClick={() => setOpen(false)} onKeyDown={() => setOpen(false)}>
                <TextLink to="/activity">{t("Everything")}</TextLink>
              </span>
            </div>
            {data?.rows.length ? (
              <ul className="max-h-[60svh] overflow-y-auto">
                {data.rows.slice(0, 8).map((r) => (
                  <Row key={r.at + r.title} r={r} fresh={isNew(r, seenWhenOpened)} onGo={() => setOpen(false)} />
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-[15px] text-muted">{t("Nothing yet.")}</p>
            )}
          </div>
        </>
      )}
      {toast && (
        <div
          role="status"
          className="uncover paper rise fixed right-3 bottom-[76px] left-3 z-50 flex items-center gap-3 p-3.5 md:right-6 md:bottom-6 md:left-auto md:w-[380px]"
        >
          <span className="grid size-10 shrink-0 place-items-center bg-hot text-white">
            <Icon name={activityIcon(toast.kind)} size={18} />
          </span>
          <Link to={activityLink(toast)} onClick={closeToast} className="min-w-0 flex-1 hover:text-hot">
            <span className="block font-semibold text-[15px] leading-snug">{activityTitle(toast, t)}</span>
            <span className="block truncate text-[13px] text-muted">{toast.circle}</span>
          </Link>
          <button
            type="button"
            aria-label={t("Close")}
            onClick={closeToast}
            className="grid size-9 shrink-0 place-items-center text-muted hover:text-ink"
          >
            <Icon name="x" size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
