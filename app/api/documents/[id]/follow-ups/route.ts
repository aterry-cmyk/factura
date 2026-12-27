import { fail, readJson } from "@/lib/http";
import { followUpsOn } from "@/lib/reminders";
import { routeCtx } from "@/lib/session";
import { setFollowUps } from "@/lib/store";

/** The owner's switch for Loro's automatic follow-ups on this one document. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("not_found", 404);
  const body = (await readJson(req)) as { on?: unknown } | null;
  if (typeof body?.on !== "boolean") return fail("invalid", 400);
  try {
    const doc = await setFollowUps(ctx.accountId, id, body.on);
    if (!doc) return fail("not_found", 404);
    return Response.json({ followUps: followUpsOn(doc) });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}
