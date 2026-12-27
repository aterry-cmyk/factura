import { fail, readJson } from "@/lib/http";
import { todayIso } from "@/lib/money";
import { getDocument, updateDocument } from "@/lib/store";
import { validateDraft } from "@/lib/validate";
import { routeCtx } from "@/lib/session";

/**
 * Changing a document is allowed until it is paid: a draft, or one already sent. It keeps its
 * number and its link; the totals are worked out again here. Paid, void and accepted are closed.
 * `wasSent` tells the page to offer sending the new version.
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const doc = await getDocument(ctx.accountId, id);
  if (!doc) return fail("not_found", 404);
  if (doc.status !== "draft" && doc.status !== "sent") return fail("closed", 409);
  const body = await readJson(req);
  const checked = validateDraft(body);
  if (!checked.ok) return Response.json({ error: "invalid", errors: checked.errors }, { status: 400 });
  if (checked.value.kind !== doc.kind) return fail("kind_changed", 400);
  try {
    // Paid or voided in the moment between reading it and saving: nothing is changed.
    if (!(await updateDocument(ctx.accountId, id, checked.value, todayIso()))) return fail("closed", 409);
    return Response.json({ id, wasSent: doc.status === "sent" });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}
