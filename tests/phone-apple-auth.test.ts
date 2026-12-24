import { generateKeyPairSync, createHash, createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { appleProof, readAppleProof, verifyAppleToken, type Jwk } from "@/lib/apple-auth";
import { codeText, loginPhone, maskEmail, phoneProof, readPhoneProof, sealed, unsealed } from "@/lib/phone-auth";

// Signing in with a phone code and with Apple. The pure parts first (numbers, proofs, Apple's
// token); then the whole thing against a real Postgres (TEST_DATABASE_URL; wiped), with the text
// message caught instead of sent.

process.env.SESSION_SECRET = "test-secret-for-proofs";

describe("phone numbers and proofs", () => {
  it("takes a US or Canada cell however it is typed, and nothing else", () => {
    for (const ok of ["(703) 555-0123", "703.555.0123", "+1 703 555 0123", "17035550123"]) expect(loginPhone(ok), ok).toBe("+17035550123");
    for (const bad of ["555-0123", "+52 55 1234 5678", "1035550123", "", null, 7035550123, "+447911123456"]) expect(loginPhone(bad), String(bad)).toBeNull();
  });
  it("writes the code first, in his language", () => {
    expect(codeText("042917", "es")).toBe("042917 es tu código de Loro AI. No lo compartas con nadie.");
    expect(codeText("042917", "en")).toMatch(/^042917 is your Loro AI code/);
  });
  it("a proof says which number was proven, only if this server signed it and it hasn't expired", () => {
    const now = Date.UTC(2026, 11, 24, 12);
    const proof = phoneProof("+17035550123", now);
    expect(readPhoneProof(proof, now + 60_000)).toBe("+17035550123");
    expect(readPhoneProof(proof, now + 46 * 60_000)).toBeNull();
    expect(readPhoneProof(proof.replace(/.$/, (c) => (c === "A" ? "B" : "A")), now)).toBeNull();
    // A proof for one purpose isn't a proof for another.
    expect(unsealed("loro-apple-proof-v1", proof, now)).toBeNull();
    expect(readPhoneProof(sealed("loro-phone-proof-v1", { p: "+17035550123" }, -1, now), now)).toBeNull();
    expect(readPhoneProof("nope")).toBeNull();
    expect(readPhoneProof(undefined)).toBeNull();
  });
  it("hints at an email without giving it away", () => {
    expect(maskEmail("jose@gmail.com")).toBe("j•••@gmail.com");
    expect(maskEmail("a@x.io")).toBe("a••@x.io");
    expect(maskEmail("alvaro.hernandez@example.com")).toBe("a•••••@example.com");
  });
});

describe("Apple's identity token", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const keys: Jwk[] = [{ ...(publicKey.export({ format: "jwk" }) as Jwk), kid: "K1", alg: "RS256", use: "sig" }];
  const now = Date.UTC(2026, 11, 24, 12);
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  function token(claims: Record<string, unknown> = {}, opts: { kid?: string; key?: typeof privateKey; alg?: string } = {}) {
    const head = b64({ alg: opts.alg ?? "RS256", kid: opts.kid ?? "K1" });
    const body = b64({ iss: "https://appleid.apple.com", aud: "com.loroai.app", sub: "001234.abc.5678", exp: now / 1000 + 600, email: "Jose@Example.com", email_verified: "true", ...claims });
    return `${head}.${body}.${createSign("RSA-SHA256").update(`${head}.${body}`).sign(opts.key ?? privateKey).toString("base64url")}`;
  }
  const check = (t: unknown, o: { nonce?: string } = {}) => verifyAppleToken(t, { ...o, now, keys });

  it("accepts a token Apple signed for Loro, and reads who it is", async () => {
    expect(await check(token())).toEqual({ ok: true, identity: { sub: "001234.abc.5678", email: "jose@example.com" } });
    // An email Apple doesn't vouch for is not used.
    expect(await check(token({ email_verified: false }))).toEqual({ ok: true, identity: { sub: "001234.abc.5678", email: null } });
  });
  it("refuses a token signed by someone else, for another app, from another issuer, expired or changed", async () => {
    expect(await check(token({}, { key: other.privateKey }))).toEqual({ ok: false, error: "apple_invalid" });
    expect(await check(token({ aud: "com.someone.else" }))).toEqual({ ok: false, error: "apple_invalid" });
    expect(await check(token({ iss: "https://evil.example" }))).toEqual({ ok: false, error: "apple_invalid" });
    expect(await check(token({ exp: now / 1000 - 5 }))).toEqual({ ok: false, error: "apple_expired" });
    expect(await check(token({}, { kid: "unknown" }))).toEqual({ ok: false, error: "apple_invalid" });
    expect(await check(token({}, { alg: "none" }))).toEqual({ ok: false, error: "apple_invalid" });
    const [h, , s] = token().split(".");
    expect(await check(`${h}.${b64({ iss: "https://appleid.apple.com", aud: "com.loroai.app", sub: "someone-else", exp: now / 1000 + 600 })}.${s}`)).toEqual({ ok: false, error: "apple_invalid" });
    for (const junk of ["", "a.b", 42, null, "x".repeat(7000)]) expect((await check(junk)).ok).toBe(false);
  });
  it("ties the token to this sign-in with the app's nonce", async () => {
    const nonce = "random-value-from-the-app";
    const signed = token({ nonce: createHash("sha256").update(nonce).digest("hex") });
    expect((await check(signed, { nonce })).ok).toBe(true);
    expect((await check(signed, { nonce: "another" })).ok).toBe(false);
    // A token that carries a nonce can't be used without saying which.
    expect((await check(signed)).ok).toBe(false);
  });
  it("carries the Apple person to the end of the sign-up questions in a proof", () => {
    const proof = appleProof({ sub: "001234.abc.5678", email: "jose@example.com" }, now);
    expect(readAppleProof(proof, now + 1000)).toEqual({ sub: "001234.abc.5678", email: "jose@example.com" });
    expect(readAppleProof(appleProof({ sub: "x", email: null }, now), now)).toEqual({ sub: "x", email: null });
    expect(readAppleProof(proof, now + 50 * 60_000)).toBeNull();
    expect(readAppleProof(phoneProof("+17035550123", now), now)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("signing in with a phone code, against the database", () => {
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let phone: typeof import("@/lib/phone-auth");
  let accounts: typeof import("@/lib/accounts");
  let apple: typeof import("@/lib/apple-auth");
  const sent: { to: string; body: string }[] = [];
  const send = async (to: string, body: string) => { sent.push({ to, body }); return { ok: true as const, id: "m1" }; };
  const start = (n: string, ip = "1.1.1.1") => phone.startPhoneCode(n, ip, "es", { send, configured: true });
  const lastCode = () => /^(\d{6}) /.exec(sent.at(-1)!.body)![1];
  const profile = { company: "Pintura Hernández", plan: "free", whatsapp: false };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    delete process.env.NEXT_PUBLIC_LORO_DEMO;
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    phone = await import("@/lib/phone-auth");
    accounts = await import("@/lib/accounts");
    apple = await import("@/lib/apple-auth");
  });
  beforeEach(async () => {
    sent.length = 0;
    await db`truncate phone_codes, events, documents, customers, usage_events, sessions, auth_tokens, auth_attempts, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    await db`update platform set signups_open = true`;
  });
  afterAll(async () => {
    // Other suites re-apply the schema, whose older plan check doesn't know the plans made here.
    await db`truncate phone_codes, sessions, auth_attempts, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    await db`update platform set signups_open = false`;
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  it("texts a code, keeps only its hash, and the right code works once", async () => {
    const r = await start("(703) 555-0123");
    expect(r).toEqual({ ok: true, phone: "+17035550123", resendIn: 30 });
    expect(sent[0].to).toBe("+17035550123");
    const code = lastCode();
    const [row] = await db`select code_hash, tries from phone_codes`;
    expect(row.code_hash).not.toContain(code);
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await phone.checkPhoneCode("703-555-0123", code, "1.1.1.1")).toEqual({ ok: true, phone: "+17035550123" });
    // Used up.
    expect(await phone.checkPhoneCode("703-555-0123", code, "1.1.1.1")).toEqual({ ok: false, error: "code_expired" });
  });

  it("makes him wait before another text, and limits texts per number and per connection", async () => {
    await start("7035550123");
    expect(await start("7035550123")).toMatchObject({ ok: false, error: "wait" });
    expect(sent.length).toBe(1);
    for (let i = 0; i < 4; i++) {
      await db`update phone_codes set sent_at = now() - interval '1 minute'`;
      expect((await start("7035550123")).ok).toBe(true);
    }
    await db`update phone_codes set sent_at = now() - interval '1 minute'`;
    expect(await start("7035550123")).toEqual({ ok: false, error: "too_many" });
    // The same connection asking for many different numbers is stopped too.
    for (let i = 0; i < 7; i++) await start(`70355501${String(30 + i)}`);
    expect(await start("7035550199")).toEqual({ ok: false, error: "too_many" });
    expect(sent.length).toBe(12);
  });

  it("refuses wrong codes, and after five the code is gone", async () => {
    await start("7035550123");
    const code = lastCode();
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) expect(await phone.checkPhoneCode("7035550123", wrong, "2.2.2.2")).toEqual({ ok: false, error: "code_wrong" });
    expect(await phone.checkPhoneCode("7035550123", wrong, "2.2.2.2")).toEqual({ ok: false, error: "code_expired" });
    expect(await phone.checkPhoneCode("7035550123", code, "2.2.2.2")).toEqual({ ok: false, error: "code_expired" });
  });

  it("a code expires after ten minutes, and a text that didn't go out leaves nothing behind", async () => {
    await start("7035550123");
    await db`update phone_codes set expires_at = now() - interval '1 second'`;
    expect(await phone.checkPhoneCode("7035550123", lastCode(), "1.1.1.1")).toEqual({ ok: false, error: "code_expired" });
    await db`delete from phone_codes`;
    const failed = await phone.startPhoneCode("7035550124", "3.3.3.3", "es", { configured: true, send: async () => ({ ok: false, detail: "Telnyx SMS 400" }) });
    expect(failed).toEqual({ ok: false, error: "sms_failed" });
    expect((await db`select count(*)::int as n from phone_codes`)[0].n).toBe(0);
    expect(await phone.startPhoneCode("7035550124", "3.3.3.3", "es", { configured: false, send })).toEqual({ ok: false, error: "sms_setup" });
    expect(await phone.startPhoneCode("12345", "3.3.3.3", "es", { configured: true, send })).toEqual({ ok: false, error: "phone_invalid" });
  });

  it("a new number signs up without a password, and then signs in with a code", async () => {
    expect(await phone.phoneOwner("+17035550123")).toEqual({ status: "new" });
    const made = await accounts.signUp({ name: "José Hernández", email: "", password: undefined, ip: "1.1.1.1", profile, phoneProof: phone.phoneProof("+17035550123") });
    expect(made.ok).toBe(true);
    const [u] = await db`select email, phone, phone_verified_at, password_hash from users`;
    expect(u.email).toBeNull();
    expect(u.phone).toBe("+17035550123");
    expect(u.phone_verified_at).not.toBeNull();
    // The password door is shut: nobody knows the random one.
    expect(String(u.password_hash)).toMatch(/^scrypt\$/);
    const [s] = await db`select phone, email, business_name from settings`;
    expect(s).toMatchObject({ phone: "+17035550123", email: "", business_name: "Pintura Hernández" });
    const who = await phone.phoneOwner("+17035550123");
    expect(who).toMatchObject({ status: "signed_in" });
    if (!made.ok || who.status !== "signed_in") return;
    expect(who.userId).toBe(made.userId);
    // The same number can't make a second person.
    const again = await accounts.signUp({ name: "Otro", email: "", password: undefined, ip: "1.1.1.2", profile, phoneProof: phone.phoneProof("+17035550123") });
    expect(again).toEqual({ ok: false, error: "phone_taken" });
  });

  it("refuses a proof that expired or was made up, and still needs a password without one", async () => {
    const old = phone.phoneProof("+17035550123", Date.now() - 60 * 60_000);
    expect(await accounts.signUp({ name: "José", email: "", password: undefined, ip: "1.1.1.1", profile, phoneProof: old })).toEqual({ ok: false, error: "proof_expired" });
    expect(await accounts.signUp({ name: "José", email: "", password: undefined, ip: "1.1.1.1", profile, phoneProof: "made.up" })).toEqual({ ok: false, error: "proof_expired" });
    expect(await accounts.signUp({ name: "José", email: "", password: undefined, ip: "1.1.1.1", profile: { ...profile, phone: "7035550123" } })).toEqual({ ok: false, error: "invalid_email" });
    expect(await accounts.signUp({ name: "José", email: "jose@example.com", password: undefined, ip: "1.1.1.1", profile: { ...profile, phone: "7035550123" } })).toEqual({ ok: false, error: "password_short" });
    expect((await db`select count(*)::int as n from users`)[0].n).toBe(0);
  });

  it("stays invitation-only when sign-ups are closed", async () => {
    await db`update platform set signups_open = false`;
    expect(await accounts.signUp({ name: "José", email: "", password: undefined, ip: "1.1.1.1", profile, phoneProof: phone.phoneProof("+17035550123") })).toEqual({ ok: false, error: "invite_needed" });
  });

  it("a number an account only typed doesn't sign anyone in: its owner connects it with one email sign-in", async () => {
    const made = await accounts.signUp({ name: "Ana", email: "ana@example.com", password: "Pintura2026", ip: "1.1.1.1", profile: { ...profile, phone: "(703) 555-0123" } });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(await phone.phoneOwner("+17035550123")).toEqual({ status: "link", hint: "a••@example.com" });
    // A made-up proof connects nothing.
    expect(await phone.connectPhone(made.userId, "nope")).toBe(false);
    expect(await phone.connectPhone(made.userId, phone.phoneProof("+17035550123"))).toBe(true);
    expect(await phone.phoneOwner("+17035550123")).toMatchObject({ status: "signed_in", userId: made.userId });
    // Someone else can't take a number that already signs a person in.
    const other = await accounts.signUp({ name: "Luis", email: "luis@example.com", password: "Pintura2026", ip: "1.1.1.3", profile: { ...profile, phone: "(703) 555-0199" } });
    if (!other.ok) throw new Error(other.error);
    expect(await phone.connectPhone(other.userId, phone.phoneProof("+17035550123"))).toBe(false);
  });

  it("Apple: a new person signs up with a proof; the same Apple person signs in after; a known email is the same person", async () => {
    const id = { sub: "001234.abc.5678", email: "jose@example.com" };
    expect(await apple.appleOwner(id)).toEqual({ status: "new" });
    const made = await accounts.signUp({ name: "José", email: "", password: undefined, ip: "1.1.1.1", profile: { ...profile, phone: "7035550123" }, appleProof: apple.appleProof(id) });
    expect(made.ok).toBe(true);
    const [u] = await db`select email, apple_sub, phone_verified_at from users`;
    expect(u).toMatchObject({ email: "jose@example.com", apple_sub: "001234.abc.5678", phone_verified_at: null });
    expect(await apple.appleOwner({ sub: "001234.abc.5678", email: null })).toMatchObject({ status: "signed_in" });
    expect(await accounts.signUp({ name: "José", email: "", password: undefined, ip: "1.1.1.9", profile: { ...profile, phone: "7035550124" }, appleProof: apple.appleProof({ sub: "001234.abc.5678", email: null }) })).toEqual({ ok: false, error: "apple_taken" });
    // Someone who signed up with an email and password, and now uses Apple with that email.
    const ana = await accounts.signUp({ name: "Ana", email: "ana@example.com", password: "Pintura2026", ip: "1.1.1.2", profile: { ...profile, phone: "7035550125" } });
    if (!ana.ok) throw new Error(ana.error);
    expect(await apple.appleOwner({ sub: "009999.zzz", email: "ana@example.com" })).toMatchObject({ status: "signed_in", userId: ana.userId });
    expect((await db`select apple_sub from users where id = ${ana.userId}`)[0].apple_sub).toBe("009999.zzz");
    // An Apple person with no email Apple vouches for is never matched to someone by guesswork.
    expect(await apple.appleOwner({ sub: "007777.new", email: null })).toEqual({ status: "new" });
  });
});
