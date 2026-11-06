import { api, isDemo } from "./api";

// Phone alerts: this browser's half. The phone's own push service carries the message, and sw.js shows it.

export type PhoneAlerts = "unsupported" | "needs-install" | "not-offered" | "blocked" | "off" | "on";

export const isIphone = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const bytes = (b64url: string) => {
  const raw = atob(
    b64url
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(b64url.length / 4) * 4, "="),
  );
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

let demoOn = false;

export async function phoneAlerts(): Promise<{ state: PhoneAlerts; key: string | null }> {
  if (isDemo) return { state: demoOn ? "on" : "off", key: "demo" };
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  // an iPhone offers push only to a web app on its home screen, and until then hides the whole feature
  if (!supported) return { state: isIphone() && !isInstalled() ? "needs-install" : "unsupported", key: null };
  const { publicKey } = await api.get<{ publicKey: string | null }>("/me/push");
  if (!publicKey) return { state: "not-offered", key: null };
  if (Notification.permission === "denied") return { state: "blocked", key: publicKey };
  const registration = await navigator.serviceWorker.ready;
  const held = await registration.pushManager.getSubscription();
  return { state: held ? "on" : "off", key: publicKey };
}

/** Only ever from a tap: browsers refuse anything else, and asking out of nowhere is rude. */
export async function turnOnAlerts(key: string) {
  if (isDemo) {
    demoOn = true;
    return true;
  }
  if ((await Notification.requestPermission()) !== "granted") return false;
  const registration = await navigator.serviceWorker.ready;
  const held = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes(key) as BufferSource,
  });
  const { endpoint, keys } = held.toJSON();
  await api.post("/me/push", { endpoint, p256dh: keys?.p256dh, auth: keys?.auth });
  return true;
}

export async function turnOffAlerts() {
  if (isDemo) {
    demoOn = false;
    return;
  }
  const registration = await navigator.serviceWorker.ready;
  const held = await registration.pushManager.getSubscription();
  if (!held) return;
  await api.post("/me/push/off", { endpoint: held.endpoint }).catch(() => {});
  await held.unsubscribe();
}
