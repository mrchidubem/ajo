// Money rules, used by the API and shown to members before anyone pays. Pure sums, in kobo.

/** Paystack's published local rate, checked 2026-11: 1.5% + ₦100 (₦100 waived under ₦2,500), capped at ₦2,000. */
export const paystackFeeMinor = (chargeMinor: number) => {
  const percent = Math.ceil((chargeMinor * 15) / 1000);
  return Math.min(percent + (chargeMinor >= 250_000 ? 10_000 : 0), 200_000);
};

/** Ajo's own charge: 0.5%, never more than ₦500. */
export const ajoFeeMinor = (amountMinor: number) => Math.min(Math.ceil((amountMinor * 5) / 1000), 50_000);

/**
 * The payment fee switch. Off: a member pays exactly the contribution, and Ajo carries Paystack's charge
 * (it lands in provider_fees). On: the fee below is added on top. Flip to true to charge it again.
 */
export const PAYMENT_FEE_ON = false;

/** What a member pays on top of their contribution, shown before they pay. Zero while the switch is off. */
export const paymentFeeMinor = (amountMinor: number) => (PAYMENT_FEE_ON ? feeOnTopMinor(amountMinor) : 0);

/**
 * The fee when the switch is on: the smallest fee that still leaves the whole contribution and Ajo's
 * charge after Paystack takes its share.
 */
export function feeOnTopMinor(amountMinor: number) {
  const wanted = amountMinor + ajoFeeMinor(amountMinor);
  let charge = wanted;
  for (;;) {
    const short = wanted - (charge - paystackFeeMinor(charge));
    if (short <= 0) return charge - amountMinor;
    charge += short;
  }
}

/**
 * How much of a pot waits behind while the person receiving it still has payments to make.
 * Never more than they still owe, so it only ever protects, and it comes home as they pay.
 */
export const holdbackMinor = (potMinor: number, pct: number, stillOwedMinor: number) =>
  Math.max(0, Math.min(Math.floor((potMinor * pct) / 100), stillOwedMinor));

export const HOLDBACK_CHOICES = [0, 10, 20, 30] as const;
export const DEFAULT_GRACE_DAYS = 3;
export const DEFAULT_HOLDBACK_PCT = 20;

/** The pot planner: what each person must put in, per round, for a pot of at least the target. */
export const contributionForPot = (targetMinor: number, members: number) => Math.ceil(targetMinor / members);

/** Rounds possible between two plain dates, counting the first. */
export function roundsBetween(fromDay: string, toDay: string, frequency: "weekly" | "monthly") {
  const from = new Date(`${fromDay}T00:00:00Z`).getTime();
  const to = new Date(`${toDay}T00:00:00Z`).getTime();
  if (to < from) return 0;
  if (frequency === "weekly") return Math.floor((to - from) / (7 * 86_400_000)) + 1;
  const a = new Date(from);
  const b = new Date(to);
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  return (b.getUTCDate() >= a.getUTCDate() ? months : months - 1) + 1;
}

/** Only the first letters of a name's parts after the first, for anything a stranger can see. */
export const maskedName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/);
  return [first ?? "", ...rest.map((r) => `${r[0] ?? ""}.`)].join(" ").trim();
};

/** The exact text a sealed book line is hashed from. The browser rebuilds the chain from this and nothing else. */
export const sealText = (prevHash: string, canon: string) => `${prevHash}\n${canon}`;
export const genesisHash = (circleId: string) => `genesis:${circleId}`;

/** The early turns: the first half of the circle, who collect before they have paid in half of the pot. */
export const earlyTurnCount = (members: number) => Math.floor(members / 2);

/** Unstarted circles: at most this many owned at once, so nobody's list fills with circles that never ran. */
export const MAX_UNSTARTED = 5;
/** Days after a missed start date: the owner is reminded once, then Ajo closes the circle. */
export const START_NUDGE_DAYS = 7;
export const START_CLOSE_DAYS = 30;
