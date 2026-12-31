import { blockForCtx, recordUsage } from "@/lib/accounts";
import { aiConfigured, MODEL } from "@/lib/ai/config";
import { noteAiCall } from "@/lib/ai/events";
import { guidePrices, readGuideAsks, type GuideAsk } from "@/lib/ai/price-guide";
import { aiErrorCode, fail, fresh, readJson } from "@/lib/http";
import { listPrices } from "@/lib/my-prices-store";
import type { PriceUnit } from "@/lib/my-prices";
import { routeCtx } from "@/lib/session";
import { catalog, getSettings } from "@/lib/store";

export const maxDuration = 60;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * "¿Cuánto cobro por esto?": for 1 to 12 jobs (each with the unit it's quoted in), the range
 * contractors in his state typically charge, from the model, and beside it his own numbers when he
 * has them: his price list first, then what he charged before. Nothing is saved or changed here.
 */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (!aiConfigured()) return fail("ai_setup", 501);
  const body = (await readJson(req)) as { items?: unknown } | null;
  const items = readGuideAsks(body?.items);
  if (!items) return fail("invalid", 400);
  const block = await blockForCtx(ctx, "ai");
  if (block) return Response.json({ error: block }, { status: 402 });
  try {
    const [settings, past, mine] = await Promise.all([getSettings(ctx.accountId), catalog(ctx.accountId), listPrices(ctx.accountId)]);
    const aiStarted = Date.now();
    const result = await guidePrices({ items, state: settings.state, trades: settings.trade, lang: settings.lang });
    await recordUsage(ctx.accountId, "ai_request", 1, result.usage);
    await noteAiCall(req, ctx, { task: "price_guide", model: MODEL, started: aiStarted, usage: result.usage, ok: result.ok, promptVersion: result.ok ? result.promptVersion : undefined });
    if (!result.ok) return fail("guide_failed", 502);
    // His own numbers for the same job, word for word: facts from his records, not the model's.
    const yours = (i: GuideAsk): { cents: number; unit: PriceUnit; from: "list" | "past" } | null => {
      const listed = mine.find((p) => same(p.description, i.description) && p.unit === i.unit) ?? mine.find((p) => same(p.description, i.description));
      if (listed) return { cents: listed.unitPriceCents, unit: listed.unit, from: "list" };
      const before = past.find((p) => same(p.description, i.description));
      return before ? { cents: before.unitPriceCents, unit: "job", from: "past" } : null;
    };
    return fresh({ guides: result.guides, yours: items.map(yours), state: settings.state });
  } catch (err) {
    return fail(aiErrorCode(err) ?? "guide_failed", aiErrorCode(err) ? 501 : 502, err);
  }
}
