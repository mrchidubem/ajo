import type { ChatFileDto, CircleDetailDto, MessageDto, WallPostDto } from "@ajo/shared";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { clock, dayShort, firstName, lagosDay, todayInLagos, weekdayLong } from "../lib/format";
import { useLang } from "../lib/lang";
import { chatFileUrl, fileBase64, fileSize } from "../lib/chat-files";
import { useCircleLive } from "../lib/live";
import { shrinkImage } from "../lib/media";
import { useMe } from "../lib/session";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "../lib/use-query";
import { Avatar, errorText, Icon, Loaded } from "../ui";
import { monogram } from "./circle-card";

/** One line in a conversation, whichever kind it is. */
type Line = {
  id: string;
  file?: ChatFileDto | null;
  /** A file still on this phone, shown while it sends. */
  localUrl?: string;
  fromId: string;
  name: string;
  hasPhoto: boolean;
  body: string;
  at: string;
  mine: boolean;
  canRemove?: boolean;
  state?: "sending" | "failed";
  /** What a failed send carried, so trying again sends the same file. */
  retry?: { name: string; type: string; base64: string; size: number } | null;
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
  const [params, setParams] = useSearchParams();
  const others = d.members.filter((m) => !m.isMe);
  // "" is the whole circle; otherwise the person you're talking to. The address keeps it, so links and Back work.
  const withId = others.some((m) => m.userId === params.get("with")) ? (params.get("with") ?? "") : "";
  const open = (userId: string) => setParams(userId ? { with: userId } : {}, { replace: true });
  const person = others.find((m) => m.userId === withId);
  const typingNames = Object.entries(typingAt)
    .filter(([uid, at]) => uid !== me.id && now - at < TYPING_MS)
    .map(([uid]) => firstName(d.members.find((m) => m.userId === uid)?.name ?? ""))
    .filter(Boolean);

  const upload = (name: string, base64: string) => api.post<ChatFileDto>(`/circles/${id}/files`, { name, base64 });
  const posts = wall.data?.posts ?? [];
  const rows = messages.data?.messages ?? [];
  const withPerson = (uid: string) =>
    rows
      .filter((m) => (m.fromId === uid && m.toId === me.id) || (m.fromId === me.id && m.toId === uid))
      .sort((a, b) => a.at.localeCompare(b.at));
  const when = (iso: string) => (lagosDay(iso) === todayInLagos() ? clock(iso) : dayShort(lagosDay(iso)));
  const group = monogram(d.circle.id, d.circle.name);
  const lastPost = posts[0];
  const convos = [
    {
      key: "",
      name: t("Everyone"),
      avatar: (
        <span aria-hidden className="chat-group-av" style={{ background: group.colour }}>
          {group.letters}
        </span>
      ),
      preview: lastPost
        ? `${lastPost.mine ? t("You") : firstName(lastPost.fromName)}: ${lastPost.body || (lastPost.file ? t("Sent a file") : "")}`
        : t("Say hello to the circle"),
      at: lastPost?.at,
    },
    ...others.map((m) => {
      const last = withPerson(m.userId).at(-1);
      return {
        key: m.userId,
        name: m.name,
        avatar: <Avatar name={m.name} photoOf={m.hasPhoto ? m.userId : null} size={38} />,
        preview: last
          ? `${last.mine ? `${t("You")}: ` : ""}${last.body || (last.file ? t("Sent a file") : "")}`
          : t("Write privately"),
        at: last?.at,
      };
    }),
  ];

  return (
    <div className="chat-layout">
      <nav aria-label={t("Conversations")} className="chat-list">
        {convos.map((c, i) => (
          <button
            key={c.key || "everyone"}
            type="button"
            aria-current={withId === c.key ? "true" : undefined}
            onClick={() => open(c.key)}
            className={`chat-convo ${withId === c.key ? "on" : ""}`}
          >
            {c.avatar}
            <span className="chat-convo-text">
              <span className="chat-convo-name">{i === 0 ? c.name : firstName(c.name)}</span>
              <span className="chat-convo-preview">{c.preview}</span>
            </span>
            {c.at && <span className="chat-convo-time">{when(c.at)}</span>}
          </button>
        ))}
      </nav>
      <section className="min-w-0">
        {!person ? (
          <Loaded query={wall}>
            {({ posts: list }) => (
              <Thread
                key="everyone"
                title={t("Everyone in {circle}", { circle: d.circle.name })}
                sub={t("Everyone in the circle sees this.")}
                typing={typingNames}
                onType={live.typing}
                lines={list
                  .map((p) => ({
                    id: p.id,
                    fromId: p.fromId,
                    name: p.fromName,
                    hasPhoto: p.hasPhoto,
                    body: p.body,
                    at: p.at,
                    mine: p.mine,
                    canRemove: p.canRemove,
                    file: p.file,
                  }))
                  .reverse()}
                placeholder={t("Message everyone")}
                empty={t("Nothing yet. Say hello to the circle.")}
                send={async (body, fileId) => {
                  await api.post(`/circles/${id}/wall`, { body, fileId });
                  await wall.reload();
                }}
                upload={upload}
                circleId={id}
                remove={async (postId) => {
                  await api.post(`/circles/${id}/wall/${postId}/remove`);
                  await wall.reload();
                }}
                tall
              />
            )}
          </Loaded>
        ) : (
          <Loaded query={messages}>
            {() => (
              <Thread
                key={person.userId}
                title={person.name}
                sub={t("Only you and {name} see this.", { name: firstName(person.name) })}
                lines={withPerson(person.userId).map((m) => ({
                  id: m.id,
                  fromId: m.fromId,
                  name: m.fromName,
                  hasPhoto: m.mine ? me.hasPhoto : person.hasPhoto,
                  body: m.body,
                  at: m.at,
                  mine: m.mine,
                  file: m.file,
                }))}
                placeholder={t("Message {name}", { name: firstName(person.name) })}
                empty={t("No messages yet. Only the two of you will see what you write here.")}
                send={async (body, fileId) => {
                  await api.post(`/circles/${id}/messages`, { body, toUserId: person.userId, fileId });
                  await messages.reload();
                }}
                upload={upload}
                circleId={id}
                tall
              />
            )}
          </Loaded>
        )}
      </section>
    </div>
  );
}

function dayName(day: string, t: ReturnType<typeof useLang>["t"]) {
  const today = todayInLagos();
  const yesterday = lagosDay(new Date(Date.now() - 86_400_000).toISOString());
  return day === today ? t("Today") : day === yesterday ? t("Yesterday") : weekdayLong(`${day}T12:00:00Z`);
}

/** The chat is the last thing on its page, so "the newest message" is the end of the page. */
const toEnd = (behavior: ScrollBehavior) => window.scrollTo({ top: document.documentElement.scrollHeight, behavior });

function Thread({
  title,
  sub,
  typing = [],
  onType,
  lines,
  placeholder,
  empty,
  send,
  upload,
  circleId,
  remove,
  tall = false,
}: {
  title: string;
  sub: string;
  typing?: string[];
  onType?: () => void;
  lines: Line[];
  placeholder: string;
  empty: string;
  send: (body: string, fileId?: string) => Promise<void>;
  upload: (name: string, base64: string) => Promise<ChatFileDto>;
  circleId: string;
  remove?: (id: string) => Promise<void>;
  tall?: boolean;
}) {
  const { t } = useLang();
  const me = useMe();
  const [draft, setDraft] = useState("");
  const [outbox, setOutbox] = useState<Line[]>([]);
  const [error, setError] = useState("");
  // a photo or PDF waiting to go with the next message
  const [attach, setAttach] = useState<{ name: string; type: string; base64: string; size: number } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pick = async (f?: File) => {
    if (picker.current) picker.current.value = "";
    if (!f) return;
    setError("");
    try {
      if (f.type.startsWith("image/")) {
        const base64 = await shrinkImage(f, 1600, 1_400_000);
        const name = `${f.name.replace(/\.[^.]+$/, "") || "photo"}.jpg`;
        setAttach({ name, type: "image/jpeg", base64, size: Math.round((base64.length * 3) / 4) });
      } else if (f.type === "application/pdf") {
        if (f.size > 2 * 1024 * 1024) return setError(t("That file is too large. The limit is 2 MB."));
        setAttach({ name: f.name, type: f.type, base64: await fileBase64(f), size: f.size });
      } else {
        setError(t("Send a photo (JPG, PNG or WebP) or a PDF, up to 2 MB."));
      }
    } catch {
      setError(t("That file is too large. The limit is 2 MB."));
    }
  };
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const all = [...lines, ...outbox];

  // the page itself scrolls (no box inside a box). Opening the chat on a phone shows the newest message; when
  // something new arrives while you're near the end, it slides into view. Reading higher up, nothing moves you.
  const opened = useRef(false);
  const count = all.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new message is what moves the view
  useLayoutEffect(() => {
    if (!end.current) return;
    const first = !opened.current;
    opened.current = true;
    const nearEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 260;
    if (first ? tall && window.innerWidth < 1024 : nearEnd) toEnd(first ? "auto" : "smooth");
  }, [count]);
  // the box grows with what is written, up to five lines
  // biome-ignore lint/correctness/useExhaustiveDependencies: the text is what changes the height to measure
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    const full = el.scrollHeight + el.offsetHeight - el.clientHeight;
    el.style.height = `${Math.min(full, 132)}px`;
    el.style.overflowY = full > 132 ? "auto" : "hidden";
  }, [draft]);

  const submit = async (body: string, retryId?: string, retryFile?: typeof attach) => {
    const text = body.trim();
    const file = retryFile ?? (retryId ? null : attach);
    if (!text && !file) return;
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
      file: file ? { id: "local", name: file.name, type: file.type, size: file.size } : null,
      localUrl: file?.type.startsWith("image/") ? `data:${file.type};base64,${file.base64}` : undefined,
    };
    setOutbox((o) => [...o.filter((x) => x.id !== id), line]);
    if (!retryId) {
      setDraft("");
      setAttach(null);
    }
    // your own message always comes into view, as it goes and once it has gone
    const follow = () => requestAnimationFrame(() => toEnd("smooth"));
    follow();
    try {
      const sent = file ? await upload(file.name, file.base64) : null;
      await send(text, sent?.id);
      setOutbox((o) => o.filter((x) => x.id !== id));
      follow();
    } catch (e) {
      setOutbox((o) => o.map((x) => (x.id === id ? { ...x, state: "failed", retry: file } : x)));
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
      </header>
      <div className="chat-scroll" role="log" aria-label={title} aria-live="polite">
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
                    <div
                      className={`bubble ${l.mine ? "mine" : ""} ${l.state ?? ""} ${l.file?.type.startsWith("image/") ? "has-photo" : ""}`}
                    >
                      {l.file &&
                        (l.file.type.startsWith("image/") ? (
                          <a
                            href={l.localUrl ?? chatFileUrl(circleId, l.file.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="bubble-photo"
                          >
                            <img
                              src={l.localUrl ?? chatFileUrl(circleId, l.file.id)}
                              alt={l.file.name}
                              loading="lazy"
                            />
                          </a>
                        ) : (
                          <a
                            href={l.file.id === "local" ? undefined : chatFileUrl(circleId, l.file.id)}
                            download={l.file.name}
                            className="bubble-doc"
                          >
                            <span aria-hidden className="bubble-doc-icon">
                              <Icon name="file" size={18} />
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate font-semibold">{l.file.name}</span>
                              <span className="block text-[12px] opacity-75">PDF · {fileSize(l.file.size)}</span>
                            </span>
                          </a>
                        ))}
                      {l.body && <p className="whitespace-pre-wrap break-words">{l.body}</p>}
                    </div>
                    {(last || l.state) && (
                      <p className="chat-meta">
                        {l.state === "sending" ? (
                          t("Sending")
                        ) : l.state === "failed" ? (
                          <button
                            type="button"
                            className="chat-retry"
                            onClick={() => void submit(l.body, l.id, l.retry ?? null)}
                          >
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
      <div ref={end} aria-hidden />
      <p className="chat-typing" aria-live="polite">
        {typing.length === 1
          ? t("{name} is typing", { name: typing[0]! })
          : typing.length > 1
            ? t("{n} people are typing", { n: typing.length })
            : ""}
      </p>
      {attach && (
        <div className="chat-attach">
          {attach.type.startsWith("image/") ? (
            <img src={`data:${attach.type};base64,${attach.base64}`} alt="" className="chat-attach-thumb" />
          ) : (
            <span aria-hidden className="bubble-doc-icon">
              <Icon name="file" size={18} />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold text-[13.5px] text-ink">{attach.name}</span>
            <span className="block text-[12px] text-muted">{fileSize(attach.size)}</span>
          </span>
          <button type="button" aria-label={t("Remove")} onClick={() => setAttach(null)} className="chat-attach-x">
            <Icon name="x" size={15} />
          </button>
        </div>
      )}
      <form
        className="chat-compose"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(draft);
        }}
      >
        <input
          ref={picker}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => void pick(e.target.files?.[0])}
        />
        <button
          type="button"
          aria-label={t("Add a photo or PDF")}
          className="chat-clip"
          onClick={() => picker.current?.click()}
        >
          <Icon name="clip" size={19} />
        </button>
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
        <button type="submit" aria-label={t("Send")} className="chat-send" disabled={!draft.trim() && !attach}>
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
