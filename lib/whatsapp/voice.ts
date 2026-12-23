import { createHmac, timingSafeEqual } from "node:crypto";
import type { VoiceSpec } from "../speech";

// Loro answering a voice note with a voice note. The words go into a short-lived signed link; when
// Telnyx fetches it, /api/whatsapp/say turns them into speech with Azure (Loro's own voice). Nothing
// is stored, and nobody can make the link say anything else: the signature covers the words.

const TTL_SECS = 60 * 60;

const key = (): string => createHmac("sha256", process.env.SESSION_SECRET || process.env.TELNYX_API_KEY || "").update("loro-say-v1").digest("hex");
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const sig = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

/** A link whose audio says these words in this voice, good for an hour. */
export function sayLink(base: string, words: { text: string; spec: VoiceSpec }, now = Date.now()): string {
  const payload = b64(JSON.stringify({ t: words.text.slice(0, 900), s: words.spec, e: Math.floor(now / 1000) + TTL_SECS }));
  return `${base.replace(/\/$/, "")}/api/whatsapp/say/${payload}.${sig(payload)}`;
}

/** The words in a link Loro made, or null for a forged, changed or expired one. */
export function readSayLink(token: string, now = Date.now()): { text: string; spec: VoiceSpec } | null {
  const [payload, mac] = token.split(".");
  if (!payload || !mac || !(process.env.SESSION_SECRET || process.env.TELNYX_API_KEY)) return null;
  const want = Buffer.from(sig(payload));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const j = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { t?: string; s?: VoiceSpec; e?: number };
    if (!j.t || !j.s || !j.e || j.e < Math.floor(now / 1000)) return null;
    if (!(j.s.p === "openai" || j.s.p === "azure")) return null;
    return { text: j.t, spec: j.s };
  } catch {
    return null;
  }
}

/**
 * What Loro says out loud for a written reply: no links, emojis, *bold* stars or numbered menus read
 * as "uno punto"; long replies cut at a sentence. The written message still carries everything.
 */
export function spoken(body: string, lang: "es" | "en"): string {
  let t = body
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_~]/g, "")
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, "")
    .replace(/^\(\d+\/\d+\)\s*/gm, "");
  // "1. Enviar al cliente" → "uno, enviar al cliente".
  const nums = lang === "es" ? ["uno", "dos", "tres", "cuatro", "cinco", "seis"] : ["one", "two", "three", "four", "five", "six"];
  t = t.replace(/^\s*(\d)\.\s+/gm, (_m, d: string) => `${nums[Number(d) - 1] ?? d}, `);
  t = t.replace(/:\s*$/gm, ".").replace(/\n{2,}/g, ". ").replace(/\n/g, ". ").replace(/\s+/g, " ").replace(/(\.\s*){2,}/g, ". ").trim();
  if (t.length > 600) t = (t.slice(0, 600).match(/^.*[.?!]/)?.[0] ?? t.slice(0, 600)).trim();
  return t;
}
