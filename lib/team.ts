import { looksLikeToken, newToken, normalEmail, tokenId } from "./auth";
import { sql } from "./db";
import { PLANS, type PlanId } from "./plans";

// An account's team: the owner and the people they invite. A team link joins the owner's account; it
// never creates another business. How many logins an account may have comes from its plan
// (lib/plans.ts `seats`, the owner included). Database only; the routes check who may call what.

export const TEAM_INVITE_DAYS = 7;

export interface TeamMember { userId: string; name: string; email: string; role: "owner" | "member"; lastLoginAt: string | null }
export interface TeamInvite { id: string; email: string; expiresAt: string }
export interface Team { members: TeamMember[]; invites: TeamInvite[]; seats: number | null; used: number }

export type TeamError = "invalid_email" | "no_seats" | "email_taken" | "already_invited";

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export async function getTeam(accountId: string, plan: PlanId): Promise<Team> {
  const members = await sql()`select u.id, u.name, u.email, u.last_login_at, m.role
    from memberships m join users u on u.id = m.user_id where m.account_id = ${accountId}
    order by (m.role = 'owner') desc, m.created_at`;
  const invites = await sql()`select id, email, expires_at from auth_tokens
    where purpose = 'team' and account_id = ${accountId} and used_at is null and expires_at > now() order by created_at`;
  return {
    members: members.map((r) => ({ userId: String(r.id), name: String(r.name), email: String(r.email), role: r.role === "owner" ? "owner" : "member", lastLoginAt: iso(r.last_login_at) })),
    // The id is the stored hash of the link, never the link itself: it can cancel an invite, not use it.
    invites: invites.map((r) => ({ id: String(r.id), email: String(r.email), expiresAt: iso(r.expires_at) ?? "" })),
    seats: PLANS[plan].seats,
    used: members.length + invites.length,
  };
}

/** A link that lets one email join this account as a team member. Shown once, to send by hand. */
export async function createTeamInvite(accountId: string, plan: PlanId, emailRaw: unknown, createdBy: string): Promise<{ ok: true; token: string; email: string } | { ok: false; error: TeamError }> {
  const email = normalEmail(emailRaw);
  if (!email) return { ok: false, error: "invalid_email" };
  const team = await getTeam(accountId, plan);
  if (team.seats !== null && team.used >= team.seats) return { ok: false, error: "no_seats" };
  // One person, one Loro account: an email that already signs in somewhere can't be added.
  const [taken] = await sql()`select 1 from users where email = ${email}`;
  if (taken) return { ok: false, error: "email_taken" };
  if (team.invites.some((i) => i.email === email)) return { ok: false, error: "already_invited" };
  const token = newToken();
  await sql()`insert into auth_tokens (id, purpose, email, account_id, created_by, expires_at)
    values (${tokenId(token)}, 'team', ${email}, ${accountId}, ${createdBy}, now() + ${`${TEAM_INVITE_DAYS} days`}::interval)`;
  return { ok: true, token, email };
}

/** The email and business an unused, unexpired team link is for, or null. */
export async function teamInvite(token: unknown): Promise<{ email: string; accountId: string; business: string } | null> {
  if (typeof token !== "string" || !looksLikeToken(token)) return null;
  const [r] = await sql()`select t.email, t.account_id, coalesce(nullif(s.business_name, ''), a.name) as business
    from auth_tokens t join accounts a on a.id = t.account_id left join settings s on s.account_id = a.id
    where t.id = ${tokenId(token)} and t.purpose = 'team' and t.used_at is null and t.expires_at > now()`;
  return r ? { email: String(r.email), accountId: String(r.account_id), business: String(r.business ?? "") } : null;
}

export async function cancelTeamInvite(accountId: string, id: string): Promise<boolean> {
  const rows = await sql()`delete from auth_tokens where id = ${id} and purpose = 'team' and account_id = ${accountId} and used_at is null returning id`;
  return rows.length > 0;
}

/**
 * Takes a member out of the account: their sign-in goes too (they belonged only here), and with it
 * every session. The owner can't be removed this way.
 */
export async function removeMember(accountId: string, userId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  return sql().begin(async (tx) => {
    const rows = await tx`delete from memberships where account_id = ${accountId} and user_id = ${userId} and role = 'member' returning user_id`;
    if (!rows.length) return false;
    await tx`delete from users u where u.id = ${userId} and not exists (select 1 from memberships m where m.user_id = u.id)`;
    await tx`delete from sessions where user_id = ${userId} and account_id = ${accountId}`;
    return true;
  });
}
