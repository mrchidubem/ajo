import { z } from "zod";

// The rules both sides use: the form shows the same message the API would send.

export const PASSWORD_MIN = 15;
export const email = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);
export const password = z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`).max(256);
export const personName = z.string().trim().min(1, "Enter your name").max(80);
const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");

export const SignUp = z.object({ email, name: personName });
export const Verify = z.object({
  ticketId: z.string().min(1).max(100),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code"),
  password,
});
export const SignIn = z.object({ email, password: z.string().min(1, "Enter your password").max(256) });
export const TwoStepChallenge = z.object({
  ticketId: z.string().min(1).max(100),
  code: z.string().trim().min(6, "Enter your code").max(20),
});
export const Forgot = z.object({ email });
export const Reset = z.object({ token: z.string().min(20).max(200), password });

export const UpdateProfile = z.object({ name: personName.optional(), language: z.enum(["en", "pg"]).optional() });
export const NotifyPrefs = z.object({
  reminders: z.boolean(),
  receipts: z.boolean(),
  payouts: z.boolean(),
  joins: z.boolean(),
});
export const ChangePassword = z.object({
  current: z.string().min(1, "Enter your current password").max(256),
  next: password,
});
export const SixDigits = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code"),
});
export const ConfirmPassword = z.object({ password: z.string().min(1, "Enter your password").max(256) });
export const PayoutAccount = z.object({
  bankCode: z.string().trim().min(3, "Choose a bank").max(12),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "Enter the 10-digit account number"),
});

export const MAX_CONTRIBUTION_MINOR = 10_000_000_000;
export const CreateCircle = z.object({
  name: z.string().trim().min(1, "Give the circle a name").max(80),
  contributionMinor: z
    .number()
    .int("Use whole kobo")
    .positive("Enter an amount above 0")
    .max(MAX_CONTRIBUTION_MINOR, "That amount is too large"),
  frequency: z.enum(["weekly", "monthly"]),
  maxMembers: z
    .number()
    .int()
    .min(2, "A circle needs at least 2 members")
    .max(50, "A circle can have up to 50 members"),
  startsOn: dayString,
});
export const PayoutOrder = z.object({ userIds: z.array(z.string().uuid()).min(2).max(50) });
export const Toggle = z.object({ on: z.boolean() });
export const StartPayment = z.object({ autopay: z.boolean().optional() });

export const SupportReport = z.object({
  reference: z.string().trim().max(120).optional(),
  message: z.string().trim().min(5, "Tell us what happened").max(4000),
});
export const ResolveReview = z.object({ note: z.string().trim().max(500).optional() });

/** Banks offered for payouts. Codes are Paystack's. */
export const BANKS = [
  ["044", "Access Bank"],
  ["011", "First Bank"],
  ["058", "GTBank"],
  ["50211", "Kuda"],
  ["50515", "Moniepoint"],
  ["999992", "OPay"],
  ["033", "UBA"],
  ["057", "Zenith Bank"],
] as const;
export const bankName = (code: string | null | undefined) => BANKS.find(([c]) => c === code)?.[1] ?? code ?? "";
