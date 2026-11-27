// A hint only, so a trusted device goes to the unlock screen instead of the website. The device's real key is an
// HttpOnly cookie the page can't read, and the server decides; a wrong hint just shows the normal sign-in.
import { isDemo } from "./api";

const HINT = "ajo-quick-unlock";

export const quickUnlockHint = () => {
  if (isDemo) return false;
  try {
    return localStorage.getItem(HINT) === "1";
  } catch {
    return false;
  }
};

export const setQuickUnlockHint = (on: boolean) => {
  // the demo shares the real site's storage: it must never send real visitors to an unlock screen
  if (isDemo) return;
  try {
    if (on) localStorage.setItem(HINT, "1");
    else localStorage.removeItem(HINT);
  } catch {
    // no storage: the trusted device starts at the normal sign-in, and the PIN still works from there
  }
};

export type DeviceStatus = { trusted: false } | { trusted: true; name: string; fingerprint: boolean };
