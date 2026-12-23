import { fail, readJson } from "@/lib/http";
import { routeCtx } from "@/lib/session";
import { clearWip, getWip, readWip, saveWip } from "@/lib/wip";

/** The invoice or estimate he's in the middle of: read, keep, or throw away. */
export async function GET() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  return Response.json({ wip: await getWip(ctx.userId, ctx.accountId) });
}

export async function PUT(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const w = readWip(await readJson(req));
  if (!w) return fail("bad_wip", 400);
  await saveWip(ctx.userId, ctx.accountId, w);
  return Response.json({ ok: true });
}

export async function DELETE() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  await clearWip(ctx.userId);
  return Response.json({ ok: true });
}
