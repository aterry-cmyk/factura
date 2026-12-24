import { blockForCtx, recordUsage } from "@/lib/accounts";
import { aiConfigured, MODEL } from "@/lib/ai/config";
import { noteAiCall } from "@/lib/ai/events";
import { readPriceList } from "@/lib/ai/my-prices";
import { aiErrorCode, fail, fresh, readJson } from "@/lib/http";
import { ownerOnly, routeCtx } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const maxDuration = 60;

/**
 * "Cobro 3 dólares el pie de pintura interior, 65 la hora y 450 por cuarto" → lines for his price
 * list, for him to check. Every price is an amount he said; nothing is saved here.
 */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const denied = ownerOnly(ctx);
  if (denied) return denied;
  if (!aiConfigured()) return fail("ai_setup", 501);
  const block = await blockForCtx(ctx, "ai");
  if (block) return Response.json({ error: block }, { status: 402 });
  const body = (await readJson(req)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text : "";
  if (text.trim().length < 3) return fail("empty", 400);
  try {
    const settings = await getSettings(ctx.accountId);
    const aiStarted = Date.now();
    const result = await readPriceList({ text, lang: settings.lang });
    await recordUsage(ctx.accountId, "ai_request", 1, result.usage);
    await noteAiCall(req, ctx, { task: "my_prices_parse", model: MODEL, started: aiStarted, usage: result.usage, ok: result.ok });
    if (!result.ok) return fail("not_understood", 422);
    return fresh({ items: result.items });
  } catch (err) {
    return fail(aiErrorCode(err) ?? "ai_failed", aiErrorCode(err) ? 501 : 502, err);
  }
}
