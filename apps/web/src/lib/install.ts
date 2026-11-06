import { useSyncExternalStore } from "react";
import { isInstalled, isIphone } from "./push";

// Putting Ajo on a phone. Chrome offers it through an event we keep until the member taps; an iPhone has no such
// thing, so all we can do there is show the steps.

type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };

let offered: InstallEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const tell = () => {
  for (const fn of listeners) fn();
};

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  offered = e as InstallEvent;
  tell();
});
window.addEventListener("appinstalled", () => {
  offered = null;
  installed = true;
  tell();
});

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export function useInstall() {
  const can = useSyncExternalStore(subscribe, () => offered !== null);
  const done = useSyncExternalStore(subscribe, () => installed || isInstalled());
  return {
    done,
    /** Chrome can do it with one tap. */
    can,
    /** On an iPhone we can only show the steps. */
    iphone: isIphone() && !done,
    install: async () => {
      if (!offered) return;
      await offered.prompt();
      await offered.userChoice;
      offered = null;
      tell();
    },
  };
}
