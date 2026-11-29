import { paymentFeeMinor } from "@ajo/shared/rules";
import type {
  BookDto,
  CircleTurnsDto,
  DisputeDto,
  GoalDto,
  MessageDto,
  PublicReceiptDto,
  ReceiptDto,
  RecordDto,
  RecordShareDto,
  WallPostDto,
} from "@ajo/shared";
import { genesisHash, maskedName } from "@ajo/shared/rules";
import { ApiError } from "./api";
import { sealHash } from "./media";

// The newer screens, in the demo: the same shapes, from memory in this tab. Nothing reaches a server.

const DAY = 86_400_000;
const when = (offset: number) => new Date(Date.now() + offset * DAY).toISOString();
const day = (offset: number) => when(offset).slice(0, 10);

/** Files sent in the demo stay in this tab only. */
const demoFiles = new Map<string, { name: string; type: string; size: number; url: string }>();
export const demoFileUrl = (id: string) => demoFiles.get(id)?.url;
const demoFile = (id?: string) => {
  const f = id ? demoFiles.get(id) : undefined;
  return f && id ? { id, name: f.name, type: f.type, size: f.size } : null;
};
const DEMO_NAMES: Record<string, string> = {
  "u-ada": "Ada Obi",
  "u-bola": "Bola Ade",
  "u-blessing": "Blessing",
  "u-dayo": "Dayo Musa",
};

const wallPost = (id: string, fromId: string, fromName: string, body: string, offset: number): WallPostDto => ({
  id,
  file: null,
  fromId,
  fromName,
  hasPhoto: false,
  body,
  at: when(offset),
  mine: false,
  canRemove: false,
});

const state = {
  wall: [
    wallPost("w2", "u-blessing", "Blessing", "Thank you all. My rent is sorted once this one lands.", -0.2),
    wallPost("w1", "u-ada", "Ada Obi", "Reminder: cycle 3 is due this week. Four of us have paid already.", -1),
  ],
  swaps: [
    {
      id: "swap-1",
      fromId: "u-dayo",
      fromName: "Dayo Musa",
      toId: "u-efe",
      toName: "Efe Okon",
      reason: "My rent is due next month",
      status: "asked",
      at: when(-1),
      forMe: true,
      fromMe: false,
    },
  ] as CircleTurnsDto["swaps"],
  votes: [
    {
      id: "vote-old",
      kind: "emergency_turn",
      subjectName: "Bola Ade",
      askedByName: "Bola Ade",
      reason: "Hospital bill",
      status: "passed",
      yes: 3,
      no: 1,
      eligible: 4,
      expiresAt: when(-20),
    },
  ] as CircleTurnsDto["votes"],
  messages: [
    {
      id: "m1",
      fromId: "u-efe",
      fromName: "Efe Okon",
      toId: "u-ada",
      toName: "Ada Obi",
      body: "Please can we talk about the date for next month?",
      file: null,
      readAt: when(-2.9),
      at: when(-3),
      mine: true,
    },
    {
      id: "m2",
      fromId: "u-ada",
      fromName: "Ada Obi",
      toId: "u-efe",
      toName: "Efe Okon",
      body: "Of course. It stays the same unless everyone agrees.",
      file: null,
      readAt: when(-1.9),
      at: when(-2),
      mine: false,
    },
  ] as MessageDto[],
  disputes: [] as DisputeDto[],
  goals: [{ id: "g1", name: "School fees", targetMinor: 15_000_000, byDate: day(70) }] as {
    id: string;
    name: string;
    targetMinor: number;
    byDate: string;
  }[],
  links: [] as RecordShareDto[],
};

const ok = { ok: true };
const RECORD: RecordDto = {
  name: "Efe Okon",
  since: when(-400),
  onTime: 22,
  late: 1,
  missed: 0,
  total: 23,
  owesNow: false,
  circlesFinished: 2,
  potsReceived: 2,
  expiresAt: null,
};

/** A real chain with real hashes, so the demo's seal is checked exactly as a real one is. */
async function demoBook(
  circleId: string,
  lines: { at: string; kind: string; memo: string; reference: string; amountMinor: number }[],
) {
  const genesis = genesisHash(circleId);
  const out: BookDto["lines"] = [];
  let prev = genesis;
  for (const [i, l] of lines.entries()) {
    const canon = JSON.stringify({
      seq: i + 1,
      at: l.at,
      kind: l.kind,
      reference: l.reference,
      memo: l.memo,
      pool: l.amountMinor,
      held: 0,
    });
    const hash = await sealHash(prev, canon);
    out.push({ seq: i + 1, prevHash: prev, hash, canon });
    prev = hash;
  }
  return { genesis, tip: out.at(-1)?.hash ?? null, lines: out } satisfies BookDto;
}

/** A payment made in the demo just now carries its own time in its reference (ajo_demo_<time in base 36>). */
const madeNow = (reference: string) => {
  const t = reference.startsWith("ajo_demo_") ? Number.parseInt(reference.slice(9), 36) : Number.NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const receiptFor = (reference: string): ReceiptDto => ({
  kind: "paid",
  amountMinor: 1_000_000,
  feeMinor: paymentFeeMinor(1_000_000),
  heldBackMinor: 0,
  deductedMinor: 0,
  circle: "Office circle",
  circleId: "office",
  number: madeNow(reference) ? 3 : 2,
  at: madeNow(reference) ?? when(-28),
  reference,
  name: "Efe Okon",
  onTime: true,
  verifyUrl: `${window.location.origin}/demo/r/demo-receipt`,
  seal: { seq: 7, hash: "4f8a1c0de2b64f6a9d7e3b1c5a2f8e40c1d9b7a63e5f2d8c04b1a7e6f9c3d210" },
});

/** Undefined means this isn't one of the newer routes: the older demo answers it. */
export function toolsAnswer(
  method: string,
  path: string,
  part: string[],
  body: Record<string, any>,
  helpers: {
    statement: (id: string) => {
      lines: { at: string; kind: string; memo: string; reference: string; amountMinor: number }[];
    };
    people: (id: string) => { userId: string; name: string }[];
  },
): unknown {
  const circle = part[0] === "circles" ? part[1] : undefined;

  // ---- reading ----
  if (method === "GET") {
    if (circle && part[2] === "book") return demoBook(circle, helpers.statement(circle).lines);
    if (circle && part[2] === "turns") {
      return {
        swaps: state.swaps,
        votes: state.votes,
        openVote: state.votes.some((v) => v.status === "open")
          ? { id: state.votes.find((v) => v.status === "open")!.id, myBallot: null, canVote: true }
          : null,
        handover: null,
        coOwnerIds: [],
        myRole: "member",
        shareRecord: false,
      } satisfies CircleTurnsDto;
    }
    if (circle && part[2] === "wall") return { posts: state.wall };
    if (circle && part[2] === "messages") return { messages: state.messages };
    if (circle && part[2] === "disputes") return { disputes: state.disputes };
    if (circle && part[2] === "cash") return { records: [] };
    if (part[0] === "payments" && part[2] === "receipt") return receiptFor(part[1]!);
    if (part[0] === "payments" && part[2] === "receipt.pdf") {
      return `Ajo demo receipt\n\nThis is a demo, so no money moved.\nA real receipt downloads as a PDF with its QR code.\nReference: ${part[1]}\n`;
    }
    if (part[0] === "receipts") {
      if (part[1] !== "demo-receipt") throw new ApiError(404, "NOT_FOUND", "Not found");
      return {
        kind: "paid",
        amountMinor: 1_000_000,
        circle: "Office circle",
        number: 2,
        at: when(-28),
        name: maskedName("Efe Okon"),
        seal: { seq: 7, hash: "4f8a1c0de2b64f6a" },
      } satisfies PublicReceiptDto;
    }
    if (path === "/status") {
      return { status: "ok", database: true, jobs: true, books: { balanced: true, checkedAt: when(0) }, at: when(0) };
    }
    if (path === "/me/record") return RECORD;
    if (path === "/me/record/links") return { links: state.links };
    if (part[0] === "records") return { ...RECORD, expiresAt: when(30) };
    if (path === "/me/goals") {
      return {
        goals: state.goals.map(
          (g): GoalDto => ({
            ...g,
            expectedMinor: 10_000_000,
            pots: [{ circleId: "family", circle: "Okon family thrift", date: day(1), amountMinor: 10_000_000 }],
            monthsLeft: 3,
            weeksLeft: 10,
          }),
        ),
      };
    }
    if (path === "/admin/disputes") {
      return {
        disputes: state.disputes.map((d) => ({
          id: d.id,
          circle: "Office circle",
          number: d.number,
          name: d.name,
          reference: d.reference,
          message: d.message,
          answerBy: d.answerBy,
          at: d.at,
          hasProof: d.hasProof,
        })),
      };
    }
    if (part[0] === "users" && part[2] === "payment-method") return { status: "done" };
    return undefined;
  }

  // ---- writing ----
  if (part[0] === "swaps" && part[2] === "decide") {
    state.swaps = state.swaps.map((s) =>
      s.id === part[1]
        ? { ...s, status: body.yes ? "agreed" : s.fromMe ? "cancelled" : "declined", forMe: false, fromMe: false }
        : s,
    );
    return ok;
  }
  if (circle && part[2] === "swaps") {
    const to = helpers.people(circle).find((p) => p.userId === body.toUserId);
    state.swaps = [
      {
        id: `swap-${Date.now()}`,
        fromId: "u-efe",
        fromName: "Efe Okon",
        toId: body.toUserId,
        toName: to?.name ?? "",
        reason: body.reason ?? null,
        status: "asked",
        at: when(0),
        forMe: false,
        fromMe: true,
      },
      ...state.swaps,
    ];
    return ok;
  }
  if (circle && part[2] === "votes") {
    state.votes = [
      {
        id: `vote-${Date.now()}`,
        kind: part[3] === "emergency" ? "emergency_turn" : "replace_owner",
        subjectName:
          part[3] === "emergency"
            ? "Efe Okon"
            : (helpers.people(circle).find((p) => p.userId === body.newOwnerId)?.name ?? ""),
        askedByName: "Efe Okon",
        reason: body.reason,
        status: "open",
        yes: 0,
        no: 0,
        eligible: 4,
        expiresAt: when(3),
      },
      ...state.votes,
    ];
    return ok;
  }
  if (part[0] === "votes" && part[2] === "ballot") {
    state.votes = state.votes.map((v) =>
      v.id === part[1] ? { ...v, status: "passed", yes: v.yes + (body.yes ? 3 : 0), no: v.no + (body.yes ? 0 : 1) } : v,
    );
    return ok;
  }
  if (circle && (part[2] === "handover" || part[2] === "co-owner" || part[2] === "share-record" || part[2] === "cash"))
    return ok;
  if (circle && part[2] === "order" && part[3] === "by-record") return ok;
  if (circle && part[2] === "wall" && part[4] === "remove") {
    state.wall = state.wall.filter((p) => p.id !== part[3]);
    return ok;
  }
  if (circle && part[2] === "files") {
    const id = `f-${Date.now()}`;
    const type = String(body.base64).startsWith("JVBER") ? "application/pdf" : "image/jpeg";
    const size = Math.round((String(body.base64).length * 3) / 4);
    demoFiles.set(id, { name: String(body.name), type, size, url: `data:${type};base64,${body.base64}` });
    return { id, name: body.name, type, size };
  }
  if (circle && part[2] === "wall") {
    state.wall = [
      {
        id: `w-${Date.now()}`,
        file: demoFile(body.fileId),
        fromId: "u-efe",
        fromName: "Efe Okon",
        hasPhoto: false,
        body: body.body ?? "",
        at: when(0),
        mine: true,
        canRemove: true,
      },
      ...state.wall,
    ];
    return state.wall[0];
  }
  if (circle && part[2] === "messages") {
    state.messages = [
      ...state.messages,
      {
        id: `m-${Date.now()}`,
        file: demoFile(body.fileId),
        fromId: "u-efe",
        fromName: "Efe Okon",
        toId: body.toUserId ?? "u-ada",
        toName: DEMO_NAMES[body.toUserId ?? "u-ada"] ?? "Ada Obi",
        body: body.body ?? "",
        readAt: null,
        at: when(0),
        mine: true,
      },
    ];
    return state.messages.at(-1);
  }
  if (part[0] === "cycles" && part[2] === "disputes") {
    state.disputes = [
      {
        id: `d-${Date.now()}`,
        cycleId: part[1]!,
        number: 3,
        name: "Efe Okon",
        isMine: true,
        reference: body.reference ?? null,
        message: body.message,
        status: "open",
        answerBy: when(2),
        at: when(0),
        hasProof: !!body.proofBase64,
        events: [
          { what: "You told us. Nobody can mark this payment as missed while we check.", at: when(0) },
          { what: "A person at Ajo will look for it, and answer within 48 hours.", at: when(0) },
        ],
      },
      ...state.disputes,
    ];
    return { id: state.disputes[0]!.id };
  }
  if (part[0] === "admin" && part[1] === "disputes") {
    state.disputes = state.disputes.map((d) =>
      d.id === part[2] ? { ...d, status: body.found ? "found" : "not_found" } : d,
    );
    return ok;
  }
  if (path === "/me/record/links") {
    const id = `l-${Date.now()}`;
    state.links = [{ id, expiresAt: when(30), createdAt: when(0), views: 0 }, ...state.links];
    return { id, url: `${window.location.origin}/demo/record/${id}`, expiresAt: when(30) };
  }
  if (part[0] === "me" && part[1] === "record" && part[4] === "revoke") {
    state.links = state.links.filter((l) => l.id !== part[3]);
    return ok;
  }
  if (path === "/me/goals") {
    state.goals = [
      ...state.goals,
      { id: `g-${Date.now()}`, name: body.name, targetMinor: body.targetMinor, byDate: body.byDate },
    ];
    return { id: "new" };
  }
  if (part[0] === "me" && part[1] === "goals" && part[3] === "remove") {
    state.goals = state.goals.filter((g) => g.id !== part[2]);
    return ok;
  }
  if (path === "/users/me/payment-method") return { reference: "demo", authorizationUrl: "#" };
  if (path === "/users/me/email") return { ticketId: "demo" };
  if (path === "/users/me/phone") return { ticketId: "demo" };
  return undefined;
}
