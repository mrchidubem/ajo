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
  if (a.kind === "wall") return t("{who} wrote on the wall", { who: a.who });
  if (a.kind === "nudge") return t("{who} reminded you to pay {amount}", { who: a.who, amount: naira(a.amountMinor) });
  if (a.kind === "again") return t("{who} is running {circle} again", { who: a.who, circle: a.circle });
  return t("{who} joined", { who: a.who });
}

/** What happened, in a few words, beside the person's name. */
export function activityAction(a: ActivityRowDto, t: T) {
  if (a.kind === "paid") return t("Paid for cycle {n}", { n: a.number });
  if (a.kind === "received") return t("Received the pot");
  if (a.kind === "left") return t("Left the circle");
  if (a.kind === "wall") return t("Wrote on the wall");
  if (a.kind === "nudge") return t("Reminded you to pay");
  if (a.kind === "again") return t("Is running it again");
  return t("Joined the circle");
}
/** The small badge on the avatar: its icon and its colour (fixed colours, clear in light and dark). */
export const activityBadge = (kind: string) =>
  kind === "paid"
    ? { icon: "check", tone: "bg-[#213f91] text-white" }
    : kind === "received"
      ? { icon: "up", tone: "bg-[#213f91] text-white" }
      : kind === "nudge"
        ? { icon: "bell", tone: "bg-[#b45309] text-white" }
        : kind === "left"
          ? { icon: "x", tone: "bg-[#94a3b8] text-white" }
          : kind === "wall"
            ? { icon: "mail", tone: "bg-[#475569] text-white" }
            : kind === "again"
              ? { icon: "ring", tone: "bg-[#213f91] text-white" }
              : { icon: "plus", tone: "bg-[#475569] text-white" };

export const activityIcon = (kind: string) =>
  kind === "joined"
    ? "plus"
    : kind === "left"
      ? "x"
      : kind === "received" || kind === "again"
        ? "ring"
        : kind === "wall" || kind === "nudge"
          ? "bell"
          : "check";

/** Where a tap on this line goes. */
export const activityLink = (a: Pick<ActivityRowDto, "kind" | "circleId">) =>
  a.kind === "wall" ? `/circles/${a.circleId}/messages` : `/circles/${a.circleId}`;

/** Said when something new has happened, so every screen on view can show it. */
export const FRESH = "ajo:fresh";
