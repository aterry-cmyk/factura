import { createHmac, timingSafeEqual } from "node:crypto";

// The PDF of a document, for the owner's own WhatsApp: drafts aren't public (a client never sees a
// draft), so the link Loro sends is signed for that one document and expires after a day. WhatsApp
// fetches it right away and keeps its own copy in the chat.

const TTL_SECS = 24 * 60 * 60;
const key = (): string => createHmac("sha256", process.env.SESSION_SECRET || process.env.TELNYX_API_KEY || "").update("loro-pdf-v1").digest("hex");
const sig = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

export function pdfLink(base: string, doc: { accountId: string; id: string }, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ a: doc.accountId, d: doc.id, e: Math.floor(now / 1000) + TTL_SECS })).toString("base64url");
  return `${base.replace(/\/$/, "")}/api/whatsapp/pdf/${payload}.${sig(payload)}`;
}

export function readPdfLink(token: string, now = Date.now()): { accountId: string; docId: string } | null {
  const [payload, mac] = token.split(".");
  if (!payload || !mac || !(process.env.SESSION_SECRET || process.env.TELNYX_API_KEY)) return null;
  const want = Buffer.from(sig(payload));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const j = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { a?: string; d?: string; e?: number };
    if (!j.a || !j.d || !j.e || j.e < Math.floor(now / 1000)) return null;
    return { accountId: j.a, docId: j.d };
  } catch {
    return null;
  }
}
