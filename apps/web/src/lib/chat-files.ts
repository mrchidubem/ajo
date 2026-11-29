import { API_BASE, isDemo } from "./api";
import { demoFileUrl } from "./demo-tools";

/** The address of a chat file. Opening it needs your session, and the server checks you may see it. */
export const chatFileUrl = (circleId: string, fileId: string) =>
  isDemo ? (demoFileUrl(fileId) ?? "") : `${API_BASE}/circles/${circleId}/files/${fileId}`;

/** 1.2 MB, as "1.2 MB" or "640 KB". */
export const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** A file as base64, for the upload. */
export async function fileBase64(file: Blob) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
