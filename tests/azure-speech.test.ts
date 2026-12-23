import { afterEach, describe, expect, it, vi } from "vitest";
import { availableVoices, azureConfigured, azureTranscribe, issueSpeechToken, MAX_SPEAK_CHARS, resetAvailableVoices, ssml, synthesize } from "@/lib/azure-speech";
import { azureVoiceFor, azureVoiceLabel, COUNTRIES, VOICE_CHOICES, voiceChoicesFor } from "@/lib/voice";

afterEach(() => vi.unstubAllEnvs());

describe("Azure voices", () => {
  it("every country has a woman's and a man's natural voice in its own Spanish", () => {
    for (const c of COUNTRIES) {
      for (const g of ["female", "male"] as const) {
        expect(c.azure[g]).toMatch(new RegExp(`^${c.locale}-[A-Z][a-z]+Neural$`));
      }
      expect(c.azure.female).not.toBe(c.azure.male);
    }
  });

  it("picks by country and choice, English for the app in English, US Spanish for an unknown country", () => {
    // Loro speaks as Alonso (US Latino) in Spanish unless another voice was picked, whatever the country.
    expect(azureVoiceFor("MX", "es", "female")).toEqual({ name: "es-US-AlonsoNeural", locale: "es-US" });
    expect(azureVoiceFor("PR", "es", "male")).toEqual({ name: "es-US-AlonsoNeural", locale: "es-US" });
    expect(azureVoiceFor("MX", "en", "male")).toEqual({ name: "en-US-GuyNeural", locale: "en-US" });
    expect(azureVoiceFor("ZZ", "es", "female").name).toBe("es-US-AlonsoNeural");
    expect(azureVoiceLabel("es-CO-SalomeNeural")).toBe("Salomé");
    expect(azureVoiceLabel("es-PR-KarinaNeural")).toBe("Karina");
  });

  it("uses the voice he picked when it's on the list and in the app's language, else the country's", () => {
    expect(azureVoiceFor("PE", "es", "female", "es-MX-Ximena:DragonHDLatestNeural")).toEqual({ name: "es-MX-Ximena:DragonHDLatestNeural", locale: "es-MX" });
    expect(azureVoiceFor("PE", "es", "female", "en-US-GuyNeural")).toEqual({ name: "es-US-AlonsoNeural", locale: "es-US" });
    expect(azureVoiceFor("PE", "es", "male", "made-up")).toEqual({ name: "es-US-AlonsoNeural", locale: "es-US" });
    expect(azureVoiceFor("PE", "es", "male", "")).toEqual({ name: "es-US-AlonsoNeural", locale: "es-US" });
  });

  it("offers Spanish voices in Spanish and English ones in English, with a label and a description each", () => {
    expect(voiceChoicesFor("es").every((v) => v.locale.startsWith("es"))).toBe(true);
    expect(voiceChoicesFor("en").every((v) => v.locale.startsWith("en"))).toBe(true);
    expect(new Set(VOICE_CHOICES.map((v) => v.name)).size).toBe(VOICE_CHOICES.length);
    for (const v of VOICE_CHOICES) expect(v.label && v.es && v.en && v.name.length <= 80).toBeTruthy();
  });
});

describe("availableVoices", () => {
  afterEach(() => resetAvailableVoices());
  const env = () => {
    vi.stubEnv("AZURE_SPEECH_KEY", "k");
    vi.stubEnv("AZURE_SPEECH_REGION", "eastus");
  };

  it("keeps what Azure lists, tries the HD voices it doesn't list, and remembers the answer", async () => {
    env();
    const calls: string[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push(String(url));
      if (String(url).endsWith("/voices/list")) return Response.json([{ ShortName: "es-MX-DaliaNeural" }]);
      return String(init?.body).includes("Ximena") ? new Response(new Uint8Array(4)) : new Response("no", { status: 400 });
    }) as typeof fetch;
    const want = ["es-MX-DaliaNeural", "es-MX-JorgeNeural", "es-MX-Ximena:DragonHDLatestNeural", "es-MX-Tristan:DragonHDLatestNeural"];
    const got = await availableVoices(want, fake);
    expect([...got].sort()).toEqual(["es-MX-DaliaNeural", "es-MX-Ximena:DragonHDLatestNeural"]);
    const n = calls.length;
    await availableVoices(want, fake);
    expect(calls.length).toBe(n);
  });

  it("offers nothing when Azure's list can't be read, and doesn't remember that", async () => {
    env();
    const down = (async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
    expect((await availableVoices(["es-MX-DaliaNeural"], down)).size).toBe(0);
    const up = (async () => Response.json([{ ShortName: "es-MX-DaliaNeural" }])) as unknown as typeof fetch;
    expect([...(await availableVoices(["es-MX-DaliaNeural"], up))]).toEqual(["es-MX-DaliaNeural"]);
  });
});

describe("SSML", () => {
  it("escapes what is read so text can't change the markup", () => {
    const out = ssml(`Juan & Ana <voice name='x'>"$2,200"</voice>`, { name: "es-MX-DaliaNeural", locale: "es-MX" });
    expect(out).toBe(
      "<speak version='1.0' xml:lang='es-MX'><voice xml:lang='es-MX' name='es-MX-DaliaNeural'>Juan &amp; Ana &lt;voice name=&apos;x&apos;&gt;&quot;$2,200&quot;&lt;/voice&gt;</voice></speak>",
    );
  });

  it("drops control characters and caps the length", () => {
    const out = ssml("a\u0000b" + "c".repeat(MAX_SPEAK_CHARS + 50), { name: "v", locale: "es-US" });
    expect(out).toContain("a b");
    expect(out.length).toBeLessThan(MAX_SPEAK_CHARS + 120);
  });
});

describe("synthesize", () => {
  const voice = { name: "es-MX-DaliaNeural", locale: "es-MX" };

  it("is configured only with a key and a plain region name", () => {
    vi.stubEnv("AZURE_SPEECH_KEY", "k");
    vi.stubEnv("AZURE_SPEECH_REGION", "eastus");
    expect(azureConfigured()).toBe(true);
    vi.stubEnv("AZURE_SPEECH_REGION", "east.us/evil");
    expect(azureConfigured()).toBe(false);
    vi.stubEnv("AZURE_SPEECH_KEY", "");
    vi.stubEnv("AZURE_SPEECH_REGION", "eastus");
    expect(azureConfigured()).toBe(false);
  });

  it("calls the region's endpoint with the key and asks for MP3", async () => {
    vi.stubEnv("AZURE_SPEECH_KEY", "secret");
    vi.stubEnv("AZURE_SPEECH_REGION", "eastus");
    vi.stubEnv("AZURE_SPEECH_URL", "");
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const out = await synthesize("Hola", voice, fetchImpl as unknown as typeof fetch);
    expect(out.ok && new Uint8Array(out.audio)).toEqual(new Uint8Array([1, 2, 3]));
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://eastus.tts.speech.microsoft.com/cognitiveservices/v1");
    const h = init.headers as Record<string, string>;
    expect(h["Ocp-Apim-Subscription-Key"]).toBe("secret");
    expect(h["Content-Type"]).toBe("application/ssml+xml");
    expect(h["X-Microsoft-OutputFormat"]).toBe("audio-24khz-48kbitrate-mono-mp3");
    expect(String(init.body)).toContain("name='es-MX-DaliaNeural'>Hola<");
  });

  it("explains a refused key, a used-up quota and an unreachable service", async () => {
    vi.stubEnv("AZURE_SPEECH_KEY", "k");
    vi.stubEnv("AZURE_SPEECH_REGION", "eastus");
    const status = (s: number) => vi.fn(async () => new Response("no", { status: s })) as unknown as typeof fetch;
    expect(await synthesize("x", voice, status(401))).toEqual({ ok: false, status: 401, detail: "Azure Speech 401: the key or region is wrong" });
    expect(await synthesize("x", voice, status(429))).toMatchObject({ ok: false, detail: expect.stringContaining("quota") });
    const down = vi.fn(async () => {
      throw new Error("ENOTFOUND");
    }) as unknown as typeof fetch;
    expect(await synthesize("x", voice, down)).toEqual({ ok: false, status: 0, detail: "Azure Speech unreachable: ENOTFOUND" });
  });
});

describe("Azure listening", () => {
  it("gives the phone a short token, never the key", async () => {
    vi.stubEnv("AZURE_SPEECH_KEY", "secret");
    vi.stubEnv("AZURE_SPEECH_REGION", "eastus");
    vi.stubEnv("AZURE_SPEECH_URL", "");
    const fetchImpl = vi.fn(async () => new Response("tok-123", { status: 200 }));
    expect(await issueSpeechToken(fetchImpl as unknown as typeof fetch)).toEqual({ ok: true, token: "tok-123", region: "eastus" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://eastus.api.cognitive.microsoft.com/sts/v1.0/issueToken");
    expect((init.headers as Record<string, string>)["Ocp-Apim-Subscription-Key"]).toBe("secret");
    const refused = vi.fn(async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
    expect(await issueSpeechToken(refused)).toMatchObject({ ok: false, status: 401 });
  });

  it("turns a voice note into text in Spanish or English, with his words as hints", async () => {
    vi.stubEnv("AZURE_SPEECH_KEY", "secret");
    vi.stubEnv("AZURE_SPEECH_REGION", "eastus");
    vi.stubEnv("AZURE_SPEECH_URL", "");
    const fetchImpl = vi.fn(async () =>
      Response.json({ durationMilliseconds: 4200, combinedPhrases: [{ text: "Factura para Juan, pinté la cocina, 2200." }] }),
    );
    const out = await azureTranscribe(new Uint8Array(500), "audio/ogg; codecs=opus", { phrases: ["drywall", "Juan Pérez"], fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(out).toEqual({ ok: true, text: "Factura para Juan, pinté la cocina, 2200.", seconds: 4 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://eastus.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=2024-11-15");
    const def = JSON.parse(String((init.body as FormData).get("definition")));
    expect(def.locales).toEqual(["es-US", "en-US"]);
    expect(def.phraseList.phrases).toEqual(["drywall", "Juan Pérez"]);
    const silent = vi.fn(async () => Response.json({ combinedPhrases: [] })) as unknown as typeof fetch;
    expect(await azureTranscribe(new Uint8Array(500), "audio/ogg", { fetchImpl: silent })).toMatchObject({ ok: false, empty: true });
  });

  it("falls back to the standard recognizer when the plan has no fast transcription", async () => {
    vi.stubEnv("AZURE_SPEECH_KEY", "secret");
    vi.stubEnv("AZURE_SPEECH_REGION", "eastus");
    vi.stubEnv("AZURE_SPEECH_URL", "");
    const fetchImpl = vi.fn(async (url: string) =>
      String(url).includes("transcriptions:transcribe")
        ? Response.json({ error: { message: "Access denied" } }, { status: 401 })
        : Response.json({ RecognitionStatus: "Success", DisplayText: "Factura para Juan, 2200.", Duration: 52_000_000 }),
    );
    const out = await azureTranscribe(new Uint8Array(500), "audio/ogg", { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(out).toEqual({ ok: true, text: "Factura para Juan, 2200.", seconds: 5 });
    const [url, init] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe("https://eastus.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=es-US&format=simple&profanity=raw");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("audio/ogg; codecs=opus");
  });
});
