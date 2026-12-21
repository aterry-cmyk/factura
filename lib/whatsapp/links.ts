import { createHash, randomBytes } from "node:crypto";
import { sql } from "../db";

// Linking a person's WhatsApp to their Loro sign-in. The app shows a one-time code; he sends it to
// Loro's number from his WhatsApp; the number it arrives from is his, because WhatsApp verified
// that number when he set up the app. One number, one person: a number already linked to someone
// else is refused. Codes last 10 minutes, carry about 50 bits, and only their hash is stored.

export const LINK_MINUTES = 10;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I
export const CODE_PREFIX = "LORO";

const hash = (code: string) => createHash("sha256").update(code).digest("hex");

export function newLinkCode(): string {
  const bytes = randomBytes(10);
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${CODE_PREFIX}-${chars.slice(0, 5)}-${chars.slice(5)}`;
}

/** The code inside a message, however he typed or pasted it ("loro abcde fghjk", "LORO-ABCDE-FGHJK"). */
export function codeIn(text: string): string | null {
  const m = new RegExp(`\\b${CODE_PREFIX}[\\s-]*([${ALPHABET}]{5})[\\s-]*([${ALPHABET}]{5})\\b`, "i").exec(text.toUpperCase());
  return m ? `${CODE_PREFIX}-${m[1]}-${m[2]}` : null;
}

export interface WaLink {
  userId: string;
  accountId: string;
  phone: string;
  name: string;
  role: "owner" | "member";
}

/** A new code for this person (any earlier one stops working). The link isn't changed until it's used. */
export async function startLink(userId: string, accountId: string): Promise<string> {
  const code = newLinkCode();
  await sql()`insert into whatsapp_links (user_id, account_id, code_hash, code_expires_at)
    values (${userId}, ${accountId}, ${hash(code)}, now() + ${`${LINK_MINUTES} minutes`}::interval)
    on conflict (user_id) do update set account_id = excluded.account_id, code_hash = excluded.code_hash,
      code_expires_at = excluded.code_expires_at`;
  return code;
}

export type LinkResult =
  | { ok: true; link: WaLink }
  | { ok: false; reason: "bad_code" | "taken" };

/** He sent a code from this number. Links it to the person who asked for the code. */
export async function finishLink(phone: string, code: string): Promise<LinkResult> {
  return sql().begin(async (tx) => {
    const [row] = await tx`select l.user_id, l.account_id from whatsapp_links l
      join memberships m on m.user_id = l.user_id and m.account_id = l.account_id
      where l.code_hash = ${hash(code)} and l.code_expires_at > now() for update`;
    if (!row) return { ok: false, reason: "bad_code" } as const;
    const [other] = await tx`select user_id from whatsapp_links where phone = ${phone} and verified_at is not null
      and user_id <> ${row.user_id}`;
    if (other) return { ok: false, reason: "taken" } as const;
    await tx`update whatsapp_links set phone = ${phone}, verified_at = now(), code_hash = null, code_expires_at = null
      where user_id = ${row.user_id}`;
    // A new number starts a fresh conversation.
    await tx`delete from whatsapp_threads where user_id = ${row.user_id} or phone = ${phone}`;
    const [u] = await tx`select u.name, m.role from users u join memberships m on m.user_id = u.id and m.account_id = ${row.account_id}
      where u.id = ${row.user_id}`;
    return {
      ok: true,
      link: { userId: String(row.user_id), accountId: String(row.account_id), phone, name: String(u?.name ?? ""), role: u?.role === "member" ? "member" : "owner" },
    } as const;
  });
}

/** Who this number belongs to, if anyone. Someone removed from the business is no longer found. */
export async function linkForPhone(phone: string): Promise<WaLink | null> {
  const [r] = await sql()`select l.user_id, l.account_id, l.phone, u.name, m.role from whatsapp_links l
    join users u on u.id = l.user_id
    join memberships m on m.user_id = l.user_id and m.account_id = l.account_id
    where l.phone = ${phone} and l.verified_at is not null`;
  return r
    ? { userId: String(r.user_id), accountId: String(r.account_id), phone: String(r.phone), name: String(r.name), role: r.role === "member" ? "member" : "owner" }
    : null;
}

export async function linkStatus(userId: string): Promise<{ phone: string; linkedAt: string } | null> {
  const [r] = await sql()`select phone, verified_at from whatsapp_links where user_id = ${userId} and verified_at is not null`;
  return r ? { phone: String(r.phone), linkedAt: new Date(r.verified_at as string).toISOString() } : null;
}

/** Every linked number of a business, to tell its people about a client's reply. */
export async function phonesFor(accountId: string): Promise<string[]> {
  const rows = await sql()`select l.phone from whatsapp_links l
    join memberships m on m.user_id = l.user_id and m.account_id = l.account_id
    where l.account_id = ${accountId} and l.verified_at is not null order by (m.role = 'owner') desc`;
  return rows.map((r) => String(r.phone));
}

export async function unlink(userId: string): Promise<void> {
  await sql()`delete from whatsapp_threads where user_id = ${userId}`;
  await sql()`delete from whatsapp_links where user_id = ${userId}`;
}

/** Wrong codes from one number: 10 an hour, then it's ignored for a while. */
export async function tooManyCodeTries(phone: string): Promise<boolean> {
  const [r] = await sql()`select count(*)::int as n from auth_attempts where key = ${`wa-code:${phone}`}
    and created_at > now() - interval '1 hour'`;
  return Number(r.n) >= 10;
}
export async function noteCodeTry(phone: string): Promise<void> {
  await sql()`insert into auth_attempts (key) values (${`wa-code:${phone}`})`;
}
