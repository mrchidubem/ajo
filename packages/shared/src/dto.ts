// What the API answers. The web app and the demo mode both compile against these.
// Money is integer kobo. Dates are ISO strings; a due date is a plain YYYY-MM-DD.

export type Language = "en" | "pg";
export type CircleStatus = "forming" | "running" | "finished";
export type CycleStatus = "open" | "paying" | "paid_out";
export type Frequency = "weekly" | "monthly";
export type MemberPayStatus = "paid" | "pending" | "failed" | "unpaid";

export interface NotifyPrefsDto {
  reminders: boolean;
  receipts: boolean;
  payouts: boolean;
  joins: boolean;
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
  };
  csrfToken: string;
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
  cycle: CycleSummaryDto | null;
}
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
}
export interface CycleDto {
  id: string;
  number: number;
  dueOn: string;
  status: CycleStatus;
  recipientId: string;
  recipientName: string;
  paidOutAt: string | null;
}
export interface BooksDto {
  balanced: boolean;
  checkedAt: string;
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
    ownerName: string;
    poolBalanceMinor: number;
    myAutopay: boolean;
  };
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
  savedThisYearMinor: number;
  savedCircles: number;
  nextPot: { circleId: string; circle: string; amountMinor: number; date: string } | null;
  receivedMinor: number;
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
export interface AdminOverviewDto {
  circles: number;
  members: number;
  poolsMinor: number;
  feesMinor: number;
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
