// Things the browser does for itself: shrinking pictures, checking the book, speaking, and making the ring card.
import { type BookDto, sealText } from "@ajo/shared";

/** A picture from the phone, made small enough to send, as base64. Throws if it can't be read as a picture. */
export async function shrinkImage(file: File, maxSide: number, maxBytes: number) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.82, 0.7, 0.55, 0.4, 0.3, 0.2]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size <= maxBytes) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = "";
      for (const b of bytes) text += String.fromCharCode(b);
      return btoa(text);
    }
  }
  throw new Error("too large");
}

const sha256 = async (text: string) => {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
};
export const sealHash = (prev: string, canon: string) => sha256(sealText(prev, canon));

export type BookCheck = { ok: boolean; brokenAt: number | null; lines: number; tip: string | null };

/** This runs here, in the member's own browser: it trusts no answer from the server about whether the book is sound. */
export async function checkBook(book: Pick<BookDto, "genesis" | "lines">): Promise<BookCheck> {
  let prev = book.genesis;
  for (const line of book.lines) {
    if (line.prevHash !== prev || (await sealHash(prev, line.canon)) !== line.hash) {
      return { ok: false, brokenAt: line.seq, lines: book.lines.length, tip: prev };
    }
    prev = line.hash;
  }
  return { ok: true, brokenAt: null, lines: book.lines.length, tip: book.lines.at(-1)?.hash ?? null };
}

/** This device keeps the last seal it saw. If that line later reads differently, the book was rewritten. */
const SEEN = (circleId: string) => `ajo-seal-${circleId}`;
export function compareWithLastSeen(circleId: string, book: Pick<BookDto, "lines">) {
  try {
    const raw = localStorage.getItem(SEEN(circleId));
    const last = book.lines.at(-1);
    const seen = raw ? (JSON.parse(raw) as { seq: number; hash: string }) : null;
    const same = !seen || book.lines[seen.seq - 1]?.hash === seen.hash;
    if (same && last) localStorage.setItem(SEEN(circleId), JSON.stringify({ seq: last.seq, hash: last.hash }));
    return { seen, same };
  } catch {
    return { seen: null, same: true };
  }
}

const VOICE_LANG: Record<string, string[]> = {
  en: ["en-NG", "en-GB", "en"],
  pg: ["pcm", "en-NG", "en-GB", "en"],
  yo: ["yo"],
  ig: ["ig"],
  ha: ["ha"],
};
/** The phone's own voice, if it has one for this language. Nothing is sent anywhere. */
export function voiceFor(lang: string) {
  if (!("speechSynthesis" in window)) return null;
  const voices = speechSynthesis.getVoices();
  for (const code of VOICE_LANG[lang] ?? ["en"]) {
    const v = voices.find((x) => x.lang.toLowerCase().startsWith(code.toLowerCase()));
    if (v) return v;
  }
  return null;
}

/** A short, low thud, for the moment the stamp lands. Only ever played if the member switched sound on. */
export const SOUND_KEY = "ajo-sound";
export function soundOn() {
  try {
    return localStorage.getItem(SOUND_KEY) === "1";
  } catch {
    return false;
  }
}
export function stampSound() {
  if (!soundOn() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const Ctx = window.AudioContext;
  if (!Ctx) return;
  const a = new Ctx();
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.frequency.setValueAtTime(140, a.currentTime);
  osc.frequency.exponentialRampToValueAtTime(48, a.currentTime + 0.12);
  gain.gain.setValueAtTime(0.5, a.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.18);
  osc.connect(gain).connect(a.destination);
  osc.start();
  osc.stop(a.currentTime + 0.2);
}

/** Low-data mode: no moving parts and no large pictures. Follows the phone's own data saver unless the member says otherwise. */
const LOW_KEY = "ajo-low-data";
export function lowData() {
  try {
    const saved = localStorage.getItem(LOW_KEY);
    if (saved !== null) return saved === "1";
  } catch {
    // no storage: fall through to what the phone says
  }
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return c?.saveData === true;
}
export function applyLowData(on = lowData()) {
  document.documentElement.classList.toggle("low-data", on);
}
export function setLowData(on: boolean) {
  try {
    localStorage.setItem(LOW_KEY, on ? "1" : "0");
  } catch {
    // only this visit, then
  }
  applyLowData(on);
}

type CardInput = {
  circle: string;
  headline: string;
  amount: string;
  footer: string;
  names: { name: string; paid: boolean }[];
};
/** The ring as a picture, drawn here, to post in the group. It holds only what the group can already see. */
export async function ringCard(c: CardInput) {
  await document.fonts.ready;
  const size = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const x = canvas.getContext("2d")!;
  x.fillStyle = "#ffffff";
  x.fillRect(0, 0, size, size);
  const mid = size / 2;
  const radius = 380;
  x.strokeStyle = "#0d0d0d";
  x.lineWidth = 4;
  x.beginPath();
  x.arc(mid, mid, radius - 44, 0, Math.PI * 2);
  x.stroke();

  // each name on its own stretch of the ring: solid if paid, an outline if not
  const n = Math.max(1, c.names.length);
  c.names.forEach((member, i) => {
    const text = member.name.toUpperCase();
    const span = ((Math.PI * 2) / n) * 0.86;
    const start = (i / n) * Math.PI * 2 - Math.PI / 2 + ((Math.PI * 2) / n - span) / 2;
    const fontSize = Math.min(58, Math.floor((span * radius) / (text.length * 0.72)));
    x.font = `800 ${fontSize}px "Archivo Variable", Arial, sans-serif`;
    x.textBaseline = "middle";
    x.textAlign = "center";
    const letters = [...text];
    const widths = letters.map((l) => x.measureText(l).width);
    const total = widths.reduce((a, w) => a + w, 0);
    const gap = Math.max(0, (span * radius - total) / Math.max(1, letters.length - 1));
    let at = start;
    letters.forEach((letter, li) => {
      const w = widths[li]!;
      const angle = at + w / 2 / radius;
      x.save();
      x.translate(mid + radius * Math.cos(angle), mid + radius * Math.sin(angle));
      x.rotate(angle + Math.PI / 2);
      if (member.paid) {
        x.fillStyle = "#0d0d0d";
        x.fillText(letter, 0, 0);
      } else {
        x.strokeStyle = "#c9320f";
        x.lineWidth = 2;
        x.strokeText(letter, 0, 0);
      }
      x.restore();
      at += (w + gap) / radius;
    });
  });

  x.textAlign = "center";
  x.fillStyle = "#5f5f64";
  x.font = '400 30px "Courier Prime", Consolas, monospace';
  x.fillText(c.headline, mid, mid - 100, 560);
  x.fillStyle = "#0d0d0d";
  x.font = '800 110px "Archivo Variable", Arial, sans-serif';
  x.fillText(c.amount, mid, mid, 600);
  x.font = '700 40px "Archivo Variable", Arial, sans-serif';
  x.fillText(c.circle, mid, mid + 90, 560);
  x.fillStyle = "#5f5f64";
  x.font = '400 26px "Courier Prime", Consolas, monospace';
  x.fillText(c.footer, mid, mid + 150, 560);
  x.fillStyle = "#0d0d0d";
  x.font = '800 44px "Archivo Variable", Arial, sans-serif';
  x.textAlign = "left";
  x.fillText("ajo", 44, size - 54);
  x.fillStyle = "#c9320f";
  x.fillText(".", 44 + x.measureText("ajo").width, size - 54);
  return new Promise<Blob>((done, fail) =>
    canvas.toBlob((b) => (b ? done(b) : fail(new Error("no picture"))), "image/png"),
  );
}

/** The phone's own share sheet if it has one, otherwise a download. */
export async function sharePicture(blob: Blob, filename: string, text: string) {
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return "shared" as const;
    } catch {
      return "cancelled" as const;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return "saved" as const;
}
export const whatsAppLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
