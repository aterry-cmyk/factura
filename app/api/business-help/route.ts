import { fail, readJson } from "@/lib/http";
import { HELP_WANTS, requestHelp, type HelpWant } from "@/lib/business-help";
import { routeCtx } from "@/lib/session";

/** "Yes, I'm interested": the business asks the Loro team for a website or for help with its EIN. */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const body = (await readJson(req)) as { wants?: unknown } | null;
  const wants = body?.wants as HelpWant;
  if (!HELP_WANTS.includes(wants)) return fail("bad_wants", 400);
  const fresh = await requestHelp(ctx.accountId, ctx.userId, wants);
  return Response.json({ ok: true, already: !fresh });
}
