import { azureConfigured, synthesize } from "@/lib/azure-speech";
import { readSayLink } from "@/lib/whatsapp/voice";

export const maxDuration = 30;

/**
 * The audio of a voice note Loro sends on WhatsApp. Telnyx fetches this link to deliver it; the words
 * and the voice are inside the signed link (lib/whatsapp/voice.ts), so it can't be made to say
 * anything Loro didn't write. Expires after an hour.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const words = readSayLink(token);
  if (!words) return new Response("Not found", { status: 404 });
  if (!azureConfigured()) return new Response("Voice isn't set up", { status: 501 });
  const out = await synthesize(words.text, { name: words.voice, locale: words.locale }, fetch, "ogg");
  if (!out.ok) {
    console.error("[whatsapp say]", out.detail);
    return new Response("Voice failed", { status: 502 });
  }
  return new Response(out.audio, { headers: { "Content-Type": "audio/ogg", "Cache-Control": "private, max-age=3600" } });
}
