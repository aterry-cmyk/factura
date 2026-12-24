import { fail, readJson } from "@/lib/http";
import { saveReview } from "@/lib/quality";
import { routeCtx } from "@/lib/session";

/**
 * An admin read one of Loro's jobs and marks it good or bad, with an optional note; `verdict: null`
 * takes the mark back. Platform admins only.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx({ admin: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = (await readJson(req)) as { verdict?: unknown; note?: unknown } | null;
  const verdict = body?.verdict === "good" || body?.verdict === "bad" ? body.verdict : body?.verdict === null ? null : undefined;
  if (verdict === undefined) return fail("invalid", 400);
  try {
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (!(await saveReview(id, verdict, note, ctx.userId))) return fail("not_found", 404);
    return Response.json({ ok: true });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}
