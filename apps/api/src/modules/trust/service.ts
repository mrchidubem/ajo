import { createHash } from "node:crypto";
import {
  type BookDto,
  genesisHash,
  maskedName,
  type PublicReceiptDto,
  type ReceiptDto,
  type RecordDto,
  type RecordShareDto,
} from "@ajo/shared";
import QRCode from "qrcode";
import type { Config } from "../../config.js";
import { audit } from "../../kernel/audit.js";
import { hmacBase64, randomToken, sameText } from "../../kernel/crypto.js";
import type { Db } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import { naira } from "../../kernel/money.js";
import { onePagePdf, type PdfBlock } from "../../kernel/pdf.js";
import type { LedgerRepository } from "../ledger/repository.js";
import type { RecordRow, TrustRepository } from "./repository.js";

const SHARE_DAYS = 30;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const iso = (v: string) => new Date(v).toISOString();

/** The parts of Ajo a member can check for themselves, or show someone else, without trusting Ajo's word. */
export class TrustService {
  constructor(
    private readonly db: Db,
    private readonly repo: TrustRepository,
    private readonly ledger: LedgerRepository,
    private readonly cfg: Config,
  ) {}

  // ---- the sealed book (F5) ----

  /** Every sealed line. The browser redoes the sums itself, so it doesn't have to take our word. */
  async book(circleId: string, userId: string): Promise<BookDto> {
    if (!(await this.repo.isMember(this.db, circleId, userId))) throw new AppError("NOT_FOUND");
    const lines = await this.ledger.bookLines(this.db, circleId);
    return {
      genesis: genesisHash(circleId),
      tip: lines.at(-1)?.hash ?? null,
      lines: lines.map((l) => ({ seq: l.seq, prevHash: l.prev_hash, hash: l.hash, canon: l.canon })),
    };
  }

  // ---- receipts anyone can check (F6) ----

  private sign(kind: "c" | "p", id: string) {
    return hmacBase64(this.cfg.CSRF_SECRET, `receipt:${kind}:${id}`);
  }
  private token(kind: "c" | "p", id: string) {
    return `${kind}.${id}.${this.sign(kind, id)}`;
  }

  async receipt(reference: string, userId: string): Promise<ReceiptDto> {
    const c = await this.repo.contributionForPayer(this.db, reference, userId);
    if (c) {
      const token = this.token("c", c.id);
      const seal = await this.ledger.sealOfTransaction(this.db, `contribution:${c.id}`);
      return {
        kind: "paid",
        amountMinor: c.amount_minor,
        feeMinor: c.fee_minor,
        heldBackMinor: 0,
        deductedMinor: 0,
        circle: c.circle,
        circleId: c.circle_id,
        number: c.number,
        at: iso(c.paid_at),
        reference: c.reference,
        name: c.payer,
        onTime: c.on_time,
        verifyUrl: `${this.cfg.APP_URL}/r/${token}`,
        seal: seal ?? null,
      };
    }
    const p = await this.repo.potForRecipient(this.db, reference, userId);
    if (!p) throw new AppError("NOT_FOUND");
    const token = this.token("p", p.id);
    const seal = await this.ledger.sealOfTransaction(this.db, `payout:${p.id}:${p.payout_attempt}`);
    return {
      kind: "received",
      amountMinor: p.net_minor ?? 0,
      feeMinor: 0,
      heldBackMinor: p.holdback_minor,
      deductedMinor: p.deducted_minor,
      circle: p.circle,
      circleId: p.circle_id,
      number: p.number,
      at: iso(p.paid_out_at),
      reference,
      name: p.payer,
      onTime: true,
      verifyUrl: `${this.cfg.APP_URL}/r/${token}`,
      seal: seal ?? null,
    };
  }

  /** A forged or changed token looks exactly like one that never existed. A stranger sees only initials. */
  async publicReceipt(token: string): Promise<PublicReceiptDto> {
    const [kind, id, signature] = token.split(".");
    if ((kind !== "c" && kind !== "p") || !id || !signature || !sameText(signature, this.sign(kind, id)))
      throw new AppError("NOT_FOUND");
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError("NOT_FOUND");
    if (kind === "c") {
      const c = await this.repo.contributionById(this.db, id);
      if (!c) throw new AppError("NOT_FOUND");
      const seal = await this.ledger.sealOfTransaction(this.db, `contribution:${id}`);
      return {
        kind: "paid",
        amountMinor: c.amount_minor,
        circle: c.circle,
        number: c.number,
        at: iso(c.paid_at),
        name: maskedName(c.payer),
        seal: seal ?? null,
      };
    }
    const p = await this.repo.potById(this.db, id);
    if (!p) throw new AppError("NOT_FOUND");
    const seal = await this.ledger.sealOfTransaction(this.db, `payout:${id}:${p.payout_attempt}`);
    return {
      kind: "received",
      amountMinor: p.net_minor ?? 0,
      circle: p.circle,
      number: p.number,
      at: iso(p.paid_out_at),
      name: maskedName(p.payer),
      seal: seal ?? null,
    };
  }

  /** The approved design's Download: a real file, with the same QR as the screen. */
  async receiptPdf(reference: string, userId: string) {
    const r = await this.receipt(reference, userId);
    const qr = QRCode.create(r.verifyUrl, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    const modules = Array.from({ length: n }, (_, row) =>
      Array.from({ length: n }, (_, col) => qr.modules.get(row, col) === 1),
    );
    const hot: [number, number, number] = [0.79, 0.2, 0.06];
    const rows: [string, string][] = [
      [r.kind === "paid" ? "Paid by" : "Received by", r.name],
      ["Circle", r.circle],
      ["Cycle", String(r.number)],
      ["Date", new Date(r.at).toISOString().slice(0, 10)],
      [r.kind === "paid" ? "Contribution" : "Sent to your bank", naira(r.amountMinor)],
      ...(r.feeMinor ? ([["Payment fee", naira(r.feeMinor)]] as [string, string][]) : []),
      ...(r.heldBackMinor
        ? ([["Held back, comes home as you pay", naira(r.heldBackMinor)]] as [string, string][])
        : []),
      ...(r.deductedMinor ? ([["Paid towards what you owed", naira(r.deductedMinor)]] as [string, string][]) : []),
      ["Reference", r.reference.slice(0, 36)],
    ];
    const blocks: PdfBlock[] = [
      { kind: "text", x: 32, y: 545, size: 24, bold: true, text: "ajo." },
      { kind: "line", x1: 32, y1: 532, x2: 388, y2: 532, width: 2 },
      { kind: "text", x: 32, y: 500, size: 18, bold: true, text: "Receipt" },
      {
        kind: "text",
        x: 32,
        y: 478,
        size: 14,
        mono: true,
        bold: true,
        color: hot,
        text: r.kind === "paid" ? "PAID" : "POT SENT",
      },
    ];
    rows.forEach(([k, v], i) => {
      const y = 448 - i * 22;
      blocks.push({ kind: "text", x: 32, y, size: 10, text: k });
      blocks.push({ kind: "text", x: 190, y, size: 10, mono: true, text: v });
      blocks.push({ kind: "line", x1: 32, y1: y - 7, x2: 388, y2: y - 7, width: 0.3 });
    });
    blocks.push({ kind: "qr", x: 32, y: 96, size: 104, modules });
    blocks.push({ kind: "text", x: 150, y: 184, size: 10, bold: true, text: "Scan to check this is genuine." });
    if (r.seal) {
      blocks.push({ kind: "text", x: 150, y: 166, size: 9, text: `Sealed in the circle's book, line ${r.seal.seq}:` });
      blocks.push({ kind: "text", x: 150, y: 152, size: 8, mono: true, text: r.seal.hash.slice(0, 32) });
      blocks.push({ kind: "text", x: 150, y: 142, size: 8, mono: true, text: r.seal.hash.slice(32) });
    }
    blocks.push({ kind: "text", x: 32, y: 60, size: 9, text: "Test mode: no real money moved." });
    return onePagePdf(blocks, `Ajo receipt ${r.reference.slice(0, 20)}`);
  }

  // ---- your record, by your own link (F7) ----

  private toRecord(r: RecordRow): Omit<RecordDto, "expiresAt"> {
    const total = r.on_time + r.late + r.missed;
    return {
      name: r.name,
      since: iso(r.since),
      onTime: r.on_time,
      late: r.late,
      missed: r.missed,
      total,
      owesNow: r.open_debts > 0,
      circlesFinished: r.circles_finished,
      potsReceived: r.pots_received,
    };
  }

  async myRecord(userId: string) {
    const r = await this.repo.recordFor(this.db, userId);
    if (!r) throw new AppError("NOT_FOUND");
    return { ...this.toRecord(r), expiresAt: null };
  }

  async createShare(userId: string) {
    const token = randomToken(24);
    const s = await this.repo.createShare(this.db, userId, hashToken(token), SHARE_DAYS);
    await audit(this.db, "record.link_created", s.id, { days: SHARE_DAYS }, userId);
    return { id: s.id, url: `${this.cfg.APP_URL}/record/${token}`, expiresAt: iso(s.expires_at) };
  }
  async listShares(userId: string): Promise<RecordShareDto[]> {
    return (await this.repo.shares(this.db, userId)).map((s) => ({
      id: s.id,
      expiresAt: iso(s.expires_at),
      createdAt: iso(s.created_at),
      views: s.views,
    }));
  }
  async revokeShare(userId: string, id: string) {
    await this.repo.revokeShare(this.db, userId, id);
    await audit(this.db, "record.link_revoked", id, null, userId);
  }
  async sharedRecord(token: string): Promise<RecordDto> {
    const s = await this.repo.openShare(this.db, hashToken(token));
    if (!s) throw new AppError("NOT_FOUND");
    const r = await this.repo.recordFor(this.db, s.user_id);
    if (!r) throw new AppError("NOT_FOUND");
    return { ...this.toRecord(r), expiresAt: iso(s.expires_at) };
  }
}
