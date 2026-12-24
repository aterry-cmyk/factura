import { aiConfigured } from "@/lib/ai/config";
import { cleanAnswers, parseRequest } from "@/lib/ai/parse";
import { aiErrorCode, fail, readJson } from "@/lib/http";
import { todayIso } from "@/lib/money";
import { blockForCtx, recordUsage } from "@/lib/accounts";
import { listPrices } from "@/lib/my-prices-store";
import { catalog, getSettings } from "@/lib/store";
import { routeCtx } from "@/lib/session";
import { toneFor } from "@/lib/voice-turn";

export const maxDuration = 60;

export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (!aiConfigured()) return fail("ai_setup", 501);
  const block = await blockForCtx(ctx, "ai");
  if (block) return Response.json({ error: block }, { status: 402 });
  const body = (await readJson(req)) as { transcript?: unknown; answers?: unknown } | null;
  const transcript = typeof body?.transcript === "string" ? body.transcript : "";
  if (transcript.trim().length < 3) return fail("empty", 400);
  try {
    const [settings, past, prices] = await Promise.all([getSettings(ctx.accountId), catalog(ctx.accountId), listPrices(ctx.accountId)]);
    const result = await parseRequest({
      transcript,
      lang: settings.lang,
      catalog: past,
      // His own price list goes to the model first, ahead of what he charged before.
      prices,
      today: todayIso(),
      // Present (even empty) on the second pass: the owner has seen the questions.
      answers: Array.isArray(body?.answers) ? cleanAnswers(body.answers) : undefined,
      // So the line Loro says about the draft is said to this person, his way.
      voice: toneFor(settings, ctx.name),
    });
    await recordUsage(ctx.accountId, "ai_request", 1, result.usage);
    // His words weren't a job at all (a thank-you, a comment): Loro's own answer goes back with the
    // usual code, so the screen can say that instead of "I couldn't make out the items".
    if (!result.ok && result.error === "not_a_job") return Response.json({ error: "not_understood", reply: result.reply ?? "" }, { status: 422 });
    if (!result.ok) return fail("not_understood", 422, result.error);
    return Response.json(result.value);
  } catch (err) {
    return fail(aiErrorCode(err) ?? "ai_failed", aiErrorCode(err) ? 501 : 502, err);
  }
}
