import { appBase } from "@/lib/deliver";
import { fail, readJson } from "@/lib/http";
import { ownerOnly, routeCtx } from "@/lib/session";
import { createTeamInvite, getTeam, TEAM_INVITE_DAYS } from "@/lib/team";

/** The owner's team: who signs in, pending invites, and how many logins the plan allows. */
export async function GET() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const denied = ownerOnly(ctx);
  if (denied) return denied;
  return Response.json(await getTeam(ctx.accountId, ctx.plan));
}

/** A link for one email to join this account. Shown once to the owner, to send by hand. */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const denied = ownerOnly(ctx);
  if (denied) return denied;
  const body = (await readJson(req)) as { email?: unknown } | null;
  const r = await createTeamInvite(ctx.accountId, ctx.plan, body?.email, ctx.userId);
  if (!r.ok) return fail(r.error, r.error === "invalid_email" ? 400 : 409);
  return Response.json({ link: `${appBase(req.url)}/signup?invite=${r.token}`, email: r.email, days: TEAM_INVITE_DAYS });
}
