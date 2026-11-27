import {
  ajoFeeMinor,
  contributionForPot,
  holdbackMinor,
  maskedName,
  feeOnTopMinor,
  PAYMENT_FEE_ON,
  paymentFeeMinor,
  paystackFeeMinor,
  roundsBetween,
} from "@ajo/shared";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { onePagePdf } from "../../src/kernel/pdf.js";

// Rules that must hold for every amount, not only the ones a person thought to try.

const amount = fc.integer({ min: 1, max: 10_000_000_000 });

describe("the payment fee", () => {
  it("is switched off for now: a member pays exactly the contribution", () => {
    expect(PAYMENT_FEE_ON).toBe(false);
    fc.assert(
      fc.property(amount, (a) => {
        expect(paymentFeeMinor(a)).toBe(0);
      }),
    );
  });
  it("always leaves the whole contribution and Ajo's share after Paystack takes its cut", () => {
    fc.assert(
      fc.property(amount, (a) => {
        const charge = a + feeOnTopMinor(a);
        expect(charge - paystackFeeMinor(charge)).toBeGreaterThanOrEqual(a + ajoFeeMinor(a));
      }),
      { numRuns: 2000 },
    );
  });
  it("is never more than it needs to be: a kobo less would fall short", () => {
    fc.assert(
      fc.property(amount, (a) => {
        const charge = a + feeOnTopMinor(a) - 1;
        if (charge < a) return;
        const leaves = charge - paystackFeeMinor(charge);
        // the ₦100 step at ₦2,500 is the one place a lower charge can leave more
        const stepInTheWay = charge + 1 >= 250_000 && charge < 250_000;
        if (!stepInTheWay) expect(leaves).toBeLessThan(a + ajoFeeMinor(a));
      }),
      { numRuns: 2000 },
    );
  });
  it("Ajo's share is capped at ₦500, and a whole number of kobo", () => {
    fc.assert(
      fc.property(amount, (a) => {
        const f = ajoFeeMinor(a);
        expect(f).toBeLessThanOrEqual(50_000);
        expect(Number.isInteger(f)).toBe(true);
        expect(Number.isInteger(feeOnTopMinor(a))).toBe(true);
      }),
    );
  });
  it("matches Paystack's published examples", () => {
    expect(paystackFeeMinor(100_000)).toBe(1_500); // ₦1,000: 1.5%, no flat fee
    expect(paystackFeeMinor(1_000_000)).toBe(25_000); // ₦10,000: ₦150 + ₦100
    expect(paystackFeeMinor(100_000_000)).toBe(200_000); // capped at ₦2,000
  });
});

describe("holdback", () => {
  const pct = fc.constantFrom(0, 10, 20, 30);
  it("is never negative, never more than the pot, and never more than what they still owe", () => {
    fc.assert(
      fc.property(amount, pct, fc.nat({ max: 2_000_000_000 }), (pot, p, owed) => {
        const h = holdbackMinor(pot, p, owed);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(pot);
        expect(h).toBeLessThanOrEqual(owed);
        expect(Number.isInteger(h)).toBe(true);
      }),
    );
  });
  it("nothing owed means nothing held", () => {
    fc.assert(
      fc.property(amount, pct, (pot, p) => {
        expect(holdbackMinor(pot, p, 0)).toBe(0);
      }),
    );
  });
});

describe("the pot planner", () => {
  it("the contribution always makes a pot of at least the target", () => {
    fc.assert(
      fc.property(amount, fc.integer({ min: 2, max: 50 }), (target, n) => {
        const each = contributionForPot(target, n);
        expect(each * n).toBeGreaterThanOrEqual(target);
        expect((each - 1) * n).toBeLessThan(target);
      }),
    );
  });
  it("counts rounds by the calendar", () => {
    expect(roundsBetween("2026-01-01", "2026-01-01", "weekly")).toBe(1);
    expect(roundsBetween("2026-01-01", "2026-01-08", "weekly")).toBe(2);
    expect(roundsBetween("2026-01-31", "2026-02-28", "monthly")).toBe(1);
    expect(roundsBetween("2026-01-15", "2026-03-15", "monthly")).toBe(3);
    expect(roundsBetween("2026-03-01", "2026-01-01", "monthly")).toBe(0);
  });
});

describe("what a stranger sees", () => {
  it("only the first name in full", () => {
    expect(maskedName("Adaeze Grace Okafor")).toBe("Adaeze G. O.");
    expect(maskedName("Ada")).toBe("Ada");
  });
});

describe("the receipt file", () => {
  it("a name can't break out of the PDF, and the file is well formed", () => {
    const pdf = onePagePdf([{ kind: "text", x: 1, y: 1, size: 9, text: "A) Tj (evil ₦\\" }], "T)").toString("latin1");
    expect(pdf).toContain("A\\) Tj \\(evil NGN \\\\");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    const xrefAt = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
    expect(pdf.slice(xrefAt, xrefAt + 4)).toBe("xref");
  });
});
