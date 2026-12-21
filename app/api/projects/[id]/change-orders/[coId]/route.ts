import { validateChangeOrderInput } from "@/lib/change-orders";
import { deleteChangeOrder, sendChangeOrder, updateChangeOrder } from "@/lib/change-orders-store";
import { fail, readJson } from "@/lib/http";
import { routeCtx } from "@/lib/session";

type P = { params: Promise<{ id: string; coId: string }> };

/** Edits a draft. A sent or decided change order can't be changed: 409. */
export async function PATCH(req: Request, { params }: P) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id, coId } = await params;
  const checked = validateChangeOrderInput(await readJson(req));
  if (!checked.ok) return Response.json({ error: "invalid", errors: checked.errors }, { status: 400 });
  try {
    const co = await updateChangeOrder(ctx.accountId, id, coId, checked.value);
    if (!co) return fail("not_editable", 409);
    return Response.json({ changeOrder: co });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}

/** Sends a draft to the customer. */
export async function POST(_req: Request, { params }: P) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id, coId } = await params;
  try {
    const co = await sendChangeOrder(ctx.accountId, id, coId);
    if (!co) return fail("not_sendable", 409);
    return Response.json({ changeOrder: co });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}

/** Removes a draft; anything the customer has seen stays as a record. */
export async function DELETE(_req: Request, { params }: P) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id, coId } = await params;
  if (!(await deleteChangeOrder(ctx.accountId, id, coId))) return fail("not_deletable", 409);
  return Response.json({ ok: true });
}
