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

// Signing out on purpose must look like signing out: for the rest of this visit the start page stays the start page
// instead of jumping to the PIN, which would sign the same person straight back in. A new visit asks for the PIN again.
const OUT = "ajo-signed-out";
export const markSignedOutHere = () => {
  try {
    sessionStorage.setItem(OUT, "1");
  } catch {
    // no storage: the start page may offer the PIN again, which is still a safe place to be
  }
};
export const signedOutHere = () => {
  try {
    return sessionStorage.getItem(OUT) === "1";
  } catch {
    return false;
  }
};
export const clearSignedOutHere = () => {
  try {
    sessionStorage.removeItem(OUT);
  } catch {
    // nothing to clear
  }
};

export type DeviceStatus = { trusted: false } | { trusted: true; name: string; fingerprint: boolean };
