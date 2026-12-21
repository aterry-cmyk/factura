import { validateChangeOrderInput } from "@/lib/change-orders";
import { createChangeOrder, listChangeOrders, sendChangeOrder } from "@/lib/change-orders-store";
import { fail, readJson } from "@/lib/http";
import { getProject } from "@/lib/projects-store";
import { routeCtx } from "@/lib/session";

/** The project's change orders, newest number last. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const view = await getProject(ctx.accountId, id);
  if (!view) return fail("not_found", 404);
  return Response.json({ changeOrders: await listChangeOrders(view.project.id) });
}

/** A new change order, as a draft; with `send: true` it goes to the customer's link at once. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = (await readJson(req)) as Record<string, unknown> | null;
  const checked = validateChangeOrderInput(body);
  if (!checked.ok) return Response.json({ error: "invalid", errors: checked.errors }, { status: 400 });
  try {
    let co = await createChangeOrder(ctx.accountId, id, checked.value);
    if (!co) return fail("not_found", 404);
    if (body?.send === true) co = (await sendChangeOrder(ctx.accountId, id, co.id)) ?? co;
    return Response.json({ changeOrder: co });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}
