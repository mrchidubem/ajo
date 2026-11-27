import { useSyncExternalStore } from "react";

// How many reads are on their way right now. The thin bar at the top of the app shows while any are, so a
// slow network never looks like a frozen screen.
let count = 0;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

export const busy = {
  start() {
    count += 1;
    emit();
  },
  done() {
    count = Math.max(0, count - 1);
    emit();
  },
};

export const useBusy = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => count > 0,
  );
