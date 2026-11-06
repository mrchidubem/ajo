import type { ActivityRowDto } from "@ajo/shared";
import { naira } from "./format";
import type { useLang } from "./lang";

type T = ReturnType<typeof useLang>["t"];

/** One line of what happened, in the reader's language. */
export function activityTitle(a: ActivityRowDto, t: T) {
  if (a.kind === "paid")
    return t("{who} paid {amount} for cycle {n}", { who: a.who, amount: naira(a.amountMinor), n: a.number });
  if (a.kind === "received") return t("{amount} sent to {who}", { who: a.who, amount: naira(a.amountMinor) });
  if (a.kind === "left") return t("{who} left", { who: a.who });
  return t("{who} joined", { who: a.who });
}

export const activityIcon = (kind: string) =>
  kind === "joined" ? "plus" : kind === "left" ? "x" : kind === "received" ? "ring" : "check";

/** Said when something new has happened, so every screen on view can show it. */
export const FRESH = "ajo:fresh";
