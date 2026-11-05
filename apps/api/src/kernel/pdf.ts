// A one-page PDF with no dependency: text in the two fonts every reader has, and a QR drawn as squares.
// Naira is written NGN here: the built-in fonts have no naira sign.

export type PdfBlock =
  | {
      kind: "text";
      x: number;
      y: number;
      size: number;
      text: string;
      mono?: boolean;
      bold?: boolean;
      color?: [number, number, number];
    }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; width?: number }
  | { kind: "qr"; x: number; y: number; size: number; modules: boolean[][] };

/** Only what the built-in fonts can draw, and nothing that could close a string early. */
const safe = (s: string) =>
  s
    .replaceAll("₦", "NGN ")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/[\\()]/g, (c) => `\\${c}`);

const draw = (b: PdfBlock) => {
  if (b.kind === "text") {
    const font = b.mono ? (b.bold ? "F4" : "F3") : b.bold ? "F2" : "F1";
    const [r, g, bl] = b.color ?? [0.05, 0.05, 0.05];
    return `${r} ${g} ${bl} rg BT /${font} ${b.size} Tf ${b.x} ${b.y} Td (${safe(b.text)}) Tj ET`;
  }
  if (b.kind === "line") return `0 0 0 RG ${b.width ?? 1} w ${b.x1} ${b.y1} m ${b.x2} ${b.y2} l S`;
  const cell = b.size / b.modules.length;
  const squares: string[] = ["0 0 0 rg"];
  b.modules.forEach((row, r) =>
    row.forEach((on, c) => {
      if (on)
        squares.push(
          `${(b.x + c * cell).toFixed(2)} ${(b.y + b.size - (r + 1) * cell).toFixed(2)} ${cell.toFixed(2)} ${cell.toFixed(2)} re f`,
        );
    }),
  );
  return squares.join("\n");
};

export function onePagePdf(blocks: PdfBlock[], title: string) {
  const content = blocks.map(draw).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 595] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R /F4 8 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>",
    `<< /Title (${safe(title)}) /Producer (Ajo) >>`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
