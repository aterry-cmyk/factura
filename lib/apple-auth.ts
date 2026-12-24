import { createHash, createPublicKey, createVerify } from "node:crypto";
import { sql } from "./db";
import { sealed, unsealed, PROOF_MINUTES } from "./phone-auth";

// Sign in with Apple, for the iPhone app. The phone gets an identity token from Apple (a signed
// note saying "this is Apple person X, for the app com.loroai.app"); this file checks Apple's
// signature on it, that it was made for Loro, and that it hasn't expired. Nothing from the phone
// is believed except what Apple signed.

const ISSUER = "https://appleid.apple.com";
const KEYS_URL = "https://appleid.apple.com/auth/keys";

/** The apps Apple may have made the token for: Loro's bundle id (more with APPLE_AUDIENCES, comma-separated). */
export const appleAudiences = (): string[] =>
  (process.env.APPLE_AUDIENCES || "com.loroai.app").split(",").map((s) => s.trim()).filter(Boolean);

export interface AppleIdentity {
  /** Apple's own id for this person with Loro: the same every time they sign in. */
  sub: string;
  /** Their email, only when Apple says it is verified (it may be a private relay address). */
  email: string | null;
}

export type AppleError = "apple_invalid" | "apple_expired" | "apple_unavailable";
/** One of Apple's public keys, as Apple publishes it. */
export interface Jwk { kid?: string; kty?: string; alg?: string; use?: string; n?: string; e?: string }

let cached: { at: number; keys: Jwk[] } | null = null;
/** Apple's public keys, kept for an hour. */
async function appleKeys(now: number): Promise<Jwk[] | null> {
  if (cached && now - cached.at < 3_600_000) return cached.keys;
  try {
    const res = await fetch(KEYS_URL, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return cached?.keys ?? null;
    const json = (await res.json()) as { keys?: Jwk[] };
    if (!Array.isArray(json.keys) || !json.keys.length) return cached?.keys ?? null;
    cached = { at: now, keys: json.keys };
    return json.keys;
  } catch {
    return cached?.keys ?? null;
  }
}

const part = (s: string): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * Checks an Apple identity token. `nonce` is the random value the app made for this sign-in: the
 * token must carry its SHA-256, so a token captured somewhere else can't be replayed here.
 */
export async function verifyAppleToken(
  token: unknown, opts: { nonce?: unknown; now?: number; keys?: Jwk[]; audiences?: string[] } = {},
): Promise<{ ok: true; identity: AppleIdentity } | { ok: false; error: AppleError }> {
  const bad = { ok: false as const, error: "apple_invalid" as const };
  if (typeof token !== "string" || token.length > 6000) return bad;
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return bad;
  const header = part(h);
  const claims = part(p);
  if (!header || !claims || header.alg !== "RS256" || typeof header.kid !== "string") return bad;
  const now = opts.now ?? Date.now();
  const keys = opts.keys ?? (await appleKeys(now));
  if (!keys) return { ok: false, error: "apple_unavailable" };
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return bad;
  let good = false;
  try {
    good = createVerify("RSA-SHA256").update(`${h}.${p}`).verify(createPublicKey({ key: jwk as never, format: "jwk" }), Buffer.from(s, "base64url"));
  } catch {
    good = false;
  }
  if (!good) return bad;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== ISSUER || !aud.some((a) => (opts.audiences ?? appleAudiences()).includes(String(a)))) return bad;
  if (typeof claims.exp !== "number" || claims.exp * 1000 < now) return { ok: false, error: "apple_expired" };
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 255) return bad;
  // The app sent the nonce it made; Apple signed its hash.
  if (typeof opts.nonce === "string" && opts.nonce) {
    if (claims.nonce !== createHash("sha256").update(opts.nonce).digest("hex")) return bad;
  } else if (claims.nonce) return bad;
  const verified = claims.email_verified === true || claims.email_verified === "true";
  const email = verified && typeof claims.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email) ? claims.email.toLowerCase().slice(0, 254) : null;
  return { ok: true, identity: { sub: claims.sub, email } };
}

/** "This person is Apple person X": carried from the Apple check to the end of the sign-up questions. */
export const appleProof = (id: AppleIdentity, now = Date.now()): string => sealed("loro-apple-proof-v1", { s: id.sub, m: id.email ?? "" }, PROOF_MINUTES, now);
export function readAppleProof(token: unknown, now = Date.now()): AppleIdentity | null {
  const v = unsealed("loro-apple-proof-v1", token, now);
  return v?.s ? { sub: v.s, email: v.m || null } : null;
}

export type AppleOutcome = { status: "signed_in"; userId: string; accountId: string } | { status: "new" };

/**
 * Who this Apple person is in Loro. Someone who signed up with the same email before (Apple
 * vouches for the email) is the same person: their account gets the Apple identity from now on.
 */
export async function appleOwner(id: AppleIdentity): Promise<AppleOutcome> {
  const db = sql();
  const home = db`(select m.account_id from memberships m where m.user_id = u.id order by (m.role = 'owner') desc, m.created_at limit 1)`;
  const [known] = await db`select u.id, ${home} as account_id from users u where u.apple_sub = ${id.sub}`;
  if (known?.account_id) return { status: "signed_in", userId: String(known.id), accountId: String(known.account_id) };
  if (id.email) {
    const [byEmail] = await db`select u.id, ${home} as account_id from users u where u.email = ${id.email} and u.apple_sub is null`;
    if (byEmail?.account_id) {
      await db`update users set apple_sub = ${id.sub} where id = ${byEmail.id} and apple_sub is null`;
      return { status: "signed_in", userId: String(byEmail.id), accountId: String(byEmail.account_id) };
    }
  }
  return { status: "new" };
}
