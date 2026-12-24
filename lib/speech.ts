import { azureConfigured, synthesize, type SpeakOutcome } from "./azure-speech";
import type { Lang } from "./types";
import { azureVoiceFor, openaiInstructions, openaiVoiceFor, voiceChoice } from "./voice";

// Loro's voice, whichever service speaks it: OpenAI when its key is in (natural, and it can take the
// owner's accent), else Azure Speech. Without either, the device's own voice is used and the app says so.

/** OPENAI_VOICE=off keeps OpenAI for listening only (the tests' device-voice server uses it). */
export const openaiVoiceConfigured = (): boolean => Boolean(process.env.OPENAI_API_KEY) && process.env.OPENAI_VOICE !== "off";
export const speechConfigured = (): boolean => openaiVoiceConfigured() || azureConfigured();
export const speechProvider = (): "openai" | "azure" | null => (openaiVoiceConfigured() ? "openai" : azureConfigured() ? "azure" : null);

/** The model lives here only. */
export const TTS_MODEL = process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts";

/** Everything needed to say something in one voice; safe to put in a signed link. */
export type VoiceSpec =
  | { p: "openai"; v: string; i: string; n: string }
  | { p: "azure"; v: string; l: string };

/** The voice for the owner's settings (or a sample he's listening to in Settings). */
export function voiceSpec(s: { country: string; lang: Lang; voiceGender: "female" | "male"; voiceName: string }, sample?: string): VoiceSpec | null {
  const provider = speechProvider();
  if (provider === "openai") {
    const pick = sample && voiceChoice(sample)?.provider === "openai" ? sample : s.voiceName;
    // The man/woman answer isn't used yet: the setup form starts on "woman" before anyone chooses,
    // so most saved answers aren't a choice. Until that is fixed Loro keeps his own (man's) voice.
    const c = openaiVoiceFor(s.lang, pick, s.country);
    return { p: "openai", v: c.name.split(":")[1], i: openaiInstructions(c.name, s.country, s.lang), n: c.name };
  }
  if (provider === "azure") {
    const v = azureVoiceFor(s.country, s.lang, s.voiceGender, sample && voiceChoice(sample)?.provider !== "openai" ? sample : s.voiceName);
    return { p: "azure", v: v.name, l: v.locale };
  }
  return null;
}

/** The choice name of the voice in use, for Settings to tick. */
export const voiceInUse = (spec: VoiceSpec | null): string => (!spec ? "" : spec.p === "openai" ? spec.n : spec.v);

/** The words as audio: MP3 for the app, OGG/Opus for WhatsApp voice notes. */
export async function speak(text: string, spec: VoiceSpec, format: "mp3" | "ogg" = "mp3", fetchImpl: typeof fetch = fetch): Promise<SpeakOutcome> {
  if (spec.p === "azure") return synthesize(text, { name: spec.v, locale: spec.l }, fetchImpl, format);
  const base = process.env.OPENAI_API_URL || "https://api.openai.com";
  try {
    const res = await fetchImpl(`${base}/v1/audio/speech`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: TTS_MODEL, voice: spec.v, input: text.slice(0, 1500), instructions: spec.i, response_format: format === "ogg" ? "opus" : "mp3" }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      return { ok: false, status: res.status, detail: `OpenAI speech ${res.status}: ${j.error?.message ?? "error"}` };
    }
    return { ok: true, audio: await res.arrayBuffer() };
  } catch (err) {
    return { ok: false, status: 0, detail: `OpenAI speech unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}
