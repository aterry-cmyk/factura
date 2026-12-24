import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";

// Team logins against a real Postgres (TEST_DATABASE_URL; wiped): a team link joins the owner's
// account and never creates another business, the plan's seats are enforced, an email with its own
// account can't be added, and removing a member takes their sign-in and sessions with it.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("team logins", () => {
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let team: typeof import("@/lib/team");
  let accounts: typeof import("@/lib/accounts");
  let A = "";
  let owner = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    team = await import("@/lib/team");
    accounts = await import("@/lib/accounts");
  });
  beforeEach(async () => {
    await db`truncate auth_tokens, auth_attempts, sessions, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    const [a] = await db`insert into accounts (name, plan) values ('Pintura Hernández', 'crm') returning id`;
    const [u] = await db`insert into users (email, name, password_hash) values ('jose@example.com', 'José', 'x') returning id`;
    await db`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
    await db`insert into settings (account_id, business_name) values (${a.id}, 'Pintura Hernández')`;
    A = String(a.id);
    owner = String(u.id);
  });
  afterAll(async () => {
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  const join = async (token: string, email: string) =>
    accounts.signUp({ name: "Luis", email, password: "Prueba2026x", invite: token, ip: "1.2.3.4" });

  it("joins the owner's account as a member, without making another business", async () => {
    const inv = await team.createTeamInvite(A, "crm", "luis@example.com", owner);
    if (!inv.ok) throw new Error(inv.error);
    expect((await team.teamInvite(inv.token))?.business).toBe("Pintura Hernández");
    const r = await join(inv.token, "luis@example.com");
    expect(r).toMatchObject({ ok: true, accountId: A });
    const [{ n }] = await db`select count(*)::int as n from accounts`;
    expect(n).toBe(1);
    const t = await team.getTeam(A, "crm");
    expect(t.members.map((m) => [m.email, m.role])).toEqual([["jose@example.com", "owner"], ["luis@example.com", "member"]]);
    expect(t.invites).toEqual([]);
    // The link works once.
    expect((await join(inv.token, "luis@example.com")).ok).toBe(false);
  });

  it("only lets the invited email use the link", async () => {
    const inv = await team.createTeamInvite(A, "crm", "luis@example.com", owner);
    if (!inv.ok) throw new Error(inv.error);
    expect(await join(inv.token, "otro@example.com")).toEqual({ ok: false, error: "invite_needed" });
  });

  it("enforces the plan's logins and refuses an email that has its own account", async () => {
    expect(await team.createTeamInvite(A, "invoicing", "luis@example.com", owner)).toEqual({ ok: false, error: "no_seats" });
    expect(await team.createTeamInvite(A, "crm", "jose@example.com", owner)).toEqual({ ok: false, error: "email_taken" });
    expect((await team.createTeamInvite(A, "crm", "luis@example.com", owner)).ok).toBe(true);
    expect(await team.createTeamInvite(A, "crm", "luis@example.com", owner)).toEqual({ ok: false, error: "already_invited" });
    for (let i = 0; i < 8; i++) expect((await team.createTeamInvite(A, "crm", `p${i}@example.com`, owner)).ok).toBe(true);
    expect(await team.createTeamInvite(A, "crm", "one-more@example.com", owner)).toEqual({ ok: false, error: "no_seats" });
  });

  it("removes a member with their sign-in and sessions, never the owner", async () => {
    const inv = await team.createTeamInvite(A, "crm", "luis@example.com", owner);
    if (!inv.ok) throw new Error(inv.error);
    const r = await join(inv.token, "luis@example.com");
    if (!r.ok) throw new Error(r.error);
    await db`insert into sessions (id, user_id, account_id, expires_at) values ('s1', ${r.userId}, ${A}, now() + interval '1 day')`;
    expect(await team.removeMember(A, owner)).toBe(false);
    expect(await team.removeMember(A, r.userId)).toBe(true);
    expect((await db`select id from users where id = ${r.userId}`).length).toBe(0);
    expect((await db`select id from sessions where id = 's1'`).length).toBe(0);
  });

  it("cancels a pending invite only in its own account", async () => {
    const inv = await team.createTeamInvite(A, "crm", "luis@example.com", owner);
    if (!inv.ok) throw new Error(inv.error);
    const [{ id }] = (await team.getTeam(A, "crm")).invites;
    const [other] = await db`insert into accounts (name) values ('Otro') returning id`;
    expect(await team.cancelTeamInvite(String(other.id), id)).toBe(false);
    expect(await team.cancelTeamInvite(A, id)).toBe(true);
    expect(await team.teamInvite(inv.token)).toBeNull();
  });

  it("a new business from the step-by-step sign-up starts on a 14-day trial, with the plan it chose kept", async () => {
    await accounts.setSignupsOpen(true);
    const free = await accounts.signUp({ name: "Ana", email: "ana@example.com", password: "Prueba2026x", ip: "9.9.9.1",
      profile: { birthday: "1990-05-01", phone: "7035550111", company: "Ana Remodeling", plan: "free", whatsapp: true } });
    expect(free.ok).toBe(true);
    const crm = await accounts.signUp({ name: "Beto", email: "beto@example.com", password: "Prueba2026x", ip: "9.9.9.2",
      profile: { phone: "7035550112", company: "Beto Roofing", plan: "crm" } });
    if (!free.ok || !crm.ok) throw new Error("sign-up failed");
    const [a] = await db`select a.plan, a.requested_plan, a.name, s.business_name, s.phone from accounts a join settings s on s.account_id = a.id where a.id = ${free.accountId}`;
    // "free" is what app builds from before the trial send: the same trial, with no plan asked for.
    expect(a).toMatchObject({ plan: "trial", requested_plan: null, name: "Ana Remodeling", business_name: "Ana Remodeling", phone: "+17035550111" });
    const [b] = await db`select plan, requested_plan from accounts where id = ${crm.accountId}`;
    expect(b).toMatchObject({ plan: "trial", requested_plan: "crm" });
    const inv = await accounts.signUp({ name: "Inés", email: "ines@example.com", password: "Prueba2026x", ip: "9.9.9.4",
      profile: { phone: "7035550113", company: "Inés Painting", plan: "invoicing" } });
    if (!inv.ok) throw new Error("sign-up failed");
    expect((await db`select plan, requested_plan from accounts where id = ${inv.accountId}`)[0]).toMatchObject({ plan: "trial", requested_plan: "invoicing" });
    // All three end in 14 days: more than 13 days and 23 hours from now, and no more than 14 days.
    const ends = await db`select trial_ends_at > now() + interval '13 days 23 hours' as long_enough, trial_ends_at <= now() + interval '14 days' as not_longer
      from accounts where id in ${db([free.accountId, crm.accountId, inv.accountId])}`;
    expect(ends.map((e) => [e.long_enough, e.not_longer])).toEqual([[true, true], [true, true], [true, true]]);
    // A plan that was never offered is refused; nothing is created.
    expect(await accounts.signUp({ name: "Dan", email: "dan@example.com", password: "Prueba2026x", ip: "9.9.9.5", profile: { phone: "7035550114", company: "Dan", plan: "comped" } }))
      .toEqual({ ok: false, error: "plan_invalid" });
    expect((await db`select count(*)::int as n from users where email = 'dan@example.com'`)[0].n).toBe(0);
    const [u] = await db`select birthday::text as birthday, phone, whatsapp_wanted, tour_done_at from users where email = 'ana@example.com'`;
    expect(u).toMatchObject({ birthday: "1990-05-01", phone: "+17035550111", whatsapp_wanted: true, tour_done_at: null });
    expect(await accounts.signUp({ name: "Cy", email: "cy@example.com", password: "Prueba2026x", ip: "9.9.9.3", profile: { phone: "1", company: "C", plan: "free" } }))
      .toEqual({ ok: false, error: "phone_invalid" });
    await accounts.setSignupsOpen(false);
  });

  it("leaves a business that is already on the old free plan working as before", async () => {
    const [a] = await db`insert into accounts (name, plan, trial_ends_at) values ('De antes', 'free', now() - interval '60 days') returning id`;
    const ctx = { accountId: String(a.id), plan: "free" as const, status: "active" as const, trialEndsAt: new Date(Date.now() - 60 * 86_400_000).toISOString() };
    // Its old trial date doesn't stop it, and its own limits (5 documents a month) still apply.
    expect(await accounts.blockForCtx(ctx, "document")).toBeNull();
    await accounts.recordUsage(ctx.accountId, "document", 5);
    expect(await accounts.blockForCtx(ctx, "document")).toBe("limit_documents");
    expect(await accounts.blockForCtx(ctx, "ai")).toBeNull();
    // Other suites re-apply the whole schema, whose older plan check doesn't know "free".
    await db`delete from accounts where plan = 'free'`;
  });
});
