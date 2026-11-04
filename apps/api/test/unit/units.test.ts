import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bankName, CreateCircle, Verify } from "@ajo/shared";
import { describe, expect, it } from "vitest";
import { fromBase32, matchTotp, Sealer, toBase32, totpAt } from "../../src/kernel/crypto.js";
import { addPeriod, todayInLagos } from "../../src/kernel/dates.js";
import { naira } from "../../src/kernel/money.js";
import { mail } from "../../src/modules/notifications/templates.js";

describe("dates", () => {
  it("keeps month ends sane", () => {
    expect(addPeriod("2027-01-31", "monthly")).toBe("2027-02-28");
    expect(addPeriod("2028-01-31", "monthly")).toBe("2028-02-29");
    expect(addPeriod("2027-01-31", "monthly", 2)).toBe("2027-03-31");
    expect(addPeriod("2027-12-15", "monthly")).toBe("2028-01-15");
    expect(addPeriod("2027-12-29", "weekly")).toBe("2028-01-05");
  });
  it("today follows Lagos, not the server's clock", () => {
    expect(todayInLagos(new Date("2027-03-10T23:30:00Z"))).toBe("2027-03-11");
    expect(todayInLagos(new Date("2027-03-10T22:30:00Z"))).toBe("2027-03-10");
  });
});

describe("money", () => {
  it("shows kobo only when there are any", () => {
    expect(naira(1_000_000)).toBe("₦10,000");
    expect(naira(1_050)).toBe("₦10.50");
  });
});

describe("two-step codes (RFC 6238)", () => {
  // the RFC's own test key and values, cut to 6 digits
  const secret = toBase32(Buffer.from("12345678901234567890"));
  it("matches the RFC's published vectors", () => {
    expect(totpAt(secret, Math.floor(59 / 30))).toBe("287082");
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totpAt(secret, Math.floor(2000000000 / 30))).toBe("279037");
  });
  it("base32 round-trips", () => {
    const b = Buffer.from([0, 1, 2, 250, 251, 252, 253]);
    expect(fromBase32(toBase32(b)).equals(b)).toBe(true);
  });
  it("allows one step of clock drift, and no more", () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    expect(matchTotp(secret, totpAt(secret, step - 1), now)).toBe(step - 1);
    expect(matchTotp(secret, totpAt(secret, step + 1), now)).toBe(step + 1);
    expect(matchTotp(secret, totpAt(secret, step + 2), now)).toBeNull();
  });
});

describe("sealer", () => {
  it("never produces the same text twice for the same input", () => {
    const s = new Sealer("k".repeat(40));
    expect(s.seal("x")).not.toBe(s.seal("x"));
  });
});

describe("shared rules", () => {
  it("a password needs 15 characters, and 64 or more are fine", () => {
    const base = { ticketId: "t", code: "123456" };
    expect(Verify.safeParse({ ...base, password: "x".repeat(14) }).success).toBe(false);
    expect(Verify.safeParse({ ...base, password: "x".repeat(15) }).success).toBe(true);
    expect(Verify.safeParse({ ...base, password: "x".repeat(64) }).success).toBe(true);
  });
  it("money is whole kobo, above zero", () => {
    const base = { name: "C", frequency: "weekly", maxMembers: 2, startsOn: "2099-01-01" };
    expect(CreateCircle.safeParse({ ...base, contributionMinor: 10.5 }).success).toBe(false);
    expect(CreateCircle.safeParse({ ...base, contributionMinor: 0 }).success).toBe(false);
    expect(CreateCircle.safeParse({ ...base, contributionMinor: 100 }).success).toBe(true);
  });
  it("names a bank from its code", () => {
    expect(bankName("058")).toBe("GTBank");
    expect(bankName("999")).toBe("999");
  });
});

describe("email templates", () => {
  it("say one thing in one voice, and never pretend money moved in test mode", () => {
    const r = mail.receipt({ amount: 1_000_000, circle: "Office", cycle: 3, reference: "ajo_x", url: "http://x" });
    expect(r.subject).toBe("Receipt: ₦10,000 to Office");
    expect(r.text).toContain("We received your ₦10,000 for cycle 3 of Office.");
    expect(r.text).toContain("Test mode: no real money moved.");
    const code = mail.signupCode("123456");
    expect(code.subject).toContain("123456");
  });
});

describe("migrations", () => {
  const dir = fileURLToPath(new URL("../../migrations", import.meta.url));
  it("are numbered in order, with no gaps", () => {
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    files.forEach((f, i) => expect(f.startsWith(String(i + 1).padStart(3, "0"))).toBe(true));
  });
  it("money columns are integers, never float or numeric", () => {
    for (const f of readdirSync(dir)) {
      expect(readFileSync(`${dir}/${f}`, "utf8")).not.toMatch(/(amount|minor)\w*\s+(float|real|numeric|money|double)/i);
    }
  });
});
