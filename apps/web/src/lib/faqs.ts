import { PAYMENT_FEE_ON } from "@ajo/shared/rules";
import type { useLang } from "./lang";

/** The straight answers about money. Help, search and the website all read this list. */
export const faqs = (t: ReturnType<typeof useLang>["t"]): [string, string][] => [
  [
    t("What happens if someone doesn't pay?"),
    t(
      "Everyone gets a few days of grace. After that the pot goes out with what is really there. Part of each early pot is held back until that person finishes paying, and it covers them first if they stop. Anything more is a debt to whoever was short: it comes out of the debtor's own pot, and they can't join another circle until it's paid.",
    ),
  ],
  [
    t("Can I be charged twice by pressing Pay twice?"),
    t(
      "No. Pressing again brings back the same payment. If a charge ever does go through twice, it isn't counted in the circle, and it is flagged for a refund.",
    ),
  ],
  [
    t("Who holds the money?"),
    t(
      "In this version, nobody. Ajo runs in Paystack test mode, so no real money moves. A live launch would need a licensed payments partner.",
    ),
  ],
  [
    t("Can the owner change the rules after we start?"),
    t(
      "No. The amount and the rules are fixed once a circle starts. The order only changes if the people affected agree, or the circle votes, and everyone is told.",
    ),
  ],
  [
    t("What if a payout fails?"),
    t(
      "The money goes back to the pool, the owner is told, and Ajo tries again with the same reference, so it can't be paid twice.",
    ),
  ],
  PAYMENT_FEE_ON
    ? [
        t("What does the fee pay for?"),
        t(
          "Paystack's charge for moving your money, and 0.5% for Ajo, never more than ₦500. You see the exact figure before you pay, and nothing is added later.",
        ),
      ]
    : [
        t("Is there a fee when I pay?"),
        t("No. You pay exactly what the circle asks, and every kobo goes to the circle."),
      ],
  [
    t("Someone sent me a receipt. Is it real?"),
    t("Scan its QR code. Ajo's own page says GENUINE or NOT GENUINE, with no account needed."),
  ],
  [
    t("Can anyone change the statement?"),
    t(
      "No. The ledger only ever grows, and each line is locked to the one before it. Your own phone can check that, on the Sealed book tab.",
    ),
  ],
];
