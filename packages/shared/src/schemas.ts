import { z } from "zod";

// The rules both sides use: the form shows the same message the API would send.

export const PASSWORD_MIN = 15;
export const email = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);
export const password = z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`).max(256);
export const personName = z.string().trim().min(1, "Enter your name").max(80);
const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date");

export const SignUp = z.object({ email, name: personName });
/** A code by email. It signs you in if the address has an account, and starts one if it hasn't. */
export const StartCode = z.object({ email, name: personName.optional() });
export const VerifyCode = z.object({
  ticketId: z.string().min(1).max(100),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code"),
  name: personName.optional(),
  language: z.enum(["en", "pg", "yo", "ig", "ha"]).optional(),
});
export const SignIn = z.object({ email, password: z.string().min(1, "Enter your password").max(256) });
export const TwoStepChallenge = z.object({
  ticketId: z.string().min(1).max(100),
  code: z.string().trim().min(6, "Enter your code").max(20),
});
export const Forgot = z.object({ email });
export const Reset = z.object({ token: z.string().min(20).max(200), password });

export const UpdateProfile = z.object({
  name: personName.optional(),
  language: z.enum(["en", "pg", "yo", "ig", "ha"]).optional(),
});
export const NotifyPrefs = z.object({
  reminders: z.boolean(),
  receipts: z.boolean(),
  payouts: z.boolean(),
  joins: z.boolean(),
  messages: z.boolean().optional(),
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

/** Joining a circle: the person has read what they're promising and what happens if they stop paying. The version
 * names the wording they saw, so the record says exactly what they agreed to. */
export const COMMITMENT_VERSION = "2026-11-28";
export const AcceptInvite = z.object({
  agreed: z.literal(true, { message: "Confirm that you understand what you're promising" }),
  version: z.string().min(1).max(20),
});

/** Quick unlock: a 6-digit PIN for a device you trust. */
const pin = z.string().regex(/^\d{6}$/, "Enter 6 digits");
export const TrustDevice = z.object({ pin, password: z.string().min(1, "Enter your password").max(256) });
export const UnlockWithPin = z.object({ pin });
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
  graceDays: z.number().int().min(0).max(14).default(3),
  holdbackPct: z
    .number()
    .int()
    .refine((n) => [0, 10, 20, 30].includes(n), "Choose 0, 10, 20 or 30")
    .default(20),
  moneyMode: z.enum(["online", "cash"]).default("online"),
  turnMode: z.enum(["owner", "choose"]).default("owner"),
  /** Early turns only for members with a checked identity who pay by autopay. */
  earlyTurnCheck: z.boolean().default(false),
});
export const TurnMode = z.object({ mode: z.enum(["owner", "choose"]) });
export const PickTurn = z.object({ position: z.number().int().min(1).max(50) });
export const RunAgain = z.object({ startsOn: dayString });
export const WallPost = z
  .object({
    body: z.string().trim().max(1000, "Keep it under 1,000 characters").default(""),
    fileId: z.string().uuid().optional(),
  })
  .refine((m) => m.body.length > 0 || !!m.fileId, { message: "Write something", path: ["body"] });
export const Nudge = z.object({ userId: z.string().uuid() });
export const PushSubscribe = z.object({
  endpoint: z.string().url().max(2000),
  p256dh: z.string().min(20).max(200),
  auth: z.string().min(10).max(64),
});
export const PushForget = z.object({ endpoint: z.string().max(2000) });
export const PayoutOrder = z.object({ userIds: z.array(z.string().uuid()).min(2).max(50) });
export const Toggle = z.object({ on: z.boolean() });
export const StartPayment = z.object({
  autopay: z.boolean().optional(),
  method: z.enum(["any", "card", "bank_transfer", "ussd"]).optional(),
});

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

// ---------- Protection, turns, trust and member tools ----------

export const NewPaymentMethod = z.object({ kind: z.enum(["card", "direct_debit"]) });
export const ChangeEmailStart = z.object({ email, password: z.string().min(1, "Enter your password").max(256) });
export const ChangeEmailConfirm = z.object({
  ticketId: z.string().min(1).max(100),
  oldCode: SixDigits.shape.code,
  newCode: SixDigits.shape.code,
});
export const UploadPhoto = z.object({ base64: z.string().min(16).max(64_000) });
export const SendMessage = z
  .object({
    body: z.string().trim().max(1000, "Keep it under 1,000 characters").default(""),
    toUserId: z.string().uuid().optional(),
    fileId: z.string().uuid().optional(),
  })
  .refine((m) => m.body.length > 0 || !!m.fileId, { message: "Write your message", path: ["body"] });
/** A photo or a PDF for a chat, as base64. Photos are made smaller on the phone first. */
export const UploadChatFile = z.object({
  name: z.string().trim().min(1).max(120),
  base64: z.string().min(16).max(2_900_000),
});
export const AskSwap = z.object({ toUserId: z.string().uuid(), reason: z.string().trim().max(300).optional() });
export const Decide = z.object({ yes: z.boolean() });
export const AskEmergency = z.object({ reason: z.string().trim().min(5, "Tell the circle why").max(300) });
export const AskReplaceOwner = z.object({
  newOwnerId: z.string().uuid(),
  reason: z.string().trim().min(5, "Tell the circle why").max(300),
});
export const CoOwner = z.object({ userId: z.string().uuid(), on: z.boolean() });
export const Handover = z.object({ userId: z.string().uuid() });
export const FileDispute = z.object({
  reference: z.string().trim().max(120).optional(),
  message: z.string().trim().min(5, "Tell us what happened").max(2000),
  proofBase64: z.string().max(400_000).optional(),
});
export const ResolveDispute = z.object({ found: z.boolean(), note: z.string().trim().max(500).optional() });
export const RecordCash = z.object({ userId: z.string().uuid() });
export const SaveGoal = z.object({
  name: z.string().trim().min(1, "What is it for?").max(80),
  targetMinor: z.number().int().positive("Enter an amount above 0").max(500_000_000_000),
  byDate: dayString,
});
export const SavePhone = z.object({
  phone: z
    .string()
    .trim()
    .regex(/^\+234[789][01]\d{8}$/, "Use the +234 format, like +2348012345678"),
  channel: z.enum(["sms", "whatsapp"]),
});
export const ConfirmPhone = z.object({ ticketId: z.string().min(1).max(100), code: SixDigits.shape.code });
export const CheckIdentity = z.object({
  bvn: z
    .string()
    .trim()
    .regex(/^\d{11}$/, "Enter your 11-digit BVN"),
});
export const DeleteAccount = z.object({ password: z.string().min(1, "Enter your password").max(256) });

/** A new name for a circle: the same rule as when it was made. */
export const RenameCircle = z.object({ name: z.string().trim().min(1, "Give the circle a name").max(80) });
