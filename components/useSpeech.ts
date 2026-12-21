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
  const rec = useRef<Recognition | null>(null);
  const final = useRef(onFinal);
  useEffect(() => {
    final.current = onFinal;
  }, [onFinal]);
  const media = useRef<MediaRecorder | null>(null);
  useEffect(() => {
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

  const start = useCallback(() => (cloud && recorderSupported() ? void record() : begin(locale)), [begin, record, cloud, locale]);

  const stop = useCallback(() => {
    if (media.current?.state === "recording") return media.current.stop();
    rec.current?.stop();
    setState((s) => (s === "listening" ? "idle" : s));
  }, []);

  return { state, interim, start, stop };
}
