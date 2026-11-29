import type {
  ActivityDto,
  AdminOverviewDto,
  CircleDetailDto,
  CircleSummaryDto,
  CycleDto,
  HomeDto,
  MeDto,
  MemberDto,
  MemberRecordDto,
  OwedDto,
  PaymentRowDto,
  PaymentsDto,
  PaymentStatusDto,
  StatementDto,
  StatementLineDto,
  UpcomingRowDto,
} from "@ajo/shared";
import { ApiError } from "./api";
import { toolsAnswer } from "./demo-tools";

// The demo: the real screens, answered from memory in this browser tab with the same shapes the API sends.
// The dates move with today, so it never looks stale. Closing the tab starts it over. Nothing here reaches a server.

const DAY = 86_400_000;
const dayAt = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const at = (offset: number, hour = 9, minute = 12) => {
  const d = new Date(Date.now() + offset * DAY);
  d.setUTCHours(hour - 1, minute, 0, 0);
  return d.toISOString();
};
const BOOKS = () => ({ balanced: true, checkedAt: at(0, 2, 0) });

const ME_ID = "u-efe";
const me: MeDto["user"] = {
  id: ME_ID,
  name: "Efe Okon",
  email: "efe@example.ng",
  language: "en",
  isAdmin: true,
  twoStep: false,
  notify: { reminders: true, receipts: true, payouts: true, joins: true },
  payoutAccount: { bankCode: "058", bankName: "GTBank", last4: "6789", accountName: "EFE OKON" },
  card: "VISA •••• 4081, expires 08/28",
  hasPhoto: false,
  phone: null,
  textChannel: "off",
  textsAvailable: true,
  identity: "verified",
  featuresOff: [],
  hasPassword: true,
};

// The way in, shown on the demo: nobody is signed in on these screens until they've walked through them.
const TOUR = /^\/demo\/(signup|signin|start|invites|forgot)/;
const TOURED = "ajo-demo-in";
const inTour = () => {
  try {
    return TOUR.test(window.location.pathname) && sessionStorage.getItem(TOURED) !== "1";
  } catch {
    return false;
  }
};
const finishTour = () => {
  try {
    sessionStorage.setItem(TOURED, "1");
  } catch {
    // they walk through it again
  }
};

type Person = { id: string; name: string };
const OFFICE: Person[] = [
  { id: "u-ada", name: "Ada Obi" },
  { id: "u-bola", name: "Bola Ade" },
  { id: "u-blessing", name: "Blessing" },
  { id: "u-dayo", name: "Dayo Musa" },
  { id: ME_ID, name: "Efe Okon" },
];
const LEKKI: Person[] = [
  { id: ME_ID, name: "Efe Okon" },
  { id: "u-ngozi", name: "Ngozi Bello" },
  { id: "u-tunde", name: "Tunde Bakare" },
  { id: "u-amaka", name: "Amaka Nwosu" },
  { id: "u-sola", name: "Sola Adeyemi" },
  { id: "u-halima", name: "Halima Sani" },
  { id: "u-ife", name: "Ife Balogun" },
];
const FAMILY: Person[] = [
  { id: "u-sade", name: "Sade Okon" },
  { id: ME_ID, name: "Efe Okon" },
  { id: "u-tobi", name: "Tobi Okon" },
  { id: "u-mama", name: "Mama Okon" },
];

const member = (p: Person, i: number, m: Partial<MemberDto>): MemberDto => ({
  userId: p.id,
  name: p.name,
  position: i + 1,
  isMe: p.id === ME_ID,
  status: "unpaid",
  paidAt: null,
  overdue: false,
  paidOnTime: 2,
  paidTotal: 2,
  receivedAt: null,
  role: "member",
  hasPhoto: false,
  remindedByMe: false,
  // sample trust: most identities checked, half on autopay, the first three sharing a record
  verified: i % 4 !== 3,
  autopay: i % 2 === 0,
  record: i < 3 ? { onTime: 12 - i * 2, late: i === 2 ? 1 : 0, missed: 0 } : null,
  ...m,
});
const cycle = (
  id: string,
  n: number,
  due: number,
  p: Person,
  status: CycleDto["status"],
  paidOut?: number,
): CycleDto => ({
  id,
  number: n,
  dueOn: dayAt(due),
  status,
  recipientId: p.id,
  recipientName: p.name,
  paidOutAt: paidOut === undefined ? null : at(paidOut, 6, 1),
  netMinor: null,
  holdbackMinor: 0,
  deductedMinor: 0,
});

// the checkout hop is a real page load, so a payment under way has to survive it, for this tab only
const SAVED = "ajo-demo-payments";
const savedPayments = (): [string, { circleId: string; startedAt: number }][] => {
  try {
    return JSON.parse(sessionStorage.getItem(SAVED) ?? "[]");
  } catch {
    return [];
  }
};
const state = {
  officePaid: false,
  references: new Map<string, { circleId: string; startedAt: number }>(savedPayments()),
  activitySeen: null as string | null,
};
const savePayments = () => {
  try {
    sessionStorage.setItem(SAVED, JSON.stringify([...state.references]));
  } catch {
    // no storage: the payment screen says it can't find the payment, and nothing else is lost
  }
};

function officeDetail(): CircleDetailDto {
  const paid = state.officePaid;
  const cycles = [
    cycle("cy-o1", 1, -58, OFFICE[0]!, "paid_out", -58),
    cycle("cy-o2", 2, -28, OFFICE[1]!, "paid_out", -28),
    cycle("cy-o3", 3, 3, OFFICE[2]!, paid ? "paid_out" : "open", paid ? 0 : undefined),
    cycle("cy-o4", 4, 33, OFFICE[3]!, "open"),
    cycle("cy-o5", 5, 63, OFFICE[4]!, "open"),
  ];
  const whens = [-7, -6, -6, -1];
  const members = OFFICE.map((p, i) =>
    member(p, i, {
      status: i < 4 || paid ? "paid" : "unpaid",
      paidAt: i < 4 ? at(whens[i]!, 9 + i * 2, 12 + i * 9) : paid ? new Date().toISOString() : null,
      receivedAt: i === 0 ? at(-58, 6, 1) : i === 1 ? at(-28, 6, 1) : i === 2 && paid ? new Date().toISOString() : null,
      paidOnTime: i === 3 ? 1 : 2,
    }),
  );
  const current = cycles.find((y) => y.status !== "paid_out")!;
  const paidCount = paid ? 0 : 4;
  return {
    circle: {
      id: "office",
      name: "Office circle",
      contributionMinor: 1_000_000,
      frequency: "monthly",
      maxMembers: 5,
      status: "running",
      startsOn: dayAt(-58),
      createdAt: at(-70),
      isOwner: false,
      ownerName: "Ada Obi",
      poolBalanceMinor: paid ? 0 : 4_000_000,
      graceDays: 3,
      holdbackPct: 20,
      moneyMode: "online",
      turnMode: "owner",
      earlyTurnCheck: false,
      cancelled: null,
      againOf: null,
      ownerId: "u-ada",
      canManage: false,
      myAutopay: false,
    },
    members: paid ? members.map((m) => ({ ...m, status: "unpaid", paidAt: null })) : members,
    cycles,
    current: { ...current, paidCount, memberCount: 5, potMinor: 5_000_000, myStatus: paid ? "unpaid" : "unpaid" },
    again: null,
    books: BOOKS(),
    protection: { heldFromMeMinor: 0, missed: [], comingToMe: [] },
  };
}
function officeAfterPaying(): CircleDetailDto {
  const d = officeDetail();
  // the payment screen shows the ring just closed, before the cycle rolls on
  return {
    ...d,
    members: d.members.map((m) => ({ ...m, status: "paid", paidAt: m.paidAt ?? new Date().toISOString() })),
  };
}
function familyDetail(): CircleDetailDto {
  const cycles = [
    cycle("cy-f1", 1, -6, FAMILY[0]!, "paid_out", -6),
    cycle("cy-f2", 2, 1, FAMILY[1]!, "open"),
    cycle("cy-f3", 3, 8, FAMILY[2]!, "open"),
    cycle("cy-f4", 4, 15, FAMILY[3]!, "open"),
  ];
  const members = FAMILY.map((p, i) =>
    member(p, i, {
      status: i < 3 ? "paid" : "unpaid",
      paidAt: i < 3 ? at(-1, 8 + i, 20) : null,
      receivedAt: i === 0 ? at(-6, 6, 1) : null,
    }),
  );
  return {
    circle: {
      id: "family",
      name: "Okon family thrift",
      contributionMinor: 2_500_000,
      frequency: "weekly",
      maxMembers: 4,
      status: "running",
      startsOn: dayAt(-6),
      createdAt: at(-14),
      isOwner: false,
      ownerName: "Sade Okon",
      poolBalanceMinor: 7_500_000,
      graceDays: 3,
      holdbackPct: 20,
      moneyMode: "online",
      turnMode: "owner",
      earlyTurnCheck: false,
      cancelled: null,
      againOf: null,
      ownerId: "u-sade",
      canManage: false,
      myAutopay: true,
    },
    members,
    cycles,
    current: { ...cycles[1]!, paidCount: 3, memberCount: 4, potMinor: 10_000_000, myStatus: "paid" },
    again: null,
    books: BOOKS(),
    protection: { heldFromMeMinor: 0, missed: [], comingToMe: [] },
  };
}
let lekkiOrder = LEKKI;
let lekkiStarted = false;
let lekkiMode: "owner" | "choose" = "owner";
const lekkiTurns = new Map<string, number>();
let doneAgain = false;
const reminded = new Set<string>();
function lekkiDetail(): CircleDetailDto {
  const cycles = lekkiStarted ? lekkiOrder.map((p, i) => cycle(`cy-l${i + 1}`, i + 1, 12 + i * 30, p, "open")) : [];
  return {
    circle: {
      id: "forming",
      name: "Lekki traders",
      contributionMinor: 5_000_000,
      frequency: "monthly",
      maxMembers: 10,
      status: lekkiStarted ? "running" : "forming",
      startsOn: dayAt(12),
      createdAt: at(-3),
      isOwner: true,
      ownerName: "Efe Okon",
      poolBalanceMinor: 0,
      graceDays: 3,
      holdbackPct: 20,
      moneyMode: "online",
      turnMode: lekkiMode,
      earlyTurnCheck: true,
      cancelled: null,
      againOf: null,
      ownerId: "u-efe",
      canManage: true,
      myAutopay: false,
    },
    again: null,
    members: lekkiOrder
      .map((p, i) => member(p, lekkiTurns.get(p.id) ?? i, { paidOnTime: 0, paidTotal: 0 }))
      .sort((a, b) => a.position - b.position),
    cycles,
    current: lekkiStarted
      ? {
          ...cycles[0]!,
          paidCount: 0,
          memberCount: lekkiOrder.length,
          potMinor: 5_000_000 * lekkiOrder.length,
          myStatus: "unpaid",
        }
      : null,
    books: BOOKS(),
    protection: { heldFromMeMinor: 0, missed: [], comingToMe: [] },
  };
}
// a circle that has run its course: every pot has gone out, and the list on Home links to it
const ALUMNI: Person[] = [
  { id: "u-uche", name: "Uche Nwosu" },
  { id: "u-kemi", name: "Kemi Ajayi" },
  { id: "u-segun", name: "Segun Alabi" },
  { id: "u-zainab", name: "Zainab Musa" },
  { id: ME_ID, name: "Efe Okon" },
  { id: "u-ifeoma", name: "Ifeoma Eze" },
];
function finishedDetail(): CircleDetailDto {
  const dues = [-210, -180, -150, -125, -100, -70];
  return {
    circle: {
      id: "done",
      name: "UNN alumni 2019",
      contributionMinor: 1_500_000,
      frequency: "monthly",
      maxMembers: 6,
      status: "finished",
      startsOn: dayAt(-210),
      createdAt: at(-225),
      isOwner: true,
      ownerName: "Uche Nwosu",
      poolBalanceMinor: 0,
      graceDays: 3,
      holdbackPct: 0,
      moneyMode: "online",
      turnMode: "owner",
      earlyTurnCheck: false,
      cancelled: null,
      againOf: null,
      ownerId: "u-uche",
      canManage: true,
      myAutopay: false,
    },
    members: ALUMNI.map((p, i) =>
      member(p, i, {
        status: "paid",
        paidAt: at(-71, 9 + i, 15),
        receivedAt: at(dues[i]!, 6, 1),
        paidOnTime: 6,
        paidTotal: 6,
      }),
    ),
    cycles: ALUMNI.map((p, i) => cycle(`cy-u${i + 1}`, i + 1, dues[i]!, p, "paid_out", dues[i]!)),
    current: null,
    again: doneAgain
      ? { circleId: "forming", status: "forming", ownerName: "Efe Okon", inviteToken: null, joined: true }
      : null,
    books: BOOKS(),
    protection: { heldFromMeMinor: 0, missed: [], comingToMe: [] },
  };
}

const details: Record<string, () => CircleDetailDto> = {
  office: officeDetail,
  family: familyDetail,
  forming: lekkiDetail,
  done: finishedDetail,
};

function summary(d: CircleDetailDto): CircleSummaryDto {
  const c = d.circle;
  const cur = d.current;
  return {
    id: c.id,
    name: c.name,
    contributionMinor: c.contributionMinor,
    frequency: c.frequency,
    maxMembers: c.maxMembers,
    status: c.status,
    startsOn: c.startsOn,
    members: d.members.length,
    isOwner: c.isOwner,
    iPaid: cur?.myStatus === "paid",
    autopay: c.myAutopay,
    moneyMode: c.moneyMode,
    cycle: cur
      ? {
          id: cur.id,
          number: cur.number,
          dueOn: cur.dueOn,
          status: cur.status,
          recipientName: cur.recipientName,
          recipientIsMe: cur.recipientId === ME_ID,
          paidCount: cur.paidCount,
        }
      : null,
  };
}
const finished: CircleSummaryDto = {
  id: "done",
  name: "UNN alumni 2019",
  contributionMinor: 1_500_000,
  frequency: "monthly",
  maxMembers: 6,
  status: "finished",
  startsOn: dayAt(-210),
  members: 6,
  isOwner: false,
  iPaid: true,
  autopay: false,
  moneyMode: "online",
  cycle: null,
};
const circles = () => [summary(officeDetail()), summary(familyDetail()), summary(lekkiDetail()), finished];

function owed(): OwedDto[] {
  if (state.officePaid) return [];
  return [
    {
      circleId: "office",
      circle: "Office circle",
      cycleId: "cy-o3",
      amountMinor: 1_000_000,
      dueOn: dayAt(3),
      recipientName: "Blessing",
      recipientIsMe: false,
      potMinor: 5_000_000,
      lastOne: true,
    },
  ];
}
const home = (): HomeDto => ({
  owed: owed(),
  debts: [],
  savedThisYearMinor: paymentRows()
    .filter((r) => r.kind === "paid")
    .reduce((a, r) => a + r.amountMinor, 0),
  savedCircles: 3,
  nextPot: {
    circleId: "family",
    circle: "Okon family thrift",
    amountMinor: 10_000_000,
    date: dayAt(1),
    moneyMode: "online",
  },
  receivedMinor: 9_000_000,
  receivedCount: 1,
  // the pot from UNN alumni came at the end of that circle, so nothing is left to pay there
  afterPot: [],
  circles: circles(),
});
function upcoming(): UpcomingRowDto[] {
  const rows: UpcomingRowDto[] = [
    {
      date: dayAt(1),
      circleId: "family",
      circle: "Okon family thrift",
      amountMinor: 2_500_000,
      kind: "paid",
      recipientName: "Efe Okon",
      number: 2,
    },
    {
      date: dayAt(1),
      circleId: "family",
      circle: "Okon family thrift",
      amountMinor: 10_000_000,
      kind: "pot",
      recipientName: null,
      number: 2,
    },
    {
      date: dayAt(8),
      circleId: "family",
      circle: "Okon family thrift",
      amountMinor: 2_500_000,
      kind: "autopay",
      recipientName: "Tobi Okon",
      number: 3,
    },
    {
      date: dayAt(33),
      circleId: "office",
      circle: "Office circle",
      amountMinor: 1_000_000,
      kind: "pay",
      recipientName: "Dayo Musa",
      number: 4,
    },
    {
      date: dayAt(63),
      circleId: "office",
      circle: "Office circle",
      amountMinor: 1_000_000,
      kind: "pay",
      recipientName: "Efe Okon",
      number: 5,
    },
    {
      date: dayAt(63),
      circleId: "office",
      circle: "Office circle",
      amountMinor: 5_000_000,
      kind: "pot",
      recipientName: null,
      number: 5,
    },
  ];
  if (!state.officePaid)
    rows.splice(2, 0, {
      date: dayAt(3),
      circleId: "office",
      circle: "Office circle",
      amountMinor: 1_000_000,
      kind: "pay",
      recipientName: "Blessing",
      number: 3,
    });
  return rows;
}
const paymentRows = (): PaymentRowDto[] => [
  ...(state.officePaid
    ? [
        {
          at: new Date().toISOString(),
          kind: "paid" as const,
          circle: "Office circle",
          circleId: "office",
          number: 3,
          amountMinor: 1_000_000,
          reference: "ajo_demo_c3",
          onTime: true,
        },
      ]
    : []),
  {
    at: at(-1, 8, 41),
    kind: "paid",
    circle: "Okon family thrift",
    circleId: "family",
    number: 2,
    amountMinor: 2_500_000,
    reference: "ajo_44fa21c0",
    onTime: true,
  },
  {
    at: at(-8, 8, 40),
    kind: "paid",
    circle: "Okon family thrift",
    circleId: "family",
    number: 1,
    amountMinor: 2_500_000,
    reference: "ajo_0b77e2d1",
    onTime: true,
  },
  {
    at: at(-29, 11, 27),
    kind: "paid",
    circle: "Office circle",
    circleId: "office",
    number: 2,
    amountMinor: 1_000_000,
    reference: "ajo_90e3b7a4",
    onTime: true,
  },
  {
    at: at(-59, 10, 2),
    kind: "paid",
    circle: "Office circle",
    circleId: "office",
    number: 1,
    amountMinor: 1_000_000,
    reference: "ajo_d3c8e6b2",
    onTime: true,
  },
  {
    at: at(-100, 6, 1),
    kind: "received",
    circle: "UNN alumni 2019",
    circleId: "done",
    number: 4,
    amountMinor: 9_000_000,
    reference: "TRF_a19f70",
    onTime: true,
  },
];
const payments = (): PaymentsDto => {
  const rows = paymentRows();
  const paid = rows.filter((r) => r.kind === "paid");
  return {
    rows,
    paidThisYearMinor: paid.reduce((a, r) => a + r.amountMinor, 0),
    receivedThisYearMinor: 9_000_000,
    onTime: paid.length,
    total: paid.length,
  };
};
const row = (
  offset: number,
  kind: string,
  who: string,
  circleId: string,
  circle: string,
  number: number,
  amountMinor: number,
) => ({ at: at(offset, 8 + (number % 9), 14), kind, title: "", who, circleId, circle, number, amountMinor });
const activity = (): ActivityDto => ({
  needsYou: owed(),
  rows: [
    row(-1, "paid", "Dayo Musa", "office", "Office circle", 3, 1_000_000),
    row(-1, "paid", "Tobi Okon", "family", "Okon family thrift", 2, 2_500_000),
    row(-3, "joined", "Ife Balogun", "forming", "Lekki traders", 0, 0),
    row(-6, "paid", "Blessing", "office", "Office circle", 3, 1_000_000),
    row(-6, "received", "Sade Okon", "family", "Okon family thrift", 1, 10_000_000),
  ],
  seenAt: state.activitySeen,
});

function statement(id: string): StatementDto {
  const d = details[id]?.();
  if (!d) throw new ApiError(404, "NOT_FOUND", "Not found");
  const contribution = d.circle.contributionMinor;
  const lines: StatementLineDto[] = [];
  let balance = 0;
  const add = (when: string, kind: string, memo: string, reference: string, amount: number) => {
    balance += amount;
    lines.push({ at: when, kind, memo, reference, amountMinor: amount, balanceMinor: balance });
  };
  let serial = 1000;
  for (const y of d.cycles) {
    if (y.status === "open" && y.id !== d.current?.id) continue;
    for (const [i, m] of d.members.entries()) {
      if (y.status === "open" && m.status !== "paid") continue;
      add(
        m.paidAt && y.id === d.current?.id ? m.paidAt : at(-90 + y.number * 30, 9 + i, 12 + i * 7),
        "contribution",
        `${m.name} paid, cycle ${y.number}`,
        `contribution:ajo_${(serial++).toString(16)}f2c`,
        contribution,
      );
    }
    if (y.status === "paid_out")
      add(
        y.paidOutAt!,
        "payout",
        `Pot to ${y.recipientName}, cycle ${y.number}`,
        `payout:${y.id}:1`,
        -contribution * d.members.length,
      );
  }
  const paidIn = lines.filter((l) => l.amountMinor > 0).reduce((a, l) => a + l.amountMinor, 0);
  return { lines, balanceMinor: balance, paidInMinor: paidIn, paidOutMinor: paidIn - balance, books: BOOKS() };
}
const statementCsv = (id: string) => {
  const s = statement(id);
  return [
    "date,description,reference,amount_ngn,balance_ngn",
    ...s.lines.map(
      (l) =>
        `${l.at},"${l.memo}","${l.reference}",${(l.amountMinor / 100).toFixed(2)},${(l.balanceMinor / 100).toFixed(2)}`,
    ),
  ].join("\r\n");
};
function memberRecord(circleId: string, userId: string): MemberRecordDto {
  const d = details[circleId]?.();
  const m = d?.members.find((x) => x.userId === userId);
  if (!d || !m) throw new ApiError(404, "NOT_FOUND", "Not found");
  const record =
    userId === "u-dayo" ? [true, false, true, true, true, true] : [true, true, true, true, true, true, true, true];
  return {
    name: m.name,
    since: at(-300),
    circle: d.circle.name,
    record,
    onTime: record.filter(Boolean).length,
    total: record.length,
    circlesFinished: 2,
    potsReceived: 2,
  };
}

const adminOverview = (): AdminOverviewDto => ({
  circles: 128,
  members: 1024,
  poolsMinor: 1_843_000_000,
  feesMinor: 27_645_000,
  ajoFeesMinor: 9_215_000,
  overdue: [
    { id: "o1", name: "Yaba market women", number: 4, dueOn: dayAt(-6), daysLate: 6, members: 8, paid: 5 },
    { id: "o2", name: "Ikeja tech circle", number: 2, dueOn: dayAt(-3), daysLate: 3, members: 4, paid: 3 },
    { id: "o3", name: "Surulere friends", number: 7, dueOn: dayAt(-1), daysLate: 1, members: 10, paid: 9 },
  ],
  review: reviewItems,
  audit: [
    { id: 6, at: at(-1, 7, 55), actor: null, action: "contribution.paid", target: "ajo_8f2c41", detail: null },
    {
      id: 5,
      at: at(-1, 7, 55),
      actor: "dayo@example.ng",
      action: "payment.started",
      target: "ajo_8f2c41",
      detail: null,
    },
    { id: 4, at: at(0, 2, 0), actor: null, action: "books.reconciled", target: "all circles", detail: null },
    { id: 3, at: at(-3, 16, 20), actor: "efe@example.ng", action: "session.signed_in", target: "u-efe", detail: null },
    { id: 2, at: at(-28, 6, 1), actor: null, action: "payout.sent", target: "cycle 2, Office circle", detail: null },
  ],
  lastRun: { at: at(0, 2, 0), problems: [] },
});
let reviewItems: AdminOverviewDto["review"] = [
  {
    id: 21,
    at: at(-1, 6, 2),
    action: "payout.failed",
    target: "Cycle 3, Abuja nurses",
    detail: { attempt: 1 },
    refundable: false,
  },
  {
    id: 22,
    at: at(-2, 13, 40),
    action: "payment.duplicate_refund_due",
    target: "ajo_77c1e0",
    detail: { expectedMinor: 1_000_000, gotMinor: 1_000_000 },
    refundable: true,
  },
  {
    id: 23,
    at: at(-2, 9, 5),
    action: "payment.mismatch",
    target: "ajo_31fd92",
    detail: { expectedMinor: 2_000_000, gotMinor: 200_000 },
    refundable: true,
  },
];

const ok = { ok: true };

/** Same paths as the API. Unknown paths answer as the API would, so a mistake in the demo shows up. */
// The picture chosen in Settings. Like everything in the demo, it's gone when the page closes.
let demoPhoto: string | null = null;
let demoQuickUnlock = false;

export const demoPhotoUrl = () => {
  if (!demoPhoto) return null;
  const bytes = Uint8Array.from(atob(demoPhoto), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
};

export async function demoRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  await new Promise((r) => setTimeout(r, 90));
  return answer(method, path.split("?")[0]!, (body ?? {}) as Record<string, any>) as T;
}

function answer(method: string, path: string, body: Record<string, any>): unknown {
  const part = path.split("/").filter(Boolean);
  const newer = toolsAnswer(method, path, part, body, {
    statement: (id) => statement(id),
    people: (id) => details[id]?.().members ?? [],
  });
  if (newer !== undefined) return newer;
  if (method === "GET") {
    if (path === "/auth/options") return { google: false };
    // quick unlock in the demo: the Settings card works; the demo never locks itself
    if (path === "/auth/device/mine") return { on: demoQuickUnlock };
    if (path === "/auth/device") return { trusted: false };
    if (path === "/users/me") {
      if (inTour()) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
      return { user: me, csrfToken: "demo" } satisfies MeDto;
    }
    if (path === "/users/me/sessions") {
      return {
        sessions: [
          { id: "this", device: navigator.userAgent, lastSeenAt: new Date().toISOString(), current: true },
          { id: "phone", device: "Mozilla/5.0 (iPhone) Safari/1", lastSeenAt: at(-2), current: false },
        ],
      };
    }
    if (path === "/me/home") return home();
    if (path === "/me/upcoming") return { rows: upcoming() };
    if (path === "/me/payments") return payments();
    if (path === "/me/activity") return activity();
    if (path === "/circles") return { circles: circles() };
    if (path === "/admin/overview") return adminOverview();
    if (part[0] === "circles" && part[2] === "statement") return statement(part[1]!);
    if (part[0] === "circles" && part[2] === "statement.csv") return statementCsv(part[1]!);
    if (part[0] === "circles" && part[2] === "members") return memberRecord(part[1]!, part[3]!);
    if (part[0] === "circles" && part[1]) {
      if (part[1] === "office" && state.officePaid && justPaid()) return officeAfterPaying();
      const d = details[part[1]];
      if (d) {
        const detail = d();
        return {
          ...detail,
          members: detail.members.map((m) => ({ ...m, remindedByMe: reminded.has(`${part[1]}:${m.userId}`) })),
        };
      }
    }
    if (part[0] === "payments") return paymentStatus(part[1]!);
    if (part[0] === "invites") {
      const d = lekkiDetail();
      return {
        id: "forming",
        name: d.circle.name,
        contributionMinor: d.circle.contributionMinor,
        frequency: "monthly",
        maxMembers: 10,
        status: "forming",
        startsOn: d.circle.startsOn,
        ownerName: "Efe Okon",
        members: 7,
        alreadyMember: false,
        graceDays: 3,
        holdbackPct: 20,
        moneyMode: "online",
        turnMode: lekkiMode,
      };
    }
    throw new ApiError(404, "NOT_FOUND", "Not found");
  }

  if (path === "/auth/code") return { ticketId: "demo" };
  if (path === "/auth/code/verify" || path === "/auth/signin") {
    finishTour();
    return { twoStep: false, created: true };
  }
  if (part[0] === "circles" && part[2] === "turn-mode") {
    lekkiMode = body.mode;
    if (lekkiMode === "owner") lekkiTurns.clear();
    return ok;
  }
  if (part[0] === "circles" && part[2] === "turn") {
    lekkiTurns.set(ME_ID, body.position - 1);
    return ok;
  }
  if (part[0] === "circles" && part[2] === "again") {
    doneAgain = true;
    return { id: "forming" };
  }
  if (part[0] === "circles" && part[2] === "nudge") {
    reminded.add(`${part[1]}:${body.userId}`);
    return ok;
  }
  if (part[0] === "cycles" && part[2] === "contributions") {
    const reference = `ajo_demo_${Date.now().toString(36)}`;
    state.references.set(reference, { circleId: "office", startedAt: Date.now() });
    savePayments();
    return { reference, authorizationUrl: `/demo/circles/office/paid?reference=${reference}`, accessCode: null };
  }
  if (part[0] === "payments" && part[2] === "check") return paymentStatus(part[1]!);
  if (path === "/users/me/photo" && method === "PUT") {
    demoPhoto = String(body.base64);
    me.hasPhoto = true;
    return ok;
  }
  if (path === "/users/me/photo/remove") {
    demoPhoto = null;
    me.hasPhoto = false;
    return ok;
  }
  if (path === "/users/me" && method === "PUT") {
    if (body.name) me.name = body.name;
    if (body.language) me.language = body.language;
    return ok;
  }
  if (path === "/users/me/notifications") {
    me.notify = body as MeDto["user"]["notify"];
    return ok;
  }
  if (path === "/users/me/payout-account/resolve") return { accountName: "EFE OKON" };
  if (path === "/users/me/payout-account") {
    me.payoutAccount = {
      bankCode: body.bankCode,
      bankName: "Your bank",
      last4: String(body.accountNumber).slice(-4),
      accountName: "EFE OKON",
    };
    return { accountName: "EFE OKON" };
  }
  if (path === "/users/me/card/remove") {
    me.card = null;
    return ok;
  }
  if (path === "/users/me/2fa/setup")
    return { secret: "DEMODEMODEMODEMO", otpauthUrl: "otpauth://totp/Ajo:demo?secret=DEMODEMODEMODEMO&issuer=Ajo" };
  if (path === "/users/me/2fa/enable") {
    me.twoStep = true;
    return {
      recoveryCodes: [
        "DEMO1-AAAAA",
        "DEMO2-BBBBB",
        "DEMO3-CCCCC",
        "DEMO4-DDDDD",
        "DEMO5-EEEEE",
        "DEMO6-FFFFF",
        "DEMO7-GGGGG",
        "DEMO8-HHHHH",
      ],
    };
  }
  if (path === "/users/me/2fa/disable") {
    me.twoStep = false;
    return ok;
  }
  if (path === "/auth/device") {
    demoQuickUnlock = true;
    return ok;
  }
  if (path === "/auth/device/forget") {
    demoQuickUnlock = false;
    return ok;
  }
  if (path === "/me/activity/seen") {
    state.activitySeen = new Date().toISOString();
    return ok;
  }
  if (path === "/circles" && method === "POST") return { id: "forming" };
  if (part[0] === "circles" && part[2] === "order") {
    const ids = body.userIds as string[];
    lekkiOrder = ids.map((id) => lekkiOrder.find((p) => p.id === id)!);
    return ok;
  }
  if (part[0] === "circles" && part[2] === "start") {
    lekkiStarted = true;
    return ok;
  }
  if (part[0] === "circles" && part[2] === "invites") {
    return { token: "demo", url: `${window.location.origin}/demo/invites/demo`, expiresAt: at(7) };
  }
  if (part[0] === "admin" && part[1] === "review") {
    reviewItems = reviewItems.filter((r) => r.id !== Number(part[2]));
    return ok;
  }
  if (part[0] === "admin" && part[1] === "reconcile") return { problems: [] };
  if (part[0] === "invites") return { circleId: "forming" };
  // sign-out, autopay, password, support, leave: accepted, and forgotten on reload
  return ok;
}

const justPaid = () => [...state.references.values()].some((r) => Date.now() - r.startedAt < 60_000);

function paymentStatus(reference: string): PaymentStatusDto {
  const r = state.references.get(reference);
  if (!r) throw new ApiError(404, "NOT_FOUND", "Not found");
  // the redirect comes back first; the "webhook" lands a moment later, as it does in real life
  const paid = Date.now() - r.startedAt > 1800;
  if (paid) state.officePaid = true;
  return { reference, status: paid ? "paid" : "pending", circleId: r.circleId, amountMinor: 1_000_000, number: 3 };
}
