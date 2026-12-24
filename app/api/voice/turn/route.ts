import { after } from "next/server";
import { aiConfigured, MODEL } from "@/lib/ai/config";
import { blockForCtx, recordUsage } from "@/lib/accounts";
import { noteRequestActivity } from "@/lib/activity";
import { noteAi, parseEvent, readingEvent, recordAiEvent, surfaceOf } from "@/lib/ai/events";
import { later } from "@/lib/later";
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
  const started = Date.now();
  try {
    const [settings, past, prices] = await Promise.all([getSettings(ctx.accountId), catalog(ctx.accountId), listPrices(ctx.accountId)]);
    const { turn, usage, unused, calls } = await voiceTurn({
      said, transcript, log: cleanLog(body?.log), lang: settings.lang, business: settings.name, tone: toneFor(settings, ctx.name),
      catalog: past, prices, today: todayIso(),
      answers: Array.isArray(body?.answers) ? cleanAnswers(body.answers) : undefined,
    });
    // Talking to Loro is free: the reading is recorded by its tokens only. Writing a job counts as one request.
    if (usage.reading.input || usage.reading.output) await recordUsage(ctx.accountId, "ai_request", 0, usage.reading);
    if (usage.writing) await recordUsage(ctx.accountId, "ai_request", turn.intent === "job" ? 1 : 0, usage.writing);
    if (unused) after(async () => { const u = await unused; if (u) await recordUsage(ctx.accountId, "ai_request", 0, u); });
    // For the console: he talked to Loro, and how each model call of the turn went.
    const who = { accountId: ctx.accountId, userId: ctx.userId, surface: surfaceOf(req) };
    await noteRequestActivity(req, ctx, "voice_turn", turn.intent);
    if (calls.reading) await noteAi(readingEvent(who, "voice_turn_reading", calls.reading));
    const written = calls.writing && parseEvent(who, calls.writing.result, { ms: calls.writing.ms, transcript });
    if (written) await noteAi(written);
    const early = calls.early;
    if (early)
      await later("ai event", async () => {
        const w = await early;
        const e = w && parseEvent(who, w.result, { ms: w.ms, transcript, unused: true });
        if (e) await recordAiEvent(e);
      });
    return Response.json(turn, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    // The provider failed: the console counts it, without his words.
    await noteAi({ accountId: ctx.accountId, userId: ctx.userId, task: "parse", surface: surfaceOf(req), model: MODEL, ms: Date.now() - started, usage: { input: 0, output: 0 }, attempts: 0, result: "error" });
    return fail(aiErrorCode(err) ?? "ai_failed", aiErrorCode(err) ? 501 : 502, err);
  }
}
