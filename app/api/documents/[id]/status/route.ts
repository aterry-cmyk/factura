import { fail, readJson } from "@/lib/http";
import { canMove } from "@/lib/doc-list";
import { getDocument, markSent, recordEvent, setStatus } from "@/lib/store";
import type { DocStatus } from "@/lib/types";
import { routeCtx } from "@/lib/session";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = (await readJson(req)) as { status?: unknown; via?: unknown } | null;
  const doc = await getDocument(ctx.accountId, id);
  if (!doc) return fail("not_found", 404);
  const next = body?.status as DocStatus;
  if (!canMove(doc, next)) return fail("not_allowed", 409);
  await setStatus(ctx.accountId, id, next);
  // He sent it himself from his own WhatsApp: it counts as sent (reminders start from today).
  if (body?.via === "whatsapp" && doc.status === "draft" && next === "sent") {
    await markSent(id);
    await recordEvent(id, "shared_whatsapp", ctx.name || ctx.email);
  }
  return Response.json({ ok: true });
}
