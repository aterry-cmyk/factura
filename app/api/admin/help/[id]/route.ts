import { readJson } from "@/lib/http";
import { markHelpHandled } from "@/lib/business-help";
import { routeCtx } from "@/lib/session";

/** An admin marks a help request as handled (called back), or opens it again. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx({ admin: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return Response.json({ error: "not_found" }, { status: 404 });
  const body = (await readJson(req)) as { done?: unknown } | null;
  await markHelpHandled(id, body?.done !== false);
  return Response.json({ ok: true });
}
