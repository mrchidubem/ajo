import type { ChatFileDto, CircleDetailDto, MessageDto, WallPostDto } from "@ajo/shared";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { chatFileUrl, fileBase64, fileSize } from "../lib/chat-files";
import { clock, dayShort, firstName, lagosDay, todayInLagos, weekdayLong } from "../lib/format";
import { useLang } from "../lib/lang";
import { useCircleLive } from "../lib/live";
import { shrinkImage } from "../lib/media";
import { useMe } from "../lib/session";
import { useQuery } from "../lib/use-query";
import { Avatar, errorText, Icon, Loaded } from "../ui";
import { monogram } from "./circle-card";

/** One line in a conversation, whichever kind it is. */
type Line = {
  id: string;
  /** Kept the same while it sends and once it has gone, so the bubble doesn't jump. */
  key: string;
  fromId: string;
  name: string;
  hasPhoto: boolean;
  body: string;
  at: string;
  mine: boolean;
  canRemove?: boolean;
  file?: ChatFileDto | null;
  localUrl?: string;
  /** Private chats only: when the other person opened it. */
  readAt?: string | null;
  state?: "sending" | "failed";
  retry?: Attach | null;
};
type Attach = { name: string; type: string; base64: string; size: number };

const TYPING_MS = 4000;
/** Messages from one person closer together than this sit in one group, under one name. */
const GROUP_MS = 5 * 60_000;
const VOICE_LIMIT_S = 120;
const STICKERS = [
  "🙏",
  "🎉",
  "💰",
  "✅",
  "👏",
  "❤️",
  "😂",
  "🔥",
  "👍",
  "🙌",
  "😎",
  "🥳",
  "💪",
  "🤝",
  "😊",
  "🎯",
  "💯",
  "⏰",
  "📌",
  "🙂",
  "😅",
  "🤲",
  "✨",
  "🫶",
];
/** A message of one to three emoji only is shown large, like a sticker. */
const ONLY_EMOJI = /^(?:\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*\s*){1,3}$/u;

/** The page scrolls, never a frame inside it, so "the newest message" is the end of the page. */
const toEnd = (behavior: ScrollBehavior) => window.scrollTo({ top: document.documentElement.scrollHeight, behavior });

/**
 * The circle's chat: everyone together, and a private chat with anyone in it. Live: what anyone writes arrives
 * at once, with who's typing, and "Seen" on private messages. Nothing needs a refresh.
 */
export function MessagesTab({ d, id }: { d: CircleDetailDto; id: string }) {
  const { t } = useLang();
  const me = useMe();
  const wall = useQuery<{ posts: WallPostDto[] }>(`/circles/${id}/wall`);
  const messages = useQuery<{ messages: MessageDto[] }>(`/circles/${id}/messages`);
  const [typingAt, setTypingAt] = useState<Record<string, { at: number; to?: string }>>({});
  const [now, setNow] = useState(Date.now());
  const canManage = d.circle.canManage;
  const addPost = (p: WallPostDto) =>
    wall.update((w) =>
      w.posts.some((x) => x.id === p.id)
        ? w
        : { posts: [{ ...p, mine: p.fromId === me.id, canRemove: p.fromId === me.id || canManage }, ...w.posts] },
    );
  const addMessage = (m: MessageDto) =>
    messages.update((x) =>
      x.messages.some((y) => y.id === m.id) ? x : { messages: [...x.messages, { ...m, mine: m.fromId === me.id }] },
    );
  const openWith = useRef("");
  const live = useCircleLive(id, (s) => {
    if (s.kind === "wall") {
      if (s.post) addPost(s.post);
      else void wall.reload();
    } else if (s.kind === "messages") {
      if (!s.message) return void messages.reload();
      addMessage(s.message);
      // a message to you, arriving while that person's private chat is open, counts as seen
      if (s.message.toId === me.id && openWith.current === s.message.fromId) void messages.reload();
    } else if (s.kind === "read")
      messages.update((x) => ({
        messages: x.messages.map((m) =>
          m.mine && m.toId === s.by && !m.readAt ? { ...m, readAt: new Date().toISOString() } : m,
        ),
      }));
    else if (s.kind === "typing") setTypingAt((x) => ({ ...x, [s.userId]: { at: Date.now(), to: s.to } }));
  });
  // "typing" fades on its own
  useEffect(() => {
    const k = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(k);
  }, []);
  const [params, setParams] = useSearchParams();
  const [find, setFind] = useState("");
  const others = d.members.filter((m) => !m.isMe);
  // "" is the whole circle; otherwise the person you're talking to. The address keeps it, so links and Back work.
  const withId = others.some((m) => m.userId === params.get("with")) ? (params.get("with") ?? "") : "";
  openWith.current = withId;
  useEffect(() => {
    if (withId && (messages.data?.messages ?? []).some((m) => m.fromId === withId && m.toId === me.id && !m.readAt)) {
      void messages.reload();
    }
  }, [withId, messages.data, messages.reload, me.id]);
  const open = (userId: string) => setParams(userId ? { with: userId } : {}, { replace: true });
  const person = others.find((m) => m.userId === withId);
  const typingFor = (to?: string) =>
    Object.entries(typingAt)
      .filter(([uid, x]) => uid !== me.id && now - x.at < TYPING_MS && (to ? x.to === me.id && uid === to : !x.to))
      .map(([uid]) => firstName(d.members.find((m) => m.userId === uid)?.name ?? ""))
      .filter(Boolean);

  const posts = wall.data?.posts ?? [];
  const rows = messages.data?.messages ?? [];
  const withPerson = (uid: string) =>
    rows
      .filter((m) => (m.fromId === uid && m.toId === me.id) || (m.fromId === me.id && m.toId === uid))
      .sort((a, b) => a.at.localeCompare(b.at));
  const when = (iso: string) => (lagosDay(iso) === todayInLagos() ? clock(iso) : dayShort(lagosDay(iso)));
  const said = (body: string, file?: ChatFileDto | null) =>
    body ||
    (file
      ? file.type.startsWith("audio/")
        ? t("Voice note")
        : file.type.startsWith("image/")
          ? t("Photo")
          : file.name
      : "");
  const group = monogram(d.circle.id, d.circle.name);
  const lastPost = posts[0];
  const q = find.trim().toLowerCase();
  const people = others
    .map((m) => ({ m, last: withPerson(m.userId).at(-1) }))
    // the people you talk to most recently come first; the rest keep the circle's order
    .sort((a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? ""))
    .filter(({ m }) => !q || m.name.toLowerCase().includes(q));
  const convos = [
    ...(!q || t("Everyone").toLowerCase().includes(q)
      ? [
          {
            key: "",
            name: t("Everyone"),
            short: t("Everyone"),
            avatar: (
              <span aria-hidden className="chat-group-av" style={{ background: group.colour }}>
                {group.letters}
              </span>
            ),
            preview: lastPost
              ? `${lastPost.mine ? t("You") : firstName(lastPost.fromName)}: ${said(lastPost.body, lastPost.file)}`
              : t("Say hello to the circle"),
            at: lastPost?.at,
            typing: typingFor().length > 0,
          },
        ]
      : []),
    ...people.map(({ m, last }) => ({
      key: m.userId,
      name: m.name,
      short: firstName(m.name),
      avatar: <Avatar name={m.name} photoOf={m.hasPhoto ? m.userId : null} size={38} />,
      preview: last ? `${last.mine ? `${t("You")}: ` : ""}${said(last.body, last.file)}` : t("Write privately"),
      at: last?.at,
      typing: typingFor(m.userId).length > 0,
    })),
  ];
  const upload = (name: string, base64: string) => api.post<ChatFileDto>(`/circles/${id}/files`, { name, base64 });

  return (
    <div className="chat-layout">
      <div className="chat-side">
        {others.length > 5 && (
          <label className="chat-find">
            <Icon name="search" size={15} />
            <input
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder={t("Find someone")}
              aria-label={t("Find someone")}
            />
          </label>
        )}
        <nav aria-label={t("Conversations")} className="chat-list">
          {convos.map((c) => (
            <button
              key={c.key || "everyone"}
              type="button"
              aria-current={withId === c.key ? "true" : undefined}
              onClick={() => open(c.key)}
              className={`chat-convo ${withId === c.key ? "on" : ""}`}
            >
              {c.avatar}
              <span className="chat-convo-text">
                <span className="chat-convo-name">
                  <span className="chat-convo-full">{c.name}</span>
                  <span className="chat-convo-short">{c.short}</span>
                </span>
                <span className={`chat-convo-preview ${c.typing ? "typing" : ""}`}>
                  {c.typing ? t("typing…") : c.preview}
                </span>
              </span>
              {c.at && <span className="chat-convo-time">{when(c.at)}</span>}
            </button>
          ))}
          {!convos.length && <p className="chat-none">{t("Nobody by that name in this circle.")}</p>}
        </nav>
      </div>
      <section className="min-w-0">
        {!person ? (
          <Loaded query={wall}>
            {({ posts: list }) => (
              <Thread
                key="everyone"
                title={t("Everyone in {circle}", { circle: d.circle.name })}
                sub={t("Everyone in the circle sees this.")}
                typing={typingFor()}
                onType={() => live.typing()}
                lines={list
                  .map((p) => ({
                    id: p.id,
                    key: p.id,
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
                  const p = await api.post<WallPostDto>(`/circles/${id}/wall`, { body, fileId });
                  addPost(p);
                  return p.id;
                }}
                remove={async (postId) => {
                  await api.post(`/circles/${id}/wall/${postId}/remove`);
                  wall.update((w) => ({ posts: w.posts.filter((p) => p.id !== postId) }));
                }}
                upload={upload}
                circleId={id}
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
                typing={typingFor(person.userId)}
                onType={() => live.typing(person.userId)}
                lines={withPerson(person.userId).map((m) => ({
                  id: m.id,
                  key: m.id,
                  fromId: m.fromId,
                  name: m.fromName,
                  hasPhoto: m.mine ? me.hasPhoto : person.hasPhoto,
                  body: m.body,
                  at: m.at,
                  mine: m.mine,
                  file: m.file,
                  readAt: m.readAt ?? null,
                }))}
                placeholder={t("Message {name}", { name: firstName(person.name) })}
                empty={t("No messages yet. Only the two of you will see what you write here.")}
                send={async (body, fileId) => {
                  const m = await api.post<MessageDto>(`/circles/${id}/messages`, {
                    body,
                    toUserId: person.userId,
                    fileId,
                  });
                  addMessage(m);
                  return m.id;
                }}
                upload={upload}
                circleId={id}
                privateChat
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

/** A voice note: play, pause, and how far along it is. */
function VoiceNote({ src, mine }: { src: string; mine: boolean }) {
  const { t } = useLang();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  return (
    <span className={`voice ${mine ? "mine" : ""}`}>
      <button
        type="button"
        aria-label={playing ? t("Pause") : t("Play")}
        className="voice-play"
        onClick={() => {
          const a = audio.current;
          if (!a) return;
          if (a.paused) void a.play();
          else a.pause();
        }}
      >
        <Icon name={playing ? "pause" : "play"} size={15} />
      </button>
      <span className="voice-bar" aria-hidden>
        <span style={{ width: `${length ? (at / length) * 100 : 0}%` }} />
      </span>
      <span className="voice-time">{mmss(playing || at ? at : length)}</span>
      {/* biome-ignore lint/a11y/useMediaCaption: a voice note has no captions to give */}
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setAt(0);
        }}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration);
        }}
        onDurationChange={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration);
        }}
      />
    </span>
  );
}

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
  privateChat = false,
}: {
  title: string;
  sub: string;
  typing?: string[];
  onType?: () => void;
  lines: Line[];
  placeholder: string;
  empty: string;
  /** Sends, and answers with the id the server gave it. */
  send: (body: string, fileId?: string) => Promise<string>;
  upload: (name: string, base64: string) => Promise<ChatFileDto>;
  circleId: string;
  remove?: (id: string) => Promise<void>;
  privateChat?: boolean;
}) {
  const { t } = useLang();
  const me = useMe();
  const [draft, setDraft] = useState("");
  const [outbox, setOutbox] = useState<Line[]>([]);
  // a message that has gone keeps the key it had while sending, so its bubble stays put
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [attach, setAttach] = useState<Attach | null>(null);
  const [stickers, setStickers] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const pendingOutbox = outbox.filter(
    (o) =>
      o.state === "failed" ||
      !lines.some(
        (l) =>
          l.mine &&
          l.body === o.body &&
          ((o.file && l.file?.name === o.file.name) || (!o.file && !l.file)) &&
          Math.abs(Date.parse(l.at) - Date.parse(o.at)) < 15_000,
      ),
  );
  const all = [...lines.map((l) => ({ ...l, key: keys[l.id] ?? l.key })), ...pendingOutbox];

  // opening on a phone shows the newest message; when something new arrives near the end, it slides into view
  const opened = useRef(false);
  const count = all.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new message is what moves the view
  useLayoutEffect(() => {
    const first = !opened.current;
    opened.current = true;
    const nearEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 260;
    if (first ? window.innerWidth < 1024 : nearEnd) toEnd(first ? "auto" : "smooth");
  }, [count]);
  // the box grows with what is written, with no scrollbar until five lines
  // biome-ignore lint/correctness/useExhaustiveDependencies: the text is what changes the height to measure
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    const full = el.scrollHeight + el.offsetHeight - el.clientHeight;
    el.style.height = `${Math.min(full, 132)}px`;
    el.style.overflowY = full > 132 ? "auto" : "hidden";
  }, [draft]);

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
        setError(t("Send a photo, a PDF or a voice note, up to 2 MB."));
      }
    } catch {
      setError(t("That file is too large. The limit is 2 MB."));
    }
  };

  const submit = async (body: string, retry?: Line, given?: Attach | null) => {
    const text = body.trim();
    const file = retry ? (retry.retry ?? null) : (given ?? attach);
    if (!text && !file) return;
    setError("");
    setStickers(false);
    const key = retry?.key ?? `out-${Date.now()}`;
    const line: Line = {
      id: key,
      key,
      fromId: me.id,
      name: me.name,
      hasPhoto: false,
      body: text,
      at: new Date().toISOString(),
      mine: true,
      state: "sending",
      file: file ? { id: "local", name: file.name, type: file.type, size: file.size } : null,
      localUrl: file && !file.type.startsWith("application/") ? `data:${file.type};base64,${file.base64}` : undefined,
      retry: file,
    };
    setOutbox((o) => [...o.filter((x) => x.key !== key), line]);
    if (!retry && !given) {
      setDraft("");
      setAttach(null);
    }
    requestAnimationFrame(() => toEnd("smooth"));
    try {
      const sent = file ? await upload(file.name, file.base64) : null;
      const realId = await send(text, sent?.id);
      // the real message takes the pending one's place, under the same key
      setKeys((k) => ({ ...k, [realId]: key }));
      setOutbox((o) => o.filter((x) => x.key !== key));
    } catch (e) {
      setOutbox((o) => o.map((x) => (x.key === key ? { ...x, state: "failed" } : x)));
      setError(t(errorText(e)));
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit(draft);
    }
  };

  // ---- voice notes: tap the microphone, speak, tap send (or the cross to throw it away) ----
  const [rec, setRec] = useState<{ started: number } | null>(null);
  const [recNow, setRecNow] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const keep = useRef(false);
  const stopRecording = (sendIt: boolean) => {
    keep.current = sendIt;
    recorder.current?.stop();
    recorder.current = null;
    setRec(null);
  };
  useEffect(() => {
    if (!rec) return;
    const k = setInterval(() => {
      setRecNow(Date.now());
      if (Date.now() - rec.started > VOICE_LIMIT_S * 1000) {
        keep.current = true;
        recorder.current?.stop();
        recorder.current = null;
        setRec(null);
      }
    }, 250);
    return () => clearInterval(k);
  }, [rec]);
  const startRecording = async () => {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((x) =>
        MediaRecorder.isTypeSupported(x),
      );
      const r = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48_000 } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.current.push(e.data);
      };
      r.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        if (!keep.current) return;
        const blob = new Blob(chunks.current, { type: r.mimeType });
        const ext = r.mimeType.includes("mp4") ? "m4a" : r.mimeType.includes("ogg") ? "ogg" : "webm";
        void fileBase64(blob).then((base64) =>
          submit("", undefined, {
            name: `voice-note.${ext}`,
            type: r.mimeType.split(";")[0] ?? "audio/webm",
            base64,
            size: blob.size,
          }),
        );
      };
      recorder.current = r;
      r.start();
      setRec({ started: Date.now() });
      setRecNow(Date.now());
    } catch {
      setError(t("Ajo can't use your microphone. Allow it in your browser, then try again."));
    }
  };
  const recSeconds = rec ? Math.max(0, Math.floor((recNow - rec.started) / 1000)) : 0;

  let lastDay = "";
  const lastMine = [...all].reverse().find((l) => l.mine && !l.state);
  return (
    <div className="chat-panel">
      <header className="chat-head">
        <div className="min-w-0">
          <h2 className="truncate font-semibold text-[15px] text-ink">{title}</h2>
          <p className={`truncate text-[12.5px] ${typing.length && privateChat ? "text-hot" : "text-muted"}`}>
            {typing.length && privateChat ? t("typing…") : sub}
          </p>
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
            const big = !l.file && ONLY_EMOJI.test(l.body.trim());
            const src = l.file ? (l.localUrl ?? chatFileUrl(circleId, l.file.id)) : "";
            const kind = l.file?.type.startsWith("image/")
              ? "photo"
              : l.file?.type.startsWith("audio/")
                ? "voice"
                : l.file
                  ? "doc"
                  : "";
            return (
              <div key={l.key}>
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
                    {first && !l.mine && !privateChat && <p className="chat-name">{l.name}</p>}
                    <div
                      className={`bubble ${l.mine ? "mine" : ""} ${l.state ?? ""} ${kind === "photo" ? "has-photo" : ""} ${big ? "emoji" : ""}`}
                    >
                      {kind === "photo" && l.file && (
                        <a href={src} target="_blank" rel="noreferrer" className="bubble-photo">
                          <img src={src} alt={l.file.name} loading="lazy" />
                        </a>
                      )}
                      {kind === "voice" && <VoiceNote src={src} mine={l.mine} />}
                      {kind === "doc" && l.file && (
                        <a href={l.file.id === "local" ? undefined : src} download={l.file.name} className="bubble-doc">
                          <span aria-hidden className="bubble-doc-icon">
                            <Icon name="file" size={18} />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate font-semibold">{l.file.name}</span>
                            <span className="block text-[12px] opacity-75">PDF · {fileSize(l.file.size)}</span>
                          </span>
                        </a>
                      )}
                      {l.body && <p className="whitespace-pre-wrap break-words">{l.body}</p>}
                    </div>
                    {(last || l.state) && (
                      <p className="chat-meta">
                        {l.state === "failed" ? (
                          <button type="button" className="chat-retry" onClick={() => void submit(l.body, l)}>
                            {t("Not sent. Tap to try again")}
                          </button>
                        ) : (
                          <>
                            <span>{clock(l.at)}</span>
                            {l.mine &&
                              (l.state === "sending" ? (
                                <Icon name="clock" size={12} className="chat-tick" />
                              ) : (
                                <Icon
                                  name={privateChat ? "checks" : "check"}
                                  size={14}
                                  className={`chat-tick ${privateChat && l.readAt ? "seen" : ""}`}
                                />
                              ))}
                            {privateChat && l.mine && !l.state && l.key === lastMine?.key && l.readAt && (
                              <span className="chat-seen">{t("Seen")}</span>
                            )}
                          </>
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
        {typing.length > 0 && (
          <div className="chat-row first">
            <span className="chat-avatar" />
            <div className="chat-stack">
              {!privateChat && (
                <p className="chat-name">
                  {typing.length === 1
                    ? t("{name} is typing", { name: typing[0]! })
                    : t("{n} people are typing", { n: typing.length })}
                </p>
              )}
              <div className="bubble typing-dots" role="status" aria-label={t("typing…")}>
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>
        )}
      </div>
      {stickers && (
        <div className="chat-stickers">
          {STICKERS.map((s) => (
            <button key={s} type="button" onClick={() => void submit(s)} aria-label={s}>
              {s}
            </button>
          ))}
        </div>
      )}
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
      {rec ? (
        <div className="chat-compose recording">
          <button
            type="button"
            aria-label={t("Throw it away")}
            className="chat-clip"
            onClick={() => stopRecording(false)}
          >
            <Icon name="x" size={18} />
          </button>
          <span className="rec-dot" aria-hidden />
          <span className="rec-time">
            {Math.floor(recSeconds / 60)}:{String(recSeconds % 60).padStart(2, "0")}
          </span>
          <span className="rec-hint">{t("Recording. Tap send when you're done.")}</span>
          <button type="button" aria-label={t("Send")} className="chat-send go" onClick={() => stopRecording(true)}>
            <Icon name="arrow" size={17} />
          </button>
        </div>
      ) : (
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
            aria-label={t("Add a photo or PDF")}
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
          <button
            type="button"
            aria-label={t("Stickers")}
            aria-expanded={stickers}
            className={`chat-clip ${stickers ? "on" : ""}`}
            onClick={() => setStickers((x) => !x)}
          >
            <Icon name="smile" size={19} />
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
          {draft.trim() || attach ? (
            <button type="submit" aria-label={t("Send")} className="chat-send go">
              <Icon name="arrow" size={17} />
            </button>
          ) : (
            <button
              type="button"
              aria-label={t("Record a voice note")}
              className="chat-send"
              onClick={() => void startRecording()}
            >
              <Icon name="mic" size={18} />
            </button>
          )}
        </form>
      )}
      {error && (
        <p role="alert" className="chat-error">
          {error}
        </p>
      )}
    </div>
  );
}
