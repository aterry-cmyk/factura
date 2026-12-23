// Natural voices through Azure Speech's text-to-speech REST API (no SDK). Without a key the app
// uses the device's own voice and Settings says Azure isn't connected; nothing is faked.

export const azureConfigured = (): boolean =>
  Boolean(process.env.AZURE_SPEECH_KEY && /^[a-z0-9]+$/.test(process.env.AZURE_SPEECH_REGION ?? ""));

/** Longest text spoken in one request: the summary of a long invoice fits easily. */
export const MAX_SPEAK_CHARS = 1500;

const escapeXml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

/** The SSML Azure reads. The voice name comes from our own list, never from the browser. */
export function ssml(text: string, voice: { name: string; locale: string }): string {
  const clean = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ").slice(0, MAX_SPEAK_CHARS);
  return `<speak version='1.0' xml:lang='${voice.locale}'><voice xml:lang='${voice.locale}' name='${voice.name}'>${escapeXml(clean)}</voice></speak>`;
}

export type SpeakOutcome = { ok: true; audio: ArrayBuffer } | { ok: false; status: number; detail: string };

/** MP3 for the app; OGG/Opus for WhatsApp voice notes (WhatsApp plays only Opus as a voice message). */
export type SpeakFormat = "mp3" | "ogg";

export async function synthesize(text: string, voice: { name: string; locale: string }, fetchImpl: typeof fetch = fetch, format: SpeakFormat = "mp3"): Promise<SpeakOutcome> {
  const region = process.env.AZURE_SPEECH_REGION!;
  const base = process.env.AZURE_SPEECH_URL || `https://${region}.tts.speech.microsoft.com`;
  try {
    const res = await fetchImpl(`${base}/cognitiveservices/v1`, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY!,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": format === "ogg" ? "ogg-24khz-16bit-mono-opus" : "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "factura",
      },
      body: ssml(text, voice),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const why =
        res.status === 401 ? "the key or region is wrong" : res.status === 429 ? "too many requests or the monthly quota is used up" : "the service failed";
      return { ok: false, status: res.status, detail: `Azure Speech ${res.status}: ${why}` };
    }
    return { ok: true, audio: await res.arrayBuffer() };
  } catch (err) {
    return { ok: false, status: 0, detail: `Azure Speech unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * Which of the voices offered in Settings this Azure account really has: Azure's own list, plus a
 * one-word try for the newest (HD) voices, which aren't in every region and not always in the list.
 * Remembered for a few hours per server instance; a failed check offers nothing rather than guessing.
 */
const AVAILABLE_TTL_MS = 6 * 60 * 60 * 1000;
let available: { at: number; names: Set<string> } | null = null;

export async function availableVoices(candidates: string[], fetchImpl: typeof fetch = fetch): Promise<Set<string>> {
  if (available && Date.now() - available.at < AVAILABLE_TTL_MS) return available.names;
  const region = process.env.AZURE_SPEECH_REGION!;
  const base = process.env.AZURE_SPEECH_URL || `https://${region}.tts.speech.microsoft.com`;
  const listed = new Set<string>();
  try {
    const res = await fetchImpl(`${base}/cognitiveservices/voices/list`, {
      headers: { "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY! },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return new Set();
    for (const v of (await res.json()) as { ShortName?: string }[]) if (v.ShortName) listed.add(v.ShortName);
  } catch {
    return new Set();
  }
  const names = new Set(candidates.filter((n) => listed.has(n)));
  const hd = candidates.filter((n) => !listed.has(n) && n.includes(":DragonHD"));
  const tried = await Promise.all(hd.map(async (n) => ((await synthesize("Hola", { name: n, locale: n.slice(0, 5) }, fetchImpl)).ok ? n : "")));
  tried.filter(Boolean).forEach((n) => names.add(n));
  available = { at: Date.now(), names };
  return names;
}

/** For tests: forget what was checked. */
export const resetAvailableVoices = () => {
  available = null;
};

/**
 * Where Azure's speech-to-text lives for this account: the region's own address, or the test
 * stand-in when AZURE_SPEECH_URL is set (then everything goes to one place).
 */
const sttBase = () => process.env.AZURE_SPEECH_URL || `https://${process.env.AZURE_SPEECH_REGION}.api.cognitive.microsoft.com`;

export type TokenOutcome = { ok: true; token: string; region: string } | { ok: false; status: number; detail: string };

/**
 * A 10-minute token for the app's microphone to talk to Azure directly. The key itself never leaves
 * the server; the token only lets the phone turn speech into text for a few minutes.
 */
export async function issueSpeechToken(fetchImpl: typeof fetch = fetch): Promise<TokenOutcome> {
  try {
    const res = await fetchImpl(`${sttBase()}/sts/v1.0/issueToken`, {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY!, "Content-Length": "0" },
      signal: AbortSignal.timeout(8_000),
    });
    const token = res.ok ? (await res.text()).trim() : "";
    if (!token) return { ok: false, status: res.status, detail: `Azure token ${res.status}` };
    return { ok: true, token, region: process.env.AZURE_SPEECH_REGION! };
  } catch (err) {
    return { ok: false, status: 0, detail: `Azure token unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** Spanish and English both: contractors mix them. US Spanish understands every Latin accent. */
export const LISTEN_LOCALES = ["es-US", "en-US"];

export type HeardOutcome = { ok: true; text: string; seconds: number } | { ok: false; empty: boolean; detail: string };

/**
 * A recording (a WhatsApp voice note, the app's recorder) to text with Azure's fast transcription.
 * Words from his catalog and clients go in as a phrase list so they come out spelled right.
 */
export async function azureTranscribe(
  audio: Uint8Array,
  contentType: string,
  opts: { phrases?: string[]; fetchImpl?: typeof fetch } = {},
): Promise<HeardOutcome> {
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(audio)], { type: contentType.split(";")[0] }), "audio");
  const phrases = (opts.phrases ?? []).slice(0, 40);
  form.append(
    "definition",
    JSON.stringify({ locales: LISTEN_LOCALES, profanityFilterMode: "None", ...(phrases.length ? { phraseList: { phrases } } : {}) }),
  );
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${sttBase()}/speechtotext/transcriptions:transcribe?api-version=2024-11-15`, {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY! },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    const json = (await res.json().catch(() => ({}))) as { durationMilliseconds?: number; combinedPhrases?: { text?: string }[]; message?: string; error?: { message?: string } };
    if (!res.ok) {
      // Fast transcription isn't on every Speech plan (the free one answers 401/403/404): the
      // standard recognizer, the same service family as the voice that already works, does it.
      if ([400, 401, 403, 404].includes(res.status)) return shortAudio(audio, contentType, opts.fetchImpl ?? fetch);
      return { ok: false, empty: false, detail: `Azure STT ${res.status}: ${json.error?.message ?? json.message ?? "error"}` };
    }
    const text = (json.combinedPhrases ?? []).map((p) => p.text ?? "").join(" ").replace(/\s+/g, " ").trim();
    if (!text) return { ok: false, empty: true, detail: "nothing heard" };
    return { ok: true, text, seconds: Math.max(1, Math.round((json.durationMilliseconds ?? audio.byteLength / 16) / 1000)) };
  } catch (err) {
    return { ok: false, empty: false, detail: `Azure STT unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** Azure's standard recognizer for a recording up to a minute (WhatsApp voice notes), in US Spanish. */
async function shortAudio(audio: Uint8Array, contentType: string, fetchImpl: typeof fetch): Promise<HeardOutcome> {
  const base = process.env.AZURE_SPEECH_URL || `https://${process.env.AZURE_SPEECH_REGION}.stt.speech.microsoft.com`;
  const type = contentType.split(";")[0].trim().toLowerCase();
  const sendAs = type === "audio/ogg" || type === "audio/opus" ? "audio/ogg; codecs=opus" : type === "audio/wav" || type === "audio/x-wav" ? "audio/wav" : contentType;
  try {
    const res = await fetchImpl(`${base}/speech/recognition/conversation/cognitiveservices/v1?language=es-US&format=simple&profanity=raw`, {
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY!, "Content-Type": sendAs, Accept: "application/json" },
      body: new Uint8Array(audio),
      signal: AbortSignal.timeout(60_000),
    });
    const json = (await res.json().catch(() => ({}))) as { RecognitionStatus?: string; DisplayText?: string; Duration?: number };
    if (!res.ok) return { ok: false, empty: false, detail: `Azure STT (standard) ${res.status}` };
    const text = (json.DisplayText ?? "").trim();
    if (json.RecognitionStatus !== "Success" || !text) return { ok: false, empty: true, detail: `nothing heard (${json.RecognitionStatus ?? "?"})` };
    return { ok: true, text, seconds: Math.max(1, Math.round((json.Duration ?? 0) / 10_000_000)) };
  } catch (err) {
    return { ok: false, empty: false, detail: `Azure STT unreachable: ${err instanceof Error ? err.message : String(err)}` };
  }
}
