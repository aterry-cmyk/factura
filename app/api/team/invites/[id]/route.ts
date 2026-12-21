import { fail } from "@/lib/http";
import { ownerOnly, routeCtx } from "@/lib/session";
import { cancelTeamInvite } from "@/lib/team";

/** Cancels an invite that hasn't been used yet. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const denied = ownerOnly(ctx);
  if (denied) return denied;
  const { id } = await params;
  if (!(await cancelTeamInvite(ctx.accountId, id))) return fail("not_found", 404);
  return Response.json({ ok: true });
}
