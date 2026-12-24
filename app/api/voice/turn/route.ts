import { after } from "next/server";
import { aiConfigured } from "@/lib/ai/config";
import { blockForCtx, recordUsage } from "@/lib/accounts";
import { aiErrorCode, fail, readJson } from "@/lib/http";
import { todayIso } from "@/lib/money";
import { listPrices } from "@/lib/my-prices-store";
import { routeCtx } from "@/lib/session";
import { catalog, getSettings } from "@/lib/store";
import { cleanAnswers, cleanLog, toneFor, voiceTurn } from "@/lib/voice-turn";

export const maxDuration = 60;

/**
 * One turn of talking to Loro out loud (the apps' voice screen). Body: `{ said, transcript?, log?,
 * answers? }`. Answer: `{ intent: "chat" | "again", say }` (Loro says it and keeps listening) or
 * `{ intent: "job", parsed }` (the same shape /api/parse returns, with what Loro says in `parsed.say`).
 */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (!aiConfigured()) return fail("ai_setup", 501);
  const block = await blockForCtx(ctx, "ai");
  if (block) return Response.json({ error: block }, { status: 402 });
  const body = (await readJson(req)) as { said?: unknown; transcript?: unknown; log?: unknown; answers?: unknown } | null;
  const said = typeof body?.said === "string" ? body.said.trim().slice(0, 2000) : "";
  const transcript = (typeof body?.transcript === "string" && body.transcript.trim() ? body.transcript : said).trim().slice(0, 5000);
  if (said.length < 2 && !Array.isArray(body?.answers)) return fail("empty", 400);
  try {
    const [settings, past, prices] = await Promise.all([getSettings(ctx.accountId), catalog(ctx.accountId), listPrices(ctx.accountId)]);
    const { turn, usage, unused } = await voiceTurn({
      said, transcript, log: cleanLog(body?.log), lang: settings.lang, business: settings.name, tone: toneFor(settings, ctx.name),
      catalog: past, prices, today: todayIso(),
      answers: Array.isArray(body?.answers) ? cleanAnswers(body.answers) : undefined,
    });
    // Talking to Loro is free: the reading is recorded by its tokens only. Writing a job counts as one request.
    if (usage.reading.input || usage.reading.output) await recordUsage(ctx.accountId, "ai_request", 0, usage.reading);
    if (usage.writing) await recordUsage(ctx.accountId, "ai_request", turn.intent === "job" ? 1 : 0, usage.writing);
    if (unused) after(async () => { const u = await unused; if (u) await recordUsage(ctx.accountId, "ai_request", 0, u); });
    return Response.json(turn, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(aiErrorCode(err) ?? "ai_failed", aiErrorCode(err) ? 501 : 502, err);
  }
}
