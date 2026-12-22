import { sql } from "@/lib/db";
import { routeCtx } from "@/lib/session";

/** Loro's first-time guide was finished or skipped (POST), or asked for again from "Más" (DELETE). */
export async function POST() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  await sql()`update users set tour_done_at = now() where id = ${ctx.userId}`;
  return Response.json({ ok: true });
}

export async function DELETE() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  await sql()`update users set tour_done_at = null where id = ${ctx.userId}`;
  return Response.json({ ok: true });
}
