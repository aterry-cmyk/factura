import { availableVoices, azureConfigured } from "@/lib/azure-speech";
import { fail } from "@/lib/http";
import { getSettings } from "@/lib/store";
import { azureVoiceFor, voiceChoicesFor } from "@/lib/voice";
import { routeCtx } from "@/lib/session";

export const maxDuration = 30;

/** The voices this account can pick from in Settings (only those Azure really has), and the one in use. */
export async function GET() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (!azureConfigured()) return fail("voice_setup", 501);
  const s = await getSettings(ctx.accountId);
  const offered = voiceChoicesFor(s.lang);
  const have = await availableVoices(offered.map((v) => v.name));
  return Response.json({
    voices: offered.filter((v) => have.has(v.name)),
    current: azureVoiceFor(s.country, s.lang, s.voiceGender, s.voiceName).name,
  });
}
