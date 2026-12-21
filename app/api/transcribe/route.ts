import { blockForCtx, recordUsage } from "@/lib/accounts";
import { fail } from "@/lib/http";
import { routeCtx } from "@/lib/session";
import { catalog, getSettings } from "@/lib/store";
import { MAX_AUDIO_BYTES, transcribe, transcribeConfigured, vocabularyHint } from "@/lib/transcribe";

export const maxDuration = 60;

/** The app's microphone: a recording in, his words out. The text goes back to the same reading as typing. */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (!transcribeConfigured()) return fail("transcribe_setup", 501);
  const block = await blockForCtx(ctx, "ai");
  if (block) return Response.json({ error: block }, { status: 402 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof Blob)) return fail("no_audio", 400);
  if (file.size > MAX_AUDIO_BYTES) return fail("audio_too_big", 413);
  const settings = await getSettings(ctx.accountId);
  const words = (await catalog(ctx.accountId, 30)).map((c) => c.description);
  const out = await transcribe(new Uint8Array(await file.arrayBuffer()), file.type || "audio/webm", {
    lang: settings.lang,
    hint: vocabularyHint(words, settings.lang),
  });
  if (!out.ok) {
    if (out.reason === "empty") return fail("nothing_heard", 422);
    if (out.reason === "not_audio") return fail("not_audio", 415);
    return fail("transcribe_failed", 502, out.detail);
  }
  await recordUsage(ctx.accountId, "transcribe_seconds", out.seconds);
  return Response.json({ text: out.text });
}
