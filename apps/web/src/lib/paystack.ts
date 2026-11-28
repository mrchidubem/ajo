import type { StartPaymentDto } from "@ajo/shared";

/**
 * Paystack's pop-up: their checkout opens over Ajo, so nobody leaves the app to pay.
 * The pop-up's "done" proves nothing on its own; the server asks Paystack before anything counts.
 */
const SCRIPT = "https://js.paystack.co/v2/inline.js";
const LOAD_LIMIT_MS = 8000;

type Callbacks = {
  onSuccess?: (tx: unknown) => void;
  onCancel?: () => void;
  onLoad?: () => void;
  onError?: (e: unknown) => void;
};
type Pop = { resumeTransaction(accessCode: string, callbacks: Callbacks): unknown };
type PopClass = new () => Pop;

let loading: Promise<PopClass> | null = null;

/** Loads the script once. Safe to call early (when a pay sheet opens) so the pop-up is ready on the first press. */
export function loadPaystack(): Promise<PopClass> {
  if (loading) return loading;
  const w = window as unknown as { PaystackPop?: PopClass };
  loading = new Promise<PopClass>((resolve, reject) => {
    if (w.PaystackPop) return resolve(w.PaystackPop);
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    const timer = setTimeout(() => reject(new Error("Paystack took too long to load")), LOAD_LIMIT_MS);
    s.onload = () => {
      clearTimeout(timer);
      if (w.PaystackPop) resolve(w.PaystackPop);
      else reject(new Error("Paystack did not start"));
    };
    s.onerror = () => {
      clearTimeout(timer);
      s.remove();
      reject(new Error("Paystack could not load"));
    };
    document.head.append(s);
  });
  // a failed load can be tried again next time
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

/** Never settles: the browser is leaving for Paystack's own page, so the button stays busy. */
const leaveFor = (url: string) => {
  window.location.assign(url);
  return new Promise<never>(() => {});
};

/**
 * Opens the checkout. "done" when Paystack's pop-up says it went through, "closed" when the member closes it.
 * When the pop-up can't open (no code, script blocked or offline), it goes to Paystack's page instead,
 * which returns to the same "checking" screen.
 */
export async function openCheckout(start: Pick<StartPaymentDto, "authorizationUrl" | "accessCode">) {
  const code = start.accessCode;
  if (!code) return leaveFor(start.authorizationUrl);
  let Paystack: PopClass;
  try {
    Paystack = await loadPaystack();
  } catch {
    return leaveFor(start.authorizationUrl);
  }
  return new Promise<"done" | "closed">((resolve) => {
    new Paystack().resumeTransaction(code, {
      onSuccess: () => resolve("done"),
      onCancel: () => resolve("closed"),
      onError: () => void leaveFor(start.authorizationUrl),
    });
  });
}
