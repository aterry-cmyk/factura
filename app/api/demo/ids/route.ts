import { isDemo } from "@/lib/demo";
import { sql } from "@/lib/db";
import { fail } from "@/lib/http";
import { routeCtx } from "@/lib/session";

/** Demo deployment only: where the guided tour should go in this visitor's copy. */
export async function GET() {
  if (!isDemo()) return fail("not_found", 404);
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const [inv] = await sql()`select id from documents where account_id = ${ctx.accountId} and kind = 'invoice' and status = 'sent'
    order by created_at asc limit 1`;
  const [est] = await sql()`select id from documents where account_id = ${ctx.accountId} and kind = 'estimate' and status = 'sent'
    order by created_at asc limit 1`;
  const [prj] = await sql()`select id from projects where account_id = ${ctx.accountId} order by created_at asc limit 1`;
  return Response.json({ invoiceId: inv ? String(inv.id) : null, estimateId: est ? String(est.id) : null, projectId: prj ? String(prj.id) : null });
}
