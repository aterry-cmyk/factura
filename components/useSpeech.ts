"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// The browser's own speech recognition (Chrome, Edge, Safari). No audio leaves through this app;
// the browser turns speech into text and we only ever see the text.
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type SpeechState = "idle" | "listening" | "transcribing" | "unsupported" | "denied";

/**
 * Inside the iPhone/Android app (mobile/), the phone's own speech recognition through the Capacitor
 * plugin: the web view has none of its own, and this needs no key. Null in a browser.
 */
type NativeSpeech = {
  available(): Promise<{ available: boolean }>;
  requestPermissions(): Promise<{ speechRecognition: string }>;
  start(o: { language?: string; maxResults?: number; partialResults?: boolean; popup?: boolean }): Promise<unknown>;
  stop(): Promise<void>;
  addListener(e: "partialResults", f: (d: { matches: string[] }) => void): Promise<{ remove(): void }>;
  addListener(e: "listeningState", f: (d: { status: "started" | "stopped" }) => void): Promise<{ remove(): void }>;
};
type Cap = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: { SpeechRecognition?: NativeSpeech } };
const capOf = () => (typeof window === "undefined" ? undefined : (window as unknown as { Capacitor?: Cap }).Capacitor);
function native(): NativeSpeech | null {
  const cap = capOf();
  return cap?.isNativePlatform?.() ? cap.Plugins?.SpeechRecognition ?? null : null;
}

/**
 * The iPhone's recognizer knows only some Spanish: for any other country (Peru, El Salvador, Puerto
 * Rico…) it silently hears nothing. US Spanish understands every Latin American accent, so those use
 * it. Android's recognizer knows every country's Spanish.
 */
const IOS_SPANISH = new Set(["es-US", "es-MX", "es-ES", "es-CL", "es-CO"]);
export function nativeLocale(locale: string, platform: string | undefined): string {
  if (platform !== "ios" || !locale.startsWith("es") || IOS_SPANISH.has(locale)) return locale;
  return "es-US";
}

/** What we use of Azure's speech kit, loaded only when he taps the microphone. */
type AzureRun = { stop(): void; done: boolean };
/**
 * How long he has to be quiet before Loro takes it that he finished. People stop to think in the
 * middle of a job ("pinté la cocina… y también el pasillo"): at 1.3 s Loro kept jumping in on them.
 */
export const END_QUIET_MS = 2200;

const hasMic = () => typeof window !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

/** Azure listens in US Spanish (it understands every Latin accent) or US English. */
export const azureListenLocale = (locale: string): string => (locale.startsWith("es") ? "es-US" : "en-US");

/** The phone's recorder, for server transcription (lib/transcribe.ts). */
function recorderSupported(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

/**
 * locale: "es-MX", "es-PR", "en-US"… from lib/voice.ts localeFor.
 * cloud: Loro's server transcribes (the same on every phone, Spanish and English mixed). The phone
 * records until he taps stop, the audio goes to /api/transcribe and the text comes back whole.
 * Without it, the browser's own recognition is used, as before.
 */
export function useSpeech(locale: string, onFinal: (text: string) => void, cloud = false, azure = false) {
  const [state, setState] = useState<SpeechState>("idle");
  const [interim, setInterim] = useState("");
  /** True when the words show up while he talks (so Loro can tell when he's finished). */
  const [streams, setStreams] = useState(true);
  /** Counts the turns the recorder ended on its own (he stopped talking), so the screen can carry on. */
  const [turns, setTurns] = useState(0);
  const rec = useRef<Recognition | null>(null);
  const final = useRef(onFinal);
  useEffect(() => {
    final.current = onFinal;
  }, [onFinal]);
  const media = useRef<MediaRecorder | null>(null);
  const nat = useRef<{ heard: string; done: boolean; subs: { remove(): void }[] } | null>(null);
  const az = useRef<AzureRun | null>(null);
  /** Bumped by stop(): an Azure start still waiting for its token gives up. */
  const azTry = useRef(0);
  useEffect(() => {
    if (native() || (azure && hasMic())) return; // the app's own recognition, or Azure, is there
    if (cloud ? !recorderSupported() && !ctor() : !ctor()) setState("unsupported");
    return () => {
      rec.current?.stop();
      if (media.current?.state === "recording") media.current.stop();
    };
  }, [cloud, azure]);
  useEffect(() => () => az.current?.stop(), []);

  const record = useCallback(async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setState("denied");
    }
    const chunks: Blob[] = [];
    const m = new MediaRecorder(stream);
    // He stops talking, Loro notices: the microphone's level, checked ten times a second. Words, then
    // END_QUIET_MS of quiet, ends his turn; 9 s with nothing said ends it too. Where the level can't be read,
    // he taps Listo as before.
    let ended = false;
    let level: AudioContext | null = null;
    // The raw sound too: an iPhone's recording sometimes comes out unreadable, and a plain WAV made
    // from these samples always works (sent instead of the recorder's file when there is one).
    const pcm: Float32Array[] = [];
    let rate = 48000;
    try {
      level = new AudioContext();
      rate = level.sampleRate;
      const an = level.createAnalyser();
      an.fftSize = 1024;
      const src = level.createMediaStreamSource(stream);
      src.connect(an);
      try {
        const tap = level.createScriptProcessor(4096, 1, 1);
        tap.onaudioprocess = (e) => {
          if (m.state === "recording") pcm.push(new Float32Array(e.inputBuffer.getChannelData(0)));
        };
        src.connect(tap);
        // Connected (silently) so the browser keeps calling it.
        const mute = level.createGain();
        mute.gain.value = 0;
        tap.connect(mute).connect(level.destination);
      } catch {
        /* no raw samples: the recorder's file is sent */
      }
      const buf = new Float32Array(an.fftSize);
      const t0 = Date.now();
      let noise = 0.01;
      let spoke = false;
      let quietSince = 0;
      const tick = () => {
        if (m.state !== "recording") return;
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        const now = Date.now();
        if (now - t0 < 400) noise = Math.max(noise, rms);
        const loud = rms > Math.max(0.02, noise * 2.5);
        if (loud) {
          spoke = true;
          quietSince = 0;
        } else if (spoke) {
          quietSince ||= now;
          if (now - quietSince > END_QUIET_MS) return ((ended = true), m.stop());
        } else if (now - t0 > 9000) return ((ended = true), m.stop());
        window.setTimeout(tick, 100);
      };
      window.setTimeout(tick, 100);
    } catch {
      level = null;
    }
    m.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    m.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      void level?.close().catch(() => {});
      const wav = pcm.length ? toWav(pcm, rate) : null;
      const audio = wav ?? new Blob(chunks, { type: m.mimeType || "audio/webm" });
      if (audio.size < 200) {
        setState("idle");
        if (ended) setTurns((n) => n + 1);
        return;
      }
      setState("transcribing");
      setInterim("…");
      const form = new FormData();
      form.append("audio", audio, wav ? "voz.wav" : "voz");
      const res = await fetch("/api/transcribe", { method: "POST", body: form }).catch(() => null);
      const json = res ? ((await res.json().catch(() => ({}))) as { text?: string }) : {};
      setInterim("");
      setState("idle");
      if (res?.ok && json.text) final.current(json.text.trim());
      if (ended) setTurns((n) => n + 1);
    };
    media.current = m;
    m.start();
    setState("listening");
  }, []);

  const begin = useCallback(function listen(lang: string) {
    const C = ctor();
    if (!C) return setState("unsupported");
    const r = new C();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) final.current(res[0].transcript.trim());
        else live += res[0].transcript;
      }
      setInterim(live);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setState("denied");
      // A browser that doesn't know this country's Spanish still knows US Spanish.
      if (e.error === "language-not-supported" && lang !== "es-US" && lang.startsWith("es")) {
        r.onend = null;
        listen("es-US");
      }
    };
    r.onend = () => {
      setInterim("");
      setState((s) => (s === "listening" ? "idle" : s));
    };
    rec.current = r;
    r.start();
    setState("listening");
  }, []);

  const listenNative = useCallback(async (sr: NativeSpeech, lang: string) => {
    const perm = await sr.requestPermissions().catch(() => ({ speechRecognition: "denied" }));
    if (perm.speechRecognition !== "granted") return setState("denied");
    const run = { heard: "", done: false, subs: [] as { remove(): void }[] };
    nat.current = run;
    const finish = () => {
      if (nat.current !== run || run.done) return;
      run.done = true;
      nat.current = null;
      run.subs.forEach((x) => x.remove());
      setInterim("");
      setState("idle");
      if (run.heard.trim()) final.current(run.heard.trim());
    };
    run.subs.push(await sr.addListener("partialResults", (d) => {
      if (run.done) return;
      run.heard = d.matches?.[0] ?? run.heard;
      setInterim(run.heard);
    }));
    // The iPhone says "stopped" as soon as the microphone closes, a moment before its last words:
    // wait for them.
    run.subs.push(await sr.addListener("listeningState", (d) => {
      if (d.status === "stopped") window.setTimeout(finish, 700);
    }));
    setState("listening");
    try {
      const r = (await sr.start({ language: nativeLocale(lang, capOf()?.getPlatform?.()), maxResults: 1, partialResults: true, popup: false })) as { matches?: string[] } | undefined;
      if (r?.matches?.[0]) run.heard = r.matches[0];
    } catch {
      // Stopped, or the language isn't on this phone: what was heard so far still counts.
      window.setTimeout(finish, 300);
    }
  }, []);

  /**
   * Azure streams his words as he talks: the same on iPhone, Android and every browser, and much
   * better at Latin accents and Spanglish than the phone's own. Returns false when Azure can't be
   * reached (no token, no microphone), so the phone's own recognition takes over.
   */
  const listenAzure = useCallback(async (lang: string, fallBack: () => void): Promise<boolean> => {
    setStreams(true);
    setState("listening");
    const mine = ++azTry.current;
    const gaveUp = () => {
      if (azTry.current === mine) return false;
      setState((st) => (st === "listening" ? "idle" : st));
      return true;
    };
    const [tok, sdk] = await Promise.all([
      fetch("/api/speech-token", { method: "POST" })
        .then((r) => (r.ok ? (r.json() as Promise<{ token?: string; region?: string }>) : null))
        .catch(() => null),
      import("microsoft-cognitiveservices-speech-sdk").catch(() => null),
    ]);
    if (gaveUp()) return true;
    if (!tok?.token || !tok.region || !sdk) return false;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (err) {
      if ((err as { name?: string })?.name === "NotAllowedError" && !native()) {
        setState("denied");
        return true;
      }
      return false;
    }
    if (gaveUp()) {
      stream.getTracks().forEach((t) => t.stop());
      return true;
    }
    const cfg = sdk.SpeechConfig.fromAuthorizationToken(tok.token, tok.region);
    cfg.speechRecognitionLanguage = azureListenLocale(lang);
    // He pauses to think between items: don't cut a sentence in two on a short breath.
    cfg.setProperty(sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs, String(Math.round(END_QUIET_MS * 0.7)));
    const r = new sdk.SpeechRecognizer(cfg, sdk.AudioConfig.fromStreamInput(stream));
    const run: AzureRun = {
      done: false,
      stop: () => {
        userStopped = true;
        if (run.done) return;
        r.stopContinuousRecognitionAsync(finish, finish);
      },
    };
    function finish() {
      if (run.done) return;
      run.done = true;
      try { r.close(); } catch { /* already closed */ }
      stream.getTracks().forEach((t) => t.stop());
      if (az.current === run) az.current = null;
      setInterim("");
      setState((s) => (s === "listening" ? "idle" : s));
    }
    r.recognizing = (_s, e) => {
      heardAny = true;
      if (!run.done) setInterim(e.result.text);
    };
    r.recognized = (_s, e) => {
      if (e.result.reason === sdk.ResultReason.RecognizedSpeech && e.result.text.trim()) {
        setInterim("");
        final.current(e.result.text.trim());
      }
    };
    let heardAny = false;
    let userStopped = false;
    r.canceled = (_s, e) => {
      const broke = e.reason === sdk.CancellationReason.Error && !heardAny && !userStopped && !run.done;
      finish();
      // Azure couldn't hold the line (blocked network, bad token) before hearing a word: the phone's
      // own recognition takes over rather than leaving him talking to nothing.
      if (broke && az.current === null && azTry.current === mine) fallBack();
    };
    r.sessionStopped = () => finish();
    az.current = run;
    r.startContinuousRecognitionAsync(
      () => {},
      () => {
        finish();
        if (!userStopped && azTry.current === mine) fallBack();
      },
    );
    return true;
  }, []);

  const start = useCallback(() => {
    const before = () => {
      const sr = native();
      if (sr) {
        setStreams(true);
        return void listenNative(sr, locale);
      }
      const recorder = cloud && recorderSupported();
      setStreams(!recorder);
      return recorder ? void record() : begin(locale);
    };
    // OpenAI's ears first: they understand any accent and Spanglish, with no country to pick.
    if (cloud && recorderSupported()) {
      setStreams(false);
      return void record();
    }
    if (!azure || !hasMic()) return before();
    // Azure couldn't start (no token, no microphone): the way it listened before.
    void listenAzure(locale, before).then((ok) => (ok ? undefined : before()));
  }, [begin, record, listenNative, listenAzure, cloud, azure, locale]);

  const stop = useCallback(() => {
    azTry.current++;
    if (az.current) return az.current.stop();
    const sr = native();
    if (sr && nat.current) {
      const run = nat.current;
      void sr.stop().catch(() => {}).finally(() => {
        // Some phones don't send "stopped" after a manual stop: finish here too.
        setTimeout(() => {
          if (nat.current === run && !run.done) {
            run.done = true;
            nat.current = null;
            run.subs.forEach((x) => x.remove());
            setInterim("");
            setState("idle");
            if (run.heard.trim()) final.current(run.heard.trim());
          }
        }, 900);
      });
      return;
    }
    if (media.current?.state === "recording") return media.current.stop();
    rec.current?.stop();
    setState((s) => (s === "listening" ? "idle" : s));
  }, []);

  return { state, interim, streams, turns, start, stop };
}

/** 16 kHz mono 16-bit WAV from the microphone's samples: small, and every transcriber reads it. */
export function toWav(chunks: Float32Array[], rate: number): Blob {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const target = 16000;
  const step = rate / target;
  const out = new Int16Array(Math.floor(total / step));
  let i = 0;
  let pos = 0;
  let base = 0;
  for (const c of chunks) {
    while (i < out.length && pos - base < c.length) {
      const v = Math.max(-1, Math.min(1, c[Math.floor(pos - base)]));
      out[i++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      pos += step;
    }
    base += c.length;
  }
  const bytes = out.length * 2;
  const buf = new ArrayBuffer(44 + bytes);
  const d = new DataView(buf);
  const str = (o: number, t: string) => { for (let k = 0; k < t.length; k++) d.setUint8(o + k, t.charCodeAt(k)); };
  str(0, "RIFF"); d.setUint32(4, 36 + bytes, true); str(8, "WAVE"); str(12, "fmt ");
  d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, target, true);
  d.setUint32(28, target * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); str(36, "data"); d.setUint32(40, bytes, true);
  new Int16Array(buf, 44).set(out);
  return new Blob([buf], { type: "audio/wav" });
}
