import { fail, readJson } from "@/lib/http";
import { setProjectAddress } from "@/lib/projects-store";
import { routeCtx } from "@/lib/session";
import { cleanAddress } from "@/lib/validate";

/**
 * Where the project's work is done: `{ address }`, one line, "" to clear it. Invoices already made
 * keep the address they were made with; the milestone invoices made from now on carry the new one.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = (await readJson(req)) as { address?: unknown } | null;
  if (typeof body?.address !== "string") return fail("invalid", 400);
  const address = cleanAddress(body.address);
  if (!(await setProjectAddress(ctx.accountId, id, address))) return fail("not_found", 404);
  return Response.json({ address });
}
