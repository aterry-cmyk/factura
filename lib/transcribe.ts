// Speech to text on Loro's server, through OpenAI's transcription REST API (no SDK). Used for the
// app's microphone and for WhatsApp voice notes. Without a key the app keeps the browser's own
// recognition and WhatsApp asks for typed messages; nothing is faked.

export const transcribeConfigured = (): boolean => Boolean(process.env.OPENAI_API_KEY);

/** The model lives here only. gpt-4o-transcribe handles Spanish, English and both mixed. */
export const TRANSCRIBE_MODEL = process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-transcribe";

/** OpenAI takes up to 25 MB; a few minutes of voice note is well under 2 MB. */
export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

const TYPES: Record<string, string> = {
  "audio/ogg": "ogg",
  "audio/opus": "ogg",
  "audio/webm": "webm",
  "video/webm": "webm",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/amr": "amr",
};

/** The file extension OpenAI needs for this audio type, or null for something that isn't audio we take. */
export function audioExtension(contentType: string): string | null {
  const base = contentType.split(";")[0].trim().toLowerCase();
  return TYPES[base] ?? null;
}

/**
 * Words that help the transcriber spell his trade right (his catalog's items, his clients' names).
 * Plain words only, short, so a client's name can't smuggle in instructions to anyone.
 */
export function vocabularyHint(words: string[], lang: "es" | "en"): string {
  const clean = Array.from(new Set(words.map((w) => w.replace(/[^\p{L}\p{N} .,'-]/gu, " ").replace(/\s+/g, " ").trim()).filter((w) => w.length > 1)));
  const intro = lang === "es" ? "Factura o estimado de un contratista." : "A contractor's invoice or estimate.";
  return `${intro} ${clean.slice(0, 40).join(", ")}`.slice(0, 600);
}

export type TranscribeOutcome =
  | { ok: true; text: string; seconds: number }
  | { ok: false; reason: "setup" | "too_big" | "not_audio" | "empty" | "failed"; detail: string };

export async function transcribe(
  audio: Uint8Array,
  contentType: string,
  opts: { lang?: "es" | "en"; hint?: string; fetchImpl?: typeof fetch } = {},
): Promise<TranscribeOutcome> {
  if (!transcribeConfigured()) return { ok: false, reason: "setup", detail: "OPENAI_API_KEY is not set" };
  if (audio.byteLength > MAX_AUDIO_BYTES) return { ok: false, reason: "too_big", detail: `${audio.byteLength} bytes` };
  if (audio.byteLength < 200) return { ok: false, reason: "empty", detail: "no audio" };
  const ext = audioExtension(contentType);
  if (!ext) return { ok: false, reason: "not_audio", detail: contentType };
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: contentType.split(";")[0] }), `audio.${ext}`);
  form.append("model", TRANSCRIBE_MODEL);
  form.append("response_format", "json");
  // No language is set on purpose: contractors mix Spanish and English in one sentence.
  if (opts.hint) form.append("prompt", opts.hint);
  const base = process.env.OPENAI_API_URL || "https://api.openai.com";
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${base}/v1/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    const json = (await res.json().catch(() => ({}))) as { text?: string; usage?: { seconds?: number }; error?: { message?: string } };
    if (!res.ok) return { ok: false, reason: "failed", detail: `OpenAI ${res.status}: ${json.error?.message ?? "error"}` };
    const text = (json.text ?? "").trim();
    if (!text) return { ok: false, reason: "empty", detail: "nothing heard" };
    // Duration when the API reports it; else about 16 KB a second of compressed voice.
    const seconds = Math.max(1, Math.round(json.usage?.seconds ?? audio.byteLength / 16_000));
    return { ok: true, text, seconds };
  } catch (err) {
    return { ok: false, reason: "failed", detail: `OpenAI unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}
