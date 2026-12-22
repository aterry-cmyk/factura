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
export function useSpeech(locale: string, onFinal: (text: string) => void, cloud = false) {
  const [state, setState] = useState<SpeechState>("idle");
  const [interim, setInterim] = useState("");
  /** True when the words show up while he talks (so Loro can tell when he's finished). */
  const [streams, setStreams] = useState(true);
  const rec = useRef<Recognition | null>(null);
  const final = useRef(onFinal);
  useEffect(() => {
    final.current = onFinal;
  }, [onFinal]);
  const media = useRef<MediaRecorder | null>(null);
  const nat = useRef<{ heard: string; done: boolean; subs: { remove(): void }[] } | null>(null);
  useEffect(() => {
    if (native()) return; // the app's own recognition is there
    if (cloud ? !recorderSupported() && !ctor() : !ctor()) setState("unsupported");
    return () => {
      rec.current?.stop();
      if (media.current?.state === "recording") media.current.stop();
    };
  }, [cloud]);

  const record = useCallback(async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setState("denied");
    }
    const chunks: Blob[] = [];
    const m = new MediaRecorder(stream);
    m.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    m.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const audio = new Blob(chunks, { type: m.mimeType || "audio/webm" });
      if (audio.size < 200) return setState("idle");
      setState("transcribing");
      setInterim("…");
      const form = new FormData();
      form.append("audio", audio, "voz");
      const res = await fetch("/api/transcribe", { method: "POST", body: form }).catch(() => null);
      const json = res ? ((await res.json().catch(() => ({}))) as { text?: string }) : {};
      setInterim("");
      setState("idle");
      if (res?.ok && json.text) final.current(json.text.trim());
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

  const start = useCallback(() => {
    const sr = native();
    if (sr) {
      setStreams(true);
      return void listenNative(sr, locale);
    }
    const recorder = cloud && recorderSupported();
    setStreams(!recorder);
    return recorder ? void record() : begin(locale);
  }, [begin, record, listenNative, cloud, locale]);

  const stop = useCallback(() => {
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

  return { state, interim, streams, start, stop };
}
