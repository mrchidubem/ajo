import type { ProblemDto } from "@ajo/shared";

/** Every error the API can answer: its status and the text a person sees. One table, one shape. */
const TABLE = {
  VALIDATION: [422, "Check what you entered"],
  UNAUTHENTICATED: [401, "Please sign in"],
  BAD_CREDENTIALS: [401, "Invalid email or password"],
  BAD_SIGNATURE: [401, "Bad signature"],
  CSRF: [403, "Refresh the page and try again"],
  BAD_ORIGIN: [403, "Request refused"],
  NOT_OWNER: [403, "Only the circle owner can do this"],
  NOT_FOUND: [404, "Not found"],
  BAD_INVITE: [404, "This invite is invalid or has expired"],
  ALREADY_PAID: [409, "You have already paid for this cycle"],
  ALREADY_MEMBER: [409, "You are already in this circle"],
  PAYMENT_IN_PROGRESS: [409, "A payment is already starting. Try again in a moment."],
  ALREADY_DONE: [409, "This has already been dealt with"],
  ALREADY_ON: [409, "Two-step sign-in is already on"],
  NO_CARD: [422, 'Save a card first: tick "pay this circle automatically" when you next pay'],
  OPEN_DEBT: [409, "Settle what you owe in your other circle first"],
  CASH_CIRCLE: [422, "This circle runs on cash. Record it with your collector instead."],
  NOT_YOUR_TURN_TO_CONFIRM: [403, "The other person has to confirm this"],
  ALREADY_RECEIVED: [422, "That member has already had their turn"],
  TURN_LOCKED: [422, "That turn is already being paid"],
  VOTE_OPEN: [409, "This circle already has a vote open"],
  NOT_A_MEMBER: [422, "That person isn't in this circle"],
  NEEDS_ACCOUNT: [422, "Add your bank account first"],
  NOT_AVAILABLE: [503, "This isn't switched on yet"],
  CANT_DELETE: [409, "Finish your circles and settle what you owe first"],
  BAD_IMAGE: [422, "Use a JPG, PNG or WebP picture"],
  EMAIL_TAKEN: [409, "That email can't be used"],
  TOO_LARGE: [413, "That request is too large"],
  BAD_CODE: [422, "That code is wrong or has expired"],
  BAD_TOKEN: [422, "This link has expired. Ask for a new one."],
  BREACHED_PASSWORD: [422, "This password has appeared in a data breach. Choose another."],
  WRONG_PASSWORD: [422, "Your password is wrong"],
  WEAK_PIN: [422, "Choose a PIN that is harder to guess"],
  WRONG_PIN: [422, "That PIN is wrong"],
  NOT_TRUSTED: [401, "Sign in with your email to use Ajo on this device"],
  DEVICE_LOCKED: [401, "Too many wrong PINs. Sign in with your email, then set a new PIN."],
  IDEMPOTENCY_KEY: [422, "A valid Idempotency-Key header is required"],
  CYCLE_CLOSED: [422, "This cycle is not open for payment"],
  ALREADY_STARTED: [422, "This circle has already started"],
  CIRCLE_FULL: [422, "This circle is full"],
  TOO_FEW_MEMBERS: [422, "Invite at least one more member first"],
  BAD_ORDER: [422, "The order must list every member once"],
  START_DATE_PAST: [422, "The start date cannot be in the past"],
  OWNER_CANNOT_LEAVE: [422, "The owner can't leave their own circle"],
  NOT_REFUNDABLE: [422, "This payment is in the ledger, so it can't be refunded here"],
  BAD_ACCOUNT: [422, "We could not find that account. Check the number and the bank."],
  TURN_TAKEN: [409, "Someone has just taken that turn. Pick another."],
  BAD_FILE: [422, "Send a photo (JPG, PNG or WebP) or a PDF, up to 2 MB."],
  TOO_MANY_UNSTARTED: [409, "You have 5 circles that haven't started. Start one or cancel one first."],
  CIRCLE_CANCELLED: [410, "This circle was cancelled before it started. Nothing was paid."],
  EARLY_TURN_TRUST: [
    409,
    "Early turns need a checked identity and autopay. Anyone who isn't ready yet can take a later turn.",
  ],
  MEMBERS_CHOOSE: [409, "Members pick their own turns in this circle"],
  OWNER_SETS_ORDER: [409, "The owner sets the order in this circle"],
  ALREADY_REMINDED: [409, "You've already reminded them this cycle"],
  TOO_EARLY: [422, "You can remind them from 3 days before the due date"],
  NOT_FINISHED: [422, "This circle hasn't finished yet"],
  RATE_LIMITED: [429, "Too many attempts. Please wait and try again."],
  PROVIDER_UNAVAILABLE: [503, "Payments are unavailable. Please try again."],
  UNAVAILABLE: [503, "We can't do that right now. Please try again shortly."],
  INTERNAL: [500, "Something went wrong"],
} as const satisfies Record<string, readonly [number, string]>;

export type ErrorCode = keyof typeof TABLE;
export type FieldError = { path: string; message: string };

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
    readonly fields?: FieldError[],
    readonly retryAfterSeconds?: number,
  ) {
    super(detail ?? TABLE[code][1]);
  }
}

export const statusOf = (code: ErrorCode) => TABLE[code][0];
export const titleOf = (code: ErrorCode) => TABLE[code][1];

export function problem(code: ErrorCode, requestId: string, detail?: string, fields?: FieldError[]): ProblemDto {
  return {
    type: `/problems/${code.toLowerCase().replaceAll("_", "-")}`,
    title: titleOf(code),
    status: statusOf(code),
    detail: detail ?? titleOf(code),
    code,
    requestId,
    ...(fields?.length ? { errors: fields } : {}),
  };
}

/** A provider (Paystack, email) failed or could not be reached. */
export class ProviderError extends Error {}
