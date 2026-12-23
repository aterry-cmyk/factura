import { fail, readJson } from "@/lib/http";
import { sql } from "@/lib/db";
import { routeCtx } from "@/lib/session";

const TOKEN = /^[0-9a-f]{32,200}$/;

/** The iPhone app's push token: notifications for this business go to this phone. */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const body = (await readJson(req)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token.toLowerCase() : "";
  if (!TOKEN.test(token)) return fail("bad_token", 400);
  // A phone belongs to whoever signed in last on it.
  await sql()`insert into push_devices (token, user_id, account_id) values (${token}, ${ctx.userId}, ${ctx.accountId})
    on conflict (token) do update set user_id = excluded.user_id, account_id = excluded.account_id, last_seen_at = now()`;
  return Response.json({ ok: true });
}

/** Signing out on this phone: no more notifications to it. */
export async function DELETE(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const body = (await readJson(req)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token.toLowerCase() : "";
  if (TOKEN.test(token)) await sql()`delete from push_devices where token = ${token} and user_id = ${ctx.userId}`;
  return Response.json({ ok: true });
}
