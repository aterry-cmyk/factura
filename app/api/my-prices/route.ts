import { noteRequestActivity } from "@/lib/activity";
import { fail, fresh, readJson } from "@/lib/http";
import { starterJobs, validatePriceLines } from "@/lib/my-prices";
import { listPrices, savePrices } from "@/lib/my-prices-store";
import { ownerOnly, routeCtx } from "@/lib/session";
import { getSettings } from "@/lib/store";

/** His price list, and the common jobs of his trades (in his language, no prices) that aren't in it yet. Anyone on the team may read it. */
export async function GET() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const [settings, items] = await Promise.all([getSettings(ctx.accountId), listPrices(ctx.accountId)]);
  return fresh({ items, starters: starterJobs(settings.trade, settings.lang, items) });
}

/** Saves lines into the list (new ones are added, known ones change) and answers with the whole list. Only the owner. */
export async function PUT(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const denied = ownerOnly(ctx);
  if (denied) return denied;
  const body = (await readJson(req)) as { items?: unknown } | null;
  const checked = validatePriceLines(body?.items);
  if (!checked.ok) return Response.json({ error: "invalid", errors: checked.errors }, { status: 400 });
  try {
    const saved = await savePrices(ctx.accountId, checked.value);
    if (!saved.ok) return Response.json({ error: "invalid", errors: saved.errors }, { status: 400 });
    await noteRequestActivity(req, ctx, "prices_saved", String(checked.value.length));
    return fresh({ items: saved.items });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}
