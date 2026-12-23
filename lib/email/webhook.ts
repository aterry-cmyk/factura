import { createHmac, timingSafeEqual } from "node:crypto";

// Resend's webhooks are signed the Svix way: HMAC-SHA256 over "id.timestamp.body" with the secret
// (whsec_ + base64), sent as "v1,<base64>" (several, space-separated, while a secret rotates).
export function verifyResend(raw: string, h: { id: string | null; timestamp: string | null; signature: string | null }, secret: string | undefined, nowSecs = Math.floor(Date.now() / 1000)): boolean {
  if (!secret || !h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSecs - ts) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const want = createHmac("sha256", key).update(`${h.id}.${h.timestamp}.${raw}`).digest();
  return h.signature.split(" ").some((part) => {
    const [v, sig] = part.split(",");
    if (v !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

export interface EmailEvent {
  type: string;
  emailId: string;
  to: string;
  documentId: string;
  bounce: string;
}

/** The parts of a Resend email event Loro uses. Anything else: null. */
export function readEmailEvent(json: unknown): EmailEvent | null {
  const j = json as { type?: unknown; data?: { email_id?: unknown; to?: unknown; tags?: unknown; bounce?: { message?: unknown; type?: unknown } } };
  if (typeof j?.type !== "string" || !j.type.startsWith("email.") || typeof j.data?.email_id !== "string") return null;
  const tags = j.data.tags;
  const doc = Array.isArray(tags)
    ? (tags as { name?: unknown; value?: unknown }[]).find((t) => t?.name === "doc")?.value
    : (tags as Record<string, unknown> | undefined)?.doc;
  const to = Array.isArray(j.data.to) ? String(j.data.to[0] ?? "") : String(j.data.to ?? "");
  return {
    type: j.type,
    emailId: j.data.email_id,
    to: to.slice(0, 254),
    documentId: typeof doc === "string" && /^[0-9a-f-]{36}$/i.test(doc) ? doc : "",
    bounce: [j.data.bounce?.type, j.data.bounce?.message].filter((x) => typeof x === "string" && x).join(": ").slice(0, 300),
  };
}

/** Which email events go in the document's history. */
export const EMAIL_EVENT_KIND: Record<string, string> = {
  "email.delivered": "email_delivered",
  "email.opened": "email_opened",
  "email.clicked": "email_clicked",
  "email.bounced": "email_bounced",
  "email.complained": "email_complained",
};
