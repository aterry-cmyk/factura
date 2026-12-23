import { createPublicKey, verify } from "node:crypto";

// WhatsApp through Telnyx's REST API (no SDK). One Loro WhatsApp number (a Telnyx number connected
// to Loro's WhatsApp Business Account) for everyone. Without the keys, everything says "setup
// needed"; nothing is faked.

export const whatsappConfigured = (): boolean =>
  Boolean(process.env.TELNYX_API_KEY && process.env.TELNYX_PUBLIC_KEY && /^\+[1-9]\d{7,14}$/.test(process.env.TELNYX_WHATSAPP_NUMBER ?? ""));

/** Loro's WhatsApp number as +1…, for wa.me links. */
export const loroNumber = (): string => process.env.TELNYX_WHATSAPP_NUMBER ?? "";

/** Telnyx keys are in (the webhook can be trusted and messages sent), whatever the channel. */
export const telnyxConfigured = (): boolean => Boolean(process.env.TELNYX_API_KEY && process.env.TELNYX_PUBLIC_KEY);

/** Loro's texting number (SMS) as +1…: the same number contractors text, and the one clients get texts from. */
export const smsNumber = (): string => (/^\+[1-9]\d{7,14}$/.test(process.env.TELNYX_SMS_NUMBER ?? "") ? process.env.TELNYX_SMS_NUMBER! : "");

/** Texting through Telnyx is ready: keys plus Loro's SMS number. */
export const textingConfigured = (): boolean => telnyxConfigured() && Boolean(smsNumber());

/** Words the carriers handle themselves (Telnyx answers them from the messaging profile): Loro stays out. */
export const isCarrierKeyword = (text: string): boolean =>
  /^(stop|stopall|unsubscribe|cancel|end|quit|start|unstop|yes|help|info|alto|parar|ayuda)$/i.test(text.trim());

/** One text message from Loro's number. Telnyx splits long ones; we keep them under ten parts. */
export async function sendTelnyxSms(to: string, body: string): Promise<{ ok: true; id: string } | { ok: false; detail: string }> {
  try {
    const res = await fetch(`${apiBase()}/v2/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.TELNYX_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: smsNumber(), to, text: body.replace(/\*([^*\n]+)\*/g, "$1").slice(0, 1500) }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { data?: { id?: string }; errors?: { code?: string; title?: string; detail?: string }[] };
    if (!res.ok) {
      const e = json.errors?.[0];
      return { ok: false, detail: `Telnyx SMS ${res.status}${e?.code ? ` (${e.code})` : ""}: ${e?.detail ?? e?.title ?? "error"}` };
    }
    return { ok: true, id: json.data?.id ?? "" };
  } catch (err) {
    return { ok: false, detail: `Telnyx unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}

const apiBase = () => process.env.TELNYX_API_BASE || "https://api.telnyx.com";

// ---- Webhooks: Telnyx signs "<timestamp>|<raw body>" with Ed25519 ----

const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const MAX_AGE_SECS = 300;

export function verifyTelnyx(rawBody: string, signature: string | null, timestamp: string | null, publicKeyB64: string | undefined, nowSecs = Math.floor(Date.now() / 1000)): boolean {
  if (!signature || !timestamp || !publicKeyB64) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSecs - ts) > MAX_AGE_SECS) return false;
  try {
    const raw = Buffer.from(publicKeyB64, "base64");
    if (raw.length !== 32) return false;
    const key = createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: "der", type: "spki" });
    return verify(null, Buffer.from(`${timestamp}|${rawBody}`), key, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

export interface InboundMedia {
  kind: string;
  url: string;
  id: string;
  mimeType: string;
}
export interface Inbound {
  eventId: string;
  /** How he wrote to Loro: WhatsApp or a plain text message. Loro answers the same way. */
  channel: "whatsapp" | "sms";
  from: string;
  text: string;
  media: InboundMedia | null;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const e164 = (v: string): string | null => (/^\+?[1-9]\d{7,14}$/.test(v) ? (v.startsWith("+") ? v : `+${v}`) : null);

/**
 * An incoming WhatsApp message from a webhook body, or null for anything else (delivery receipts,
 * our own sent messages). Telnyx's docs show the sender both as payload.from.phone_number and as
 * payload.body.from, so both are read; the text is payload.body.text.body (or payload.text).
 */
export function readInbound(json: unknown): Inbound | null {
  const data = obj(obj(json).data);
  if (data.event_type !== "message.received") return null;
  const p = obj(data.payload);
  if (p.direction && p.direction !== "inbound") return null;
  const body = obj(p.body);
  const from = e164(str(obj(p.from).phone_number) || str(body.from) || str(p.from));
  const eventId = str(data.id);
  if (!from || !eventId) return null;
  const text = (str(obj(body.text).body) || str(p.text)).trim();
  const channel = /^(sms|mms)$/i.test(str(p.type)) ? "sms" : "whatsapp";
  let media: InboundMedia | null = null;
  if (channel === "sms") {
    // A text message: an MMS may carry a voice memo (iPhone "audio message") or a photo.
    const m = obj(Array.isArray(p.media) ? p.media[0] : null);
    const type = str(m.content_type);
    if (str(m.url)) media = { kind: type.startsWith("audio/") ? "audio" : type.startsWith("image/") ? "image" : "document", url: str(m.url), id: "", mimeType: type };
  } else {
    const kind = str(body.type);
    if (["audio", "voice", "image", "document", "video"].includes(kind)) {
      const m = obj(body[kind]);
      media = { kind, url: str(m.url), id: str(m.id), mimeType: str(m.mime_type) };
    }
  }
  return { eventId: eventId.slice(0, 120), channel, from, text, media };
}

// ---- Sending ----

export type WaOutcome = { ok: true; id: string } | { ok: false; detail: string };
export type WaTemplate = { name: string; language: string; params: string[] };

async function post(to: string, whatsappMessage: Record<string, unknown>): Promise<WaOutcome> {
  try {
    const res = await fetch(`${apiBase()}/v2/messages/whatsapp`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.TELNYX_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: loroNumber(), to, whatsapp_message: whatsappMessage }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { data?: { id?: string }; errors?: { code?: string; title?: string; detail?: string }[] };
    if (!res.ok) {
      const e = json.errors?.[0];
      return { ok: false, detail: `Telnyx ${res.status}${e?.code ? ` (${e.code})` : ""}: ${e?.detail ?? e?.title ?? "error"}` };
    }
    return { ok: true, id: json.data?.id ?? "" };
  } catch (err) {
    return { ok: false, detail: `Telnyx unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * A message to one WhatsApp number. Free text (and a PDF after it) only within 24 hours of their
 * last message to Loro; outside that WhatsApp needs an approved template.
 */
export async function sendWhatsApp(
  to: string,
  msg: { body: string; document?: { url: string; filename: string } } | { template: WaTemplate } | { audio: string },
): Promise<WaOutcome> {
  // A voice note from Loro: an OGG/Opus link, which WhatsApp plays as a voice message.
  if ("audio" in msg) return post(to, { type: "audio", audio: { link: msg.audio } });
  if ("template" in msg) {
    return post(to, {
      type: "template",
      template: {
        name: msg.template.name,
        language: { policy: "deterministic", code: msg.template.language },
        components: [{ type: "body", parameters: msg.template.params.map((text) => ({ type: "text", text: text.slice(0, 1000) })) }],
      },
    });
  }
  const sent = await post(to, { type: "text", text: { body: msg.body.slice(0, 4000), preview_url: false } });
  if (!sent.ok || !msg.document) return sent;
  return post(to, { type: "document", document: { link: msg.document.url, filename: msg.document.filename } });
}

/** A voice note he sent: the Telnyx copy when there is one, else fetched by its WhatsApp media id. */
export async function fetchMedia(media: InboundMedia, maxBytes: number): Promise<{ ok: true; bytes: Uint8Array; type: string } | { ok: false; detail: string }> {
  let url = "";
  // Telnyx's copy may be a signed link that refuses a second credential, so the key is only sent when asked for.
  let auth = false;
  if (media.url) {
    let host = "";
    try {
      host = new URL(media.url).host;
    } catch {
      return { ok: false, detail: "bad media url" };
    }
    // Only Telnyx's own addresses (or the test stand-in) are fetched.
    // Telnyx keeps voice notes on telnyx.com and in its own cloud storage (telnyxcloudstorage.com).
    const ok = host === "telnyx.com" || host.endsWith(".telnyx.com") || host.endsWith(".telnyxcloudstorage.com") || host === new URL(apiBase()).host;
    if (!ok) return { ok: false, detail: `media from an unexpected address: ${host}` };
    url = media.url;
  } else if (/^[\w.-]{1,200}$/.test(media.id)) {
    url = `${apiBase()}/v2/whatsapp/media/${encodeURIComponent(loroNumber())}/${encodeURIComponent(media.id)}`;
    auth = true;
  } else return { ok: false, detail: "no media url or id" };
  try {
    const get = (withKey: boolean) =>
      fetch(url, { headers: withKey ? { Authorization: `Bearer ${process.env.TELNYX_API_KEY}` } : {}, signal: AbortSignal.timeout(20_000) });
    let res = await get(auth);
    if (!auth && (res.status === 401 || res.status === 403)) res = await get(true);
    if (!res.ok) return { ok: false, detail: `media ${res.status}` };
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > maxBytes) return { ok: false, detail: "media too big" };
    return { ok: true, bytes, type: media.mimeType || res.headers.get("content-type") || "" };
  } catch (err) {
    return { ok: false, detail: `media unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}
