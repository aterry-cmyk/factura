import { fail } from "@/lib/http";
import { ownerOnly, routeCtx } from "@/lib/session";
import { removeMember } from "@/lib/team";

/** Takes a team member out of the account (and signs them out). The owner can't be removed. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const denied = ownerOnly(ctx);
  if (denied) return denied;
  const { userId } = await params;
  if (!(await removeMember(ctx.accountId, userId))) return fail("not_found", 404);
  return Response.json({ ok: true });
}
