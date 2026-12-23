import { MAX_SPEAK_CHARS } from "@/lib/azure-speech";
import { fail, readJson } from "@/lib/http";
import { recordUsage } from "@/lib/accounts";
import { speak, speechConfigured, voiceSpec } from "@/lib/speech";
import { getSettings } from "@/lib/store";
import { voiceChoicesFor } from "@/lib/voice";
import { routeCtx } from "@/lib/session";

export const maxDuration = 30;

/**
 * The owner's text in Loro's natural voice (OpenAI, else Azure), as MP3. The voice comes from his
 * saved settings, never from the request. 501 without a voice service: the device's own voice is used.
 */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (!speechConfigured()) return fail("voice_setup", 501);
  const body = (await readJson(req)) as { text?: unknown; voice?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return fail("empty", 400);
  if (text.length > MAX_SPEAK_CHARS) return fail("too_long", 400);
  const s = await getSettings(ctx.accountId);
  // "voice": a sample in Settings, only from the list for his language; anything else is ignored and
  // his own voice is used.
  const offered = [...voiceChoicesFor(s.lang, "openai"), ...voiceChoicesFor(s.lang, "azure")];
  const sample = offered.find((v) => v.name === body?.voice)?.name;
  const spec = voiceSpec(s, sample)!;
  const out = await speak(text, spec);
  if (!out.ok) return fail("voice_failed", 502, out.detail);
  await recordUsage(ctx.accountId, "voice_chars", text.length);
  return new Response(out.audio, {
    headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store" },
  });
}
