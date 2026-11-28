import type { CircleDetailDto, MessageDto, WallPostDto } from "@ajo/shared";
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { clock, firstName, lagosDay, todayInLagos, weekdayLong } from "../lib/format";
import { useLang } from "../lib/lang";
import { useCircleLive } from "../lib/live";
import { useMe } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { Avatar, errorText, Icon, Loaded } from "../ui";

/** One line in a conversation, whichever kind it is. */
type Line = {
  id: string;
  fromId: string;
  name: string;
  hasPhoto: boolean;
  body: string;
  at: string;
  mine: boolean;
  canRemove?: boolean;
  state?: "sending" | "failed";
};

const TYPING_MS = 4000;
/** Messages from one person closer together than this sit in one group, under one name. */
const GROUP_MS = 5 * 60_000;

/**
 * The circle's chat: everyone together, and a private line to the owner. Live: what anyone writes appears for
 * everyone at once, with who's here and who's typing. Nothing needs a refresh.
 */
export function MessagesTab({ d, id }: { d: CircleDetailDto; id: string }) {
  const { t } = useLang();
  const me = useMe();
  const wall = useQuery<{ posts: WallPostDto[] }>(`/circles/${id}/wall`);
  const messages = useQuery<{ messages: MessageDto[] }>(`/circles/${id}/messages`);
  const [typingAt, setTypingAt] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now());
  const live = useCircleLive(id, (s) => {
    if (s.kind === "wall") void wall.reload();
    else if (s.kind === "messages") void messages.reload();
    else if (s.kind === "typing") setTypingAt((x) => ({ ...x, [s.userId]: Date.now() }));
  });
  // "is typing" fades on its own
  useEffect(() => {
    const k = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(k);
  }, []);
  const nameOf = useMemo(() => new Map(d.members.map((m) => [m.userId, m.name])), [d.members]);
  const typingNames = Object.entries(typingAt)
    .filter(([uid, at]) => uid !== me.id && now - at < TYPING_MS)
    .map(([uid]) => firstName(nameOf.get(uid) ?? ""))
    .filter(Boolean);
  const here = live.online.filter((u) => u !== me.id).length;

  const [view, setView] = useState<"everyone" | "private">("everyone");
  const isOwner = d.circle.isOwner;
  const others = d.members.filter((m) => !m.isMe);
  const [withId, setWithId] = useState(others[0]?.userId ?? "");

  return (
    <div className="grid gap-4 lg:gap-5">
      <div
        role="tablist"
        aria-label={t("Chat")}
        className="segmented chat-switch"
        style={{ gridTemplateColumns: "1fr 1fr" }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={view === "everyone"}
          onClick={() => setView("everyone")}
          className={`segmented-item ${view === "everyone" ? "on" : ""}`}
        >
          {t("Everyone")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "private"}
          onClick={() => setView("private")}
          className={`segmented-item ${view === "private" ? "on" : ""}`}
        >
          {isOwner ? t("Private") : firstName(d.circle.ownerName)}
        </button>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-5">
        <section className={view === "everyone" ? "" : "hidden lg:block"}>
          <Loaded query={wall}>
            {({ posts }) => (
              <Thread
                title={t("Everyone in {circle}", { circle: d.circle.name })}
                sub={t("Everyone in the circle sees this.")}
                live={live.state}
                here={here}
                typing={typingNames}
                onType={live.typing}
                lines={posts
                  .map((p) => ({
                    id: p.id,
                    fromId: p.fromId,
                    name: p.fromName,
                    hasPhoto: p.hasPhoto,
                    body: p.body,
                    at: p.at,
                    mine: p.mine,
                    canRemove: p.canRemove,
                  }))
                  .reverse()}
                placeholder={t("Message everyone")}
                empty={t("Nothing yet. Say hello to the circle.")}
                send={async (body) => {
                  await api.post(`/circles/${id}/wall`, { body });
                  await wall.reload();
                }}
                remove={async (postId) => {
                  await api.post(`/circles/${id}/wall/${postId}/remove`);
                  await wall.reload();
                }}
                tall
              />
            )}
          </Loaded>
        </section>
        <section className={view === "private" ? "" : "hidden lg:block"}>
          <Loaded query={messages}>
            {({ messages: rows }) => {
              const chosen = isOwner ? withId : d.circle.ownerId;
              const lines = rows
                .filter((m) => (isOwner ? m.fromId === chosen || m.toId === chosen : true))
                .map((m) => ({
                  id: m.id,
                  fromId: m.fromId,
                  name: m.fromName,
                  hasPhoto: false,
                  body: m.body,
                  at: m.at,
                  mine: m.mine,
                }))
                .sort((a, b) => a.at.localeCompare(b.at));
              return (
                <Thread
                  title={isOwner ? t("Private messages") : t("Message {name}", { name: firstName(d.circle.ownerName) })}
                  sub={
                    isOwner
                      ? t("Each conversation is private.")
                      : t("Only {name} sees this.", { name: d.circle.ownerName })
                  }
                  live={live.state}
                  lines={lines}
                  placeholder={
                    isOwner
                      ? t("Message {name}", { name: firstName(nameOf.get(chosen) ?? "") })
                      : t("Message {name}", { name: firstName(d.circle.ownerName) })
                  }
                  empty={t("No messages yet.")}
                  picker={
                    isOwner && others.length > 0 ? (
                      <select
                        aria-label={t("Write to")}
                        value={withId}
                        onChange={(e) => setWithId(e.target.value)}
                        className="chat-picker"
                      >
                        {others.map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    ) : null
                  }
                  send={async (body) => {
                    await api.post(`/circles/${id}/messages`, isOwner ? { body, toUserId: chosen } : { body });
                    await messages.reload();
                  }}
                />
              );
            }}
          </Loaded>
        </section>
      </div>
    </div>
  );
}

function dayName(day: string, t: ReturnType<typeof useLang>["t"]) {
  const today = todayInLagos();
  const yesterday = lagosDay(new Date(Date.now() - 86_400_000).toISOString());
  return day === today ? t("Today") : day === yesterday ? t("Yesterday") : weekdayLong(`${day}T12:00:00Z`);
}

function Thread({
  title,
  sub,
  live,
  here,
  typing = [],
  onType,
  lines,
  placeholder,
  empty,
  send,
  remove,
  picker,
  tall = false,
}: {
  title: string;
  sub: string;
  live: "connecting" | "live" | "off";
  here?: number;
  typing?: string[];
  onType?: () => void;
  lines: Line[];
  placeholder: string;
  empty: string;
  send: (body: string) => Promise<void>;
  remove?: (id: string) => Promise<void>;
  picker?: ReactNode;
  tall?: boolean;
}) {
  const { t } = useLang();
  const me = useMe();
  const [draft, setDraft] = useState("");
  const [outbox, setOutbox] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const all = [...lines, ...outbox];

  // stay at the newest message, unless the reader has scrolled up to read
  const pinned = useRef(true);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  });
  const onScroll = () => {
    const el = scroller.current;
    if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  // the box grows with what is written, up to five lines
  // biome-ignore lint/correctness/useExhaustiveDependencies: the text is what changes the height to measure
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [draft]);

  const submit = async (body: string, retryId?: string) => {
    const text = body.trim();
    if (!text) return;
    setError("");
    const id = retryId ?? `out-${Date.now()}`;
    const line: Line = {
      id,
      fromId: me.id,
      name: me.name,
      hasPhoto: false,
      body: text,
      at: new Date().toISOString(),
      mine: true,
      state: "sending",
    };
    setOutbox((o) => [...o.filter((x) => x.id !== id), line]);
    if (!retryId) setDraft("");
    pinned.current = true;
    try {
      await send(text);
      setOutbox((o) => o.filter((x) => x.id !== id));
    } catch (e) {
      setOutbox((o) => o.map((x) => (x.id === id ? { ...x, state: "failed" } : x)));
      setError(t(errorText(e)));
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit(draft);
    }
  };

  let lastDay = "";
  return (
    <div className="chat-panel">
      <header className="chat-head">
        <div className="min-w-0">
          <h2 className="truncate font-semibold text-[15px] text-ink">{title}</h2>
          <p className="truncate text-[12.5px] text-muted">{sub}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {picker}
          <span className={`chat-live ${live}`} aria-live="polite">
            <span aria-hidden className="chat-live-dot" />
            {live === "live"
              ? here
                ? t("{n} here now", { n: here })
                : t("Live")
              : live === "connecting"
                ? t("Connecting")
                : t("Reconnecting")}
          </span>
        </div>
      </header>
      <div
        ref={scroller}
        onScroll={onScroll}
        className={`chat-scroll ${tall ? "tall" : ""}`}
        role="log"
        aria-label={title}
        aria-live="polite"
      >
        {!all.length ? (
          <div className="chat-empty">
            <span aria-hidden className="chat-empty-icon">
              <Icon name="mail" size={20} />
            </span>
            <p>{empty}</p>
          </div>
        ) : (
          all.map((l, i) => {
            const day = lagosDay(l.at);
            const prev = all[i - 1];
            const next = all[i + 1];
            const newDay = day !== lastDay;
            lastDay = day;
            const first =
              newDay || !prev || prev.fromId !== l.fromId || Date.parse(l.at) - Date.parse(prev.at) > GROUP_MS;
            const last =
              !next ||
              next.fromId !== l.fromId ||
              lagosDay(next.at) !== day ||
              Date.parse(next.at) - Date.parse(l.at) > GROUP_MS;
            return (
              <div key={l.id}>
                {newDay && (
                  <p className="chat-day">
                    <span>{dayName(day, t)}</span>
                  </p>
                )}
                <div className={`chat-row ${l.mine ? "mine" : ""} ${first ? "first" : ""}`}>
                  {!l.mine && (
                    <span className="chat-avatar">
                      {last ? <Avatar name={l.name} photoOf={l.hasPhoto ? l.fromId : null} size={30} /> : null}
                    </span>
                  )}
                  <div className="chat-stack">
                    {first && !l.mine && <p className="chat-name">{l.name}</p>}
                    <div className={`bubble ${l.mine ? "mine" : ""} ${l.state ?? ""}`}>
                      <p className="whitespace-pre-wrap break-words">{l.body}</p>
                    </div>
                    {(last || l.state) && (
                      <p className="chat-meta">
                        {l.state === "sending" ? (
                          t("Sending")
                        ) : l.state === "failed" ? (
                          <button type="button" className="chat-retry" onClick={() => void submit(l.body, l.id)}>
                            {t("Not sent. Tap to try again")}
                          </button>
                        ) : (
                          clock(l.at)
                        )}
                        {!l.state && l.canRemove && remove && (
                          <button
                            type="button"
                            className="chat-remove"
                            onClick={() => void remove(l.id).catch((e) => setError(t(errorText(e))))}
                          >
                            {t("Remove")}
                          </button>
                        )}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
      <p className="chat-typing" aria-live="polite">
        {typing.length === 1
          ? t("{name} is typing", { name: typing[0]! })
          : typing.length > 1
            ? t("{n} people are typing", { n: typing.length })
            : ""}
      </p>
      <form
        className="chat-compose"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(draft);
        }}
      >
        <textarea
          ref={box}
          rows={1}
          value={draft}
          maxLength={1000}
          aria-label={placeholder}
          placeholder={placeholder}
          onChange={(e) => {
            setDraft(e.target.value);
            onType?.();
          }}
          onKeyDown={onKey}
        />
        <button type="submit" aria-label={t("Send")} className="chat-send" disabled={!draft.trim()}>
          <Icon name="arrow" size={17} />
        </button>
      </form>
      {error && (
        <p role="alert" className="chat-error">
          {error}
        </p>
      )}
    </div>
  );
}
