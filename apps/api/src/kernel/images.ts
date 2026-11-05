import { AppError } from "./errors.js";

/**
 * What a picture really is, from its first bytes: never from what the browser claims. An SVG or anything else
 * that can run code in a browser is refused, because it isn't on this list.
 */
export function readImage(base64: string, maxBytes: number) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new AppError("BAD_IMAGE");
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > maxBytes) throw new AppError("BAD_IMAGE", "That picture is too large");
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp =
    bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP";
  const type = isJpeg ? "image/jpeg" : isPng ? "image/png" : isWebp ? "image/webp" : null;
  if (!type) throw new AppError("BAD_IMAGE");
  return { bytes, type };
}
