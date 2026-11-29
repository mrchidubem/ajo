// What the API answers. The web app and the demo mode both compile against these.
// Money is integer kobo. Dates are ISO strings; a due date is a plain YYYY-MM-DD.

export type Language = "en" | "pg" | "yo" | "ig" | "ha";
export type MoneyMode = "online" | "cash";
export type CircleStatus = "forming" | "running" | "finished" | "cancelled";
export type CycleStatus = "open" | "paying" | "paid_out";
export type Frequency = "weekly" | "monthly";
export type MemberPayStatus = "paid" | "pending" | "failed" | "unpaid";

export interface NotifyPrefsDto {
  reminders: boolean;
  receipts: boolean;
  payouts: boolean;
  joins: boolean;
  messages?: boolean;
}
export interface MeDto {
  user: {
    id: string;
    name: string;
    email: string;
    language: Language;
    isAdmin: boolean;
    twoStep: boolean;
    notify: NotifyPrefsDto;
    payoutAccount: { bankCode: string; bankName: string; last4: string; accountName: string | null } | null;
    card: string | null;
    hasPhoto: boolean;
    phone: string | null;
    textChannel: "off" | "sms" | "whatsapp";
    textsAvailable: boolean;
    identity: "none" | "pending" | "verified" | "failed";
    featuresOff: string[];
    /** False when you sign in with a code or Google, and never chose one. */
    hasPassword: boolean;
  };
  csrfToken: string;
}
export interface AuthOptionsDto {
  google: boolean;
}
/** Asks for the one thing still missing, or says how the sign-in ended. */
export type VerifyCodeDto =
  | { needName: true }
  | { twoStep: true; ticketId: string }
  | { twoStep: false; created: boolean };
/** A photo or PDF attached to a chat message. */
export interface ChatFileDto {
  id: string;
  name: string;
  type: string;
  size: number;
}
export interface WallPostDto {
  id: string;
  file: ChatFileDto | null;
  fromId: string;
  fromName: string;
  hasPhoto: boolean;
  body: string;
  at: string;
  mine: boolean;
  canRemove: boolean;
}
export interface SessionDto {
  id: string;
  device: string | null;
  lastSeenAt: string;
  current: boolean;
}

export interface CycleSummaryDto {
  id: string;
  number: number;
  dueOn: string;
  status: CycleStatus;
  recipientName: string;
  recipientIsMe: boolean;
  paidCount: number;
}
export interface CircleSummaryDto {
  id: string;
  name: string;
  contributionMinor: number;
  frequency: Frequency;
  maxMembers: number;
  status: CircleStatus;
  startsOn: string;
  members: number;
  isOwner: boolean;
  iPaid: boolean;
  autopay: boolean;
  moneyMode: MoneyMode;
  cycle: CycleSummaryDto | null;
}
export type TurnModeName = "owner" | "choose";
export interface MemberDto {
  userId: string;
  name: string;
  position: number;
  isMe: boolean;
  status: MemberPayStatus;
  paidAt: string | null;
  overdue: boolean;
  paidOnTime: number;
  paidTotal: number;
  receivedAt: string | null;
  role: "member" | "co_owner";
  hasPhoto: boolean;
  /** You have already reminded this person this cycle. */
  remindedByMe: boolean;
  /** Their identity is checked (BVN), so they can't collect under a false name. */
  verified: boolean;
  /** They pay this circle by autopay, from a saved card or a bank mandate. */
  autopay: boolean;
  /** Their payment record across every circle, only when they said yes to showing it to this circle. */
  record: { onTime: number; late: number; missed: number } | null;
}
export interface CycleDto {
  id: string;
  number: number;
  dueOn: string;
  status: CycleStatus;
  recipientId: string;
  recipientName: string;
  paidOutAt: string | null;
  /** Set when the pot was claimed: what actually left, what waits behind, and what paid the receiver's debts. */
  netMinor: number | null;
  holdbackMinor: number;
  deductedMinor: number;
}
export interface BooksDto {
  balanced: boolean;
  checkedAt: string;
}
export interface MissedDto {
  id: string;
  cycleId: string;
  number: number;
  userId: string;
  name: string;
  creditorName: string;
  amountMinor: number;
  coveredMinor: number;
  owedMinor: number;
  status: "open" | "settled";
  how: string | null;
  isMe: boolean;
}
export interface ComingToMeDto {
  id: string;
  amountMinor: number;
  reason: "holdback_release" | "makeup";
  status: "queued" | "sending" | "sent";
  at: string;
}
export interface DebtDto {
  circleId: string;
  circle: string;
  cycleId: string;
  number: number;
  amountMinor: number;
  dueOn: string;
  creditorName: string;
}
export interface CircleDetailDto {
  circle: {
    id: string;
    name: string;
    contributionMinor: number;
    frequency: Frequency;
    maxMembers: number;
    status: CircleStatus;
    startsOn: string;
    createdAt: string;
    isOwner: boolean;
    ownerId: string;
    canManage: boolean;
    ownerName: string;
    poolBalanceMinor: number;
    myAutopay: boolean;
    graceDays: number;
    holdbackPct: number;
    moneyMode: MoneyMode;
    turnMode: TurnModeName;
    /** Early turns need a checked identity and autopay. */
    earlyTurnCheck: boolean;
    /** Set when the circle was cancelled before it started: by its owner, or by Ajo after 30 days. */
    cancelled: { at: string; reason: "owner" | "expired" } | null;
    /** The round this one came from, when the same group runs again. */
    againOf: string | null;
  };
  /** The next round, once someone has started it. */
  again: {
    circleId: string;
    status: CircleStatus;
    ownerName: string;
    inviteToken: string | null;
    joined: boolean;
  } | null;
  protection: { heldFromMeMinor: number; missed: MissedDto[]; comingToMe: ComingToMeDto[] };
  members: MemberDto[];
  cycles: CycleDto[];
  current: (CycleDto & { paidCount: number; memberCount: number; potMinor: number; myStatus: MemberPayStatus }) | null;
  books: BooksDto;
}
export interface InviteDto {
  id: string;
  name: string;
  contributionMinor: number;
  frequency: Frequency;
  maxMembers: number;
  status: CircleStatus;
  startsOn: string;
  ownerName: string;
  members: number;
  alreadyMember: boolean;
  graceDays: number;
  holdbackPct: number;
  moneyMode: MoneyMode;
  turnMode: TurnModeName;
}
export interface StatementLineDto {
  at: string;
  kind: string;
  memo: string;
  reference: string;
  amountMinor: number;
  balanceMinor: number;
}
export interface StatementDto {
  lines: StatementLineDto[];
  balanceMinor: number;
  paidInMinor: number;
  paidOutMinor: number;
  books: BooksDto;
}
export interface MemberRecordDto {
  name: string;
  since: string;
  circle: string;
  record: boolean[];
  onTime: number;
  total: number;
  circlesFinished: number;
  potsReceived: number;
}

export interface OwedDto {
  circleId: string;
  circle: string;
  cycleId: string;
  amountMinor: number;
  dueOn: string;
  recipientName: string;
  recipientIsMe: boolean;
  potMinor: number;
  lastOne: boolean;
}
export interface HomeDto {
  owed: OwedDto[];
  debts: DebtDto[];
  savedThisYearMinor: number;
  savedCircles: number;
  nextPot: { circleId: string; circle: string; amountMinor: number; date: string; moneyMode: MoneyMode } | null;
  receivedMinor: number;
  /** Circles where you've had your pot but still have payments to make: the promise isn't over. */
  afterPot: {
    circleId: string;
    circle: string;
    receivedMinor: number;
    left: number;
    amountMinor: number;
    nextDueOn: string | null;
  }[];
  receivedCount: number;
  circles: CircleSummaryDto[];
}
export type UpcomingKind = "pay" | "autopay" | "paid" | "pot";
export interface UpcomingRowDto {
  date: string;
  circleId: string;
  circle: string;
  amountMinor: number;
  kind: UpcomingKind;
  recipientName: string | null;
  number: number;
}
export interface PaymentRowDto {
  at: string;
  kind: "paid" | "received";
  circle: string;
  circleId: string;
  number: number;
  amountMinor: number;
  reference: string;
  onTime: boolean;
}
export interface PaymentsDto {
  rows: PaymentRowDto[];
  paidThisYearMinor: number;
  receivedThisYearMinor: number;
  onTime: number;
  total: number;
}
export interface ActivityRowDto {
  who: string;
  amountMinor: number;
  number: number;
  at: string;
  kind: string;
  title: string;
  circleId: string;
  circle: string;
}
export interface ActivityDto {
  needsYou: OwedDto[];
  rows: ActivityRowDto[];
  seenAt: string | null;
}

export interface ReviewItemDto {
  id: number;
  at: string;
  action: string;
  target: string;
  detail: Record<string, unknown> | null;
  refundable: boolean;
}
export interface AuditRowDto {
  id: number;
  at: string;
  actor: string | null;
  action: string;
  target: string;
  detail: Record<string, unknown> | null;
}
export interface AdminDisputeDto {
  id: string;
  circle: string;
  number: number;
  name: string;
  reference: string | null;
  message: string;
  answerBy: string;
  at: string;
  hasProof: boolean;
}
export interface AdminOverviewDto {
  circles: number;
  members: number;
  poolsMinor: number;
  feesMinor: number;
  ajoFeesMinor: number;
  overdue: {
    id: string;
    name: string;
    number: number;
    dueOn: string;
    daysLate: number;
    members: number;
    paid: number;
  }[];
  review: ReviewItemDto[];
  audit: AuditRowDto[];
  lastRun: { at: string; problems: { problem: string; target: string }[] } | null;
}

export interface ProblemDto {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  requestId: string;
  errors?: { path: string; message: string }[];
}

export interface StartPaymentDto {
  reference: string;
  authorizationUrl: string;
  /** Opens Paystack's checkout as a pop-up over Ajo. Null when the checkout can only be reached by its page. */
  accessCode: string | null;
}
/** What the "we're checking" screen polls. Only the webhook or a provider check ever marks a payment paid. */
export interface PaymentStatusDto {
  reference: string;
  status: "pending" | "paid" | "failed";
  circleId: string;
  amountMinor: number;
  number: number;
}
export interface CreatedInviteDto {
  token: string;
  url: string;
  expiresAt: string;
}

export interface SwapDto {
  id: string;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  reason: string | null;
  status: "asked" | "agreed" | "declined" | "cancelled" | "expired";
  at: string;
  forMe: boolean;
  fromMe: boolean;
}
export interface VoteDto {
  id: string;
  kind: "emergency_turn" | "replace_owner";
  subjectName: string;
  askedByName: string;
  reason: string;
  status: "open" | "passed" | "failed" | "expired";
  yes: number;
  no: number;
  eligible: number;
  expiresAt: string;
}
export interface CircleTurnsDto {
  swaps: SwapDto[];
  votes: VoteDto[];
  openVote: { id: string; myBallot: boolean | null; canVote: boolean } | null;
  handover: { toId: string; toName: string; forMe: boolean } | null;
  coOwnerIds: string[];
  myRole: "owner" | "co_owner" | "member";
  shareRecord: boolean;
}

export interface BookLineDto {
  seq: number;
  prevHash: string;
  hash: string;
  canon: string;
}
export interface BookDto {
  genesis: string;
  tip: string | null;
  lines: BookLineDto[];
}
export interface SealRefDto {
  seq: number;
  hash: string;
}
export interface ReceiptDto {
  kind: "paid" | "received";
  amountMinor: number;
  feeMinor: number;
  heldBackMinor: number;
  deductedMinor: number;
  circle: string;
  circleId: string;
  number: number;
  at: string;
  reference: string;
  name: string;
  onTime: boolean;
  verifyUrl: string;
  seal: SealRefDto | null;
}
/** What a stranger holding the code sees: enough to tell it's genuine, and only initials. */
export interface PublicReceiptDto {
  kind: "paid" | "received";
  amountMinor: number;
  circle: string;
  number: number;
  at: string;
  name: string;
  seal: SealRefDto | null;
}
export interface RecordDto {
  name: string;
  since: string;
  onTime: number;
  late: number;
  missed: number;
  total: number;
  owesNow: boolean;
  circlesFinished: number;
  potsReceived: number;
  expiresAt: string | null;
}
export interface RecordShareDto {
  id: string;
  expiresAt: string;
  createdAt: string;
  views: number;
}
export interface DisputeDto {
  id: string;
  cycleId: string;
  number: number;
  name: string;
  isMine: boolean;
  reference: string | null;
  message: string;
  status: "open" | "found" | "not_found";
  answerBy: string;
  at: string;
  hasProof: boolean;
  events: { what: string; at: string }[];
}
export interface CashRecordDto {
  id: string;
  kind: "contribution" | "pot" | "makeup";
  number: number;
  userName: string;
  recordedByName: string;
  amountMinor: number;
  status: "waiting" | "confirmed" | "denied";
  at: string;
  canAnswer: boolean;
}
export interface GoalDto {
  id: string;
  name: string;
  targetMinor: number;
  byDate: string;
  expectedMinor: number;
  pots: { circleId: string; circle: string; date: string; amountMinor: number }[];
  monthsLeft: number;
  weeksLeft: number;
}
export interface MessageDto {
  id: string;
  file: ChatFileDto | null;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  body: string;
  at: string;
  mine: boolean;
  /** When the person it was sent to opened it. */
  readAt: string | null;
}

export interface StatusDto {
  status: "ok" | "degraded";
  database: boolean;
  jobs: boolean;
  books: { balanced: boolean; checkedAt: string } | null;
  at: string;
}
