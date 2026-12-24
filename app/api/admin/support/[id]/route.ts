import { after } from "next/server";
import { appBase } from "@/lib/deliver";
import { fail, readJson } from "@/lib/http";
import { routeCtx } from "@/lib/session";
import { answerTicket, readAnswer, tellPerson } from "@/lib/support";

/**
 * The team answers a ticket (`{ reply }`: stored, the ticket becomes "answered", and the person is
 * told) or only changes its status (`{ status }`: closed, or open again). Platform admins only.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx({ admin: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const checked = readAnswer(await readJson(req));
  if (!checked.ok) return fail(checked.error, 400);
  try {
    const done = await answerTicket(id, checked.value, ctx.userId);
    if (!done.ok) return fail("not_found", 404);
    const base = appBase(req.url);
    if (done.answered) after(() => tellPerson(done.ticket, base));
    return Response.json({ ok: true, status: done.ticket.status });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}
