import { availableVoices } from "@/lib/azure-speech";
import { fail } from "@/lib/http";
import { speechProvider, voiceInUse, voiceSpec } from "@/lib/speech";
import { getSettings } from "@/lib/store";
import { voiceChoicesFor } from "@/lib/voice";
import { routeCtx } from "@/lib/session";

export const maxDuration = 30;

/** The voices this account can pick from in Settings, and the one in use. */
export async function GET() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const provider = speechProvider();
  if (!provider) return fail("voice_setup", 501);
  const s = await getSettings(ctx.accountId);
  const offered = voiceChoicesFor(s.lang, provider);
  // Azure's newest voices aren't in every region: only those this account has. OpenAI's are all there.
  const have = provider === "azure" ? await availableVoices(offered.map((v) => v.name)) : null;
  const voices = have ? offered.filter((v) => have.has(v.name)) : offered;
  return Response.json({ voices, current: voiceInUse(voiceSpec(s)) });
}
