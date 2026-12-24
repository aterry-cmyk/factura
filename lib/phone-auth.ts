import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { isDemo } from "./demo";
import type { Lang } from "./types";
import { normalizePhone } from "./validate";
import { sendTelnyxSms, textingConfigured } from "./whatsapp/telnyx";

// Signing in with a phone number. Loro texts a six-digit code from its own number (Telnyx); the
// code is kept only as a hash, lasts ten minutes and dies after five wrong tries. Proving the
// number either signs the person in (a number that already signs in), or hands back a short-lived
// signed "proof" the sign-up or a first email sign-in finishes with. Nothing here creates a person.

export const CODE_MINUTES = 10;
export const RESEND_SECONDS = 30;
export const MAX_TRIES = 5;
export const SENDS_PER_PHONE_HOUR = 5;
export const SENDS_PER_IP_HOUR = 12;
export const CHECKS_PER_IP_HOUR = 40;
export const PROOF_MINUTES = 45;

export type PhoneStartError = "phone_invalid" | "wait" | "too_many" | "sms_setup" | "sms_failed" | "demo";
export type PhoneCheckError = "phone_invalid" | "code_wrong" | "code_expired" | "too_many";

const secret = (): string => process.env.SESSION_SECRET || process.env.TELNYX_API_KEY || "";
const key = (purpose: string): string => createHmac("sha256", secret()).update(purpose).digest("hex");
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** A US or Canada cell as +1XXXXXXXXXX, or null. Loro's number can only text those. */
export function loginPhone(raw: unknown): string | null {
  const phone = typeof raw === "string" ? normalizePhone(raw.slice(0, 40)) : null;
  return phone && /^\+1[2-9]\d{9}$/.test(phone) ? phone : null;
}

export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0");
const hashCode = (phone: string, code: string): string => createHmac("sha256", key("loro-phone-code-v1")).update(`${phone}:${code}`).digest("hex");

/** The text message. The code comes first so the phone offers it above the keyboard. */
export const codeText = (code: string, lang: Lang): string =>
  lang === "es"
    ? `${code} es tu código de Loro AI. No lo compartas con nadie.`
    : `${code} is your Loro AI code. Don't share it with anyone.`;

async function recent(k: string, window: string): Promise<number> {
  const [r] = await sql()`select count(*)::int as n from auth_attempts where key = ${k} and created_at > now() - ${window}::interval`;
  return Number(r.n);
}

type Send = (to: string, body: string) => Promise<{ ok: true; id: string } | { ok: false; detail: string }>;

/** Texts a fresh code to this number. A new code replaces the old one. */
export async function startPhoneCode(
  phoneRaw: unknown, ip: string, lang: Lang, opts: { send?: Send; configured?: boolean } = {},
): Promise<{ ok: true; phone: string; resendIn: number } | { ok: false; error: PhoneStartError; wait?: number }> {
  const phone = loginPhone(phoneRaw);
  if (!phone) return { ok: false, error: "phone_invalid" };
  if (isDemo()) return { ok: false, error: "demo" };
  if (!(opts.configured ?? textingConfigured()) || !secret()) return { ok: false, error: "sms_setup" };
  const db = sql();
  const [last] = await db`select extract(epoch from (now() - sent_at))::int as age from phone_codes where phone = ${phone}`;
  if (last && Number(last.age) < RESEND_SECONDS) return { ok: false, error: "wait", wait: RESEND_SECONDS - Number(last.age) };
  if ((await recent(`code:${phone}`, "1 hour")) >= SENDS_PER_PHONE_HOUR || (await recent(`code-ip:${ip}`, "1 hour")) >= SENDS_PER_IP_HOUR)
    return { ok: false, error: "too_many" };
  await db`insert into auth_attempts (key) values (${`code:${phone}`}), (${`code-ip:${ip}`})`;
  const code = newCode();
  await db`insert into phone_codes (phone, code_hash, tries, sent_at, expires_at)
    values (${phone}, ${hashCode(phone, code)}, 0, now(), now() + ${`${CODE_MINUTES} minutes`}::interval)
    on conflict (phone) do update set code_hash = excluded.code_hash, tries = 0, sent_at = now(), expires_at = excluded.expires_at`;
  await db`delete from phone_codes where expires_at < now() - interval '1 day'`;
  const sent = await (opts.send ?? sendTelnyxSms)(phone, codeText(code, lang));
  if (!sent.ok) {
    console.error("[phone code]", sent.detail);
    // Nothing reached him: the code is taken back so he can ask again right away.
    await db`delete from phone_codes where phone = ${phone}`;
    return { ok: false, error: "sms_failed" };
  }
  return { ok: true, phone, resendIn: RESEND_SECONDS };
}

/** Is this the code Loro texted to this number? A right answer uses the code up. */
export async function checkPhoneCode(phoneRaw: unknown, codeRaw: unknown, ip: string): Promise<{ ok: true; phone: string } | { ok: false; error: PhoneCheckError }> {
  const phone = loginPhone(phoneRaw);
  if (!phone) return { ok: false, error: "phone_invalid" };
  const code = typeof codeRaw === "string" ? codeRaw.replace(/\D/g, "").slice(0, 6) : "";
  if (code.length !== 6) return { ok: false, error: "code_wrong" };
  if ((await recent(`check-ip:${ip}`, "1 hour")) >= CHECKS_PER_IP_HOUR) return { ok: false, error: "too_many" };
  const db = sql();
  const [row] = await db`select code_hash, tries, expires_at < now() as expired from phone_codes where phone = ${phone}`;
  if (!row || row.expired) return { ok: false, error: "code_expired" };
  if (!same(String(row.code_hash), hashCode(phone, code))) {
    await db`insert into auth_attempts (key) values (${`check-ip:${ip}`})`;
    const tries = Number(row.tries) + 1;
    if (tries >= MAX_TRIES) {
      await db`delete from phone_codes where phone = ${phone}`;
      return { ok: false, error: "code_expired" };
    }
    await db`update phone_codes set tries = ${tries} where phone = ${phone}`;
    return { ok: false, error: "code_wrong" };
  }
  await db`delete from phone_codes where phone = ${phone}`;
  return { ok: true, phone };
}

// ---- Proofs: "this person showed they hold this number", good for a little while ----

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const sign = (purpose: string, payload: string) => createHmac("sha256", key(purpose)).update(payload).digest("base64url");

/** A signed note carrying some values, good until it expires; only this server can make one. */
export function sealed(purpose: string, values: Record<string, string>, minutes: number, now = Date.now()): string {
  const payload = b64(JSON.stringify({ ...values, e: Math.floor(now / 1000) + minutes * 60 }));
  return `${payload}.${sign(purpose, payload)}`;
}

export function unsealed(purpose: string, token: unknown, now = Date.now()): Record<string, string> | null {
  if (typeof token !== "string" || token.length > 2000 || !secret()) return null;
  const [payload, mac] = token.split(".");
  if (!payload || !mac || !same(mac, sign(purpose, payload))) return null;
  try {
    const j = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof j.e !== "number" || j.e < Math.floor(now / 1000)) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(j)) if (typeof v === "string") out[k] = v;
    return out;
  } catch {
    return null;
  }
}

export const phoneProof = (phone: string, now = Date.now()): string => sealed("loro-phone-proof-v1", { p: phone }, PROOF_MINUTES, now);
export const readPhoneProof = (token: unknown, now = Date.now()): string | null => unsealed("loro-phone-proof-v1", token, now)?.p ?? null;

/** "j•••@gmail.com": enough for him to recognise his own email, not enough to learn someone's. */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!name || !domain) return "";
  return `${name[0]}${"•".repeat(Math.min(5, Math.max(2, name.length - 1)))}@${domain}`;
}

export type PhoneOutcome =
  | { status: "signed_in"; userId: string; accountId: string }
  /** An account has this number but never proved it: its owner signs in with email once to connect it. */
  | { status: "link"; hint: string }
  | { status: "new" };

/** Who a proven number belongs to. */
export async function phoneOwner(phone: string): Promise<PhoneOutcome> {
  const db = sql();
  const [u] = await db`select u.id, (select m.account_id from memberships m where m.user_id = u.id order by (m.role = 'owner') desc, m.created_at limit 1) as account_id
    from users u where u.phone = ${phone} and u.phone_verified_at is not null`;
  if (u?.account_id) return { status: "signed_in", userId: String(u.id), accountId: String(u.account_id) };
  const [typed] = await db`select email from users where phone = ${phone} and phone_verified_at is null and email is not null order by created_at limit 1`;
  if (typed) return { status: "link", hint: maskEmail(String(typed.email)) };
  return { status: "new" };
}

/** After he signed in with his email: the number he proved a moment ago now signs him in too. */
export async function connectPhone(userId: string, proof: unknown): Promise<boolean> {
  const phone = readPhoneProof(proof);
  if (!phone) return false;
  try {
    const rows = await sql()`update users set phone = ${phone}, phone_verified_at = now() where id = ${userId} returning id`;
    return rows.length === 1;
  } catch (err) {
    // Someone else already signs in with that number.
    if (err && typeof err === "object" && "code" in err && (err as { code: string }).code === "23505") return false;
    throw err;
  }
}
