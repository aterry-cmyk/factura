import { fail, fresh } from "@/lib/http";
import { deletePrice } from "@/lib/my-prices-store";
import { ownerOnly, routeCtx } from "@/lib/session";

/** Removes one line of his price list. Only the owner; a line that isn't this business's answers 404. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const denied = ownerOnly(ctx);
  if (denied) return denied;
  const { id } = await params;
  if (!(await deletePrice(ctx.accountId, id))) return fail("not_found", 404);
  return fresh({ ok: true });
}
