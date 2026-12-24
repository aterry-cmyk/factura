"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pickVoice } from "@/lib/voice";

// Two ways to talk: Azure's natural voice for his country (cloud, when the server has a key), or
// the device's own voice. If Azure fails for any reason, the device's voice says it instead.
function synth(): SpeechSynthesis | null {
  return typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
}

// A tenth of a second of silence, so iPhone Safari lets this page play sound after a tap.
function silentWav(): string {
  const samples = 2400;
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + samples * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 24000, true);
  v.setUint32(28, 48000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, samples * 2, true);
  let bin = "";
  new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
  return `data:audio/wav;base64,${btoa(bin)}`;
}

/** voiceKey: changes whenever the Azure voice does (country, woman/man), so old clips aren't replayed. */
export function useVoice(locale: string, enabled: boolean, cloud = false, voiceKey = locale) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [supported, setSupported] = useState(true);
  const audio = useRef<HTMLAudioElement | null>(null);
  const clips = useRef(new Map<string, string>()); // text → object URL, so "listen again" is instant
  const pending = useRef<AbortController | null>(null);
  /** True while Loro's voice is playing. */
  const [speaking, setSpeaking] = useState(false);
  const done = useRef<(() => void) | null>(null);
  const settle = useCallback(() => {
    const d = done.current;
    done.current = null;
    setSpeaking(false);
    d?.();
  }, []);

  useEffect(() => {
    const s = synth();
    if (!s) {
      setSupported(false);
      return;
    }
    // Voices load late in Chrome: the list is empty until "voiceschanged".
    const load = () => setVoices(s.getVoices());
    load();
    s.addEventListener("voiceschanged", load);
    const urls = clips.current;
    return () => {
      s.removeEventListener("voiceschanged", load);
      s.cancel();
      pending.current?.abort();
      audio.current?.pause();
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const picked = pickVoice(voices, locale);

  const deviceSpeak = useCallback(
    (text: string) => {
      const s = synth();
      if (!s) return settle();
      // Talking is a help, never a step: if the device's speech fails, the flow carries on quietly.
      try {
        s.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = picked.voice?.lang ?? locale;
        if (picked.voice) u.voice = picked.voice;
        u.rate = 1;
        u.onend = settle;
        u.onerror = settle;
        s.speak(u);
      } catch {
        // nothing to do: the screen already shows everything that would have been said
        settle();
      }
    },
    [locale, picked.voice, settle],
  );

  const player = () => (audio.current ??= typeof Audio !== "undefined" ? new Audio() : null);

  const stop = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    audio.current?.pause();
    try {
      synth()?.cancel();
    } catch {
      // see deviceSpeak
    }
    settle();
  }, [settle]);

  /** Resolves once Loro has finished saying it (or was stopped, or couldn't say it). */
  const speak = useCallback(
    (text: string, force = false): Promise<void> => {
      if ((!enabled && !force) || !text.trim()) return Promise.resolve();
      stop();
      const finished = new Promise<void>((resolve) => {
        done.current = resolve;
      });
      setSpeaking(true);
      // Never wait forever on a voice that didn't report its end.
      const guard = window.setTimeout(settle, 4000 + text.length * 110);
      void finished.then(() => window.clearTimeout(guard));
      void say(text);
      return finished;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- say() follows cloud, deviceSpeak and voiceKey
    [enabled, stop, settle, cloud, deviceSpeak, voiceKey],
  );

  // One clip for a piece of what Loro says (kept, so the same words never cost twice).
  async function clip(text: string, signal: AbortSignal): Promise<string> {
    const key = `${voiceKey}|${text}`;
    const kept = clips.current.get(key);
    if (kept) return kept;
    const res = await fetch("/api/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal,
    });
    if (!res.ok) throw new Error(`speak ${res.status}`);
    const url = URL.createObjectURL(await res.blob());
    clips.current.set(key, url);
    return url;
  }

  // Loro starts talking as soon as the first sentence is ready: every sentence is asked for at once
  // and played in order, so the rest is ready while the first one plays (instead of waiting for all).
  async function say(text: string) {
      const a = player();
      if (!cloud || !a) return deviceSpeak(text);
      const ctrl = new AbortController();
      pending.current = ctrl;
      const pieces = speakPieces(text);
      const urls = pieces.map((p) => clip(p, ctrl.signal));
      urls.forEach((u) => u.catch(() => {}));
      let played = 0;
      try {
        for (const u of urls) {
          const url = await u;
          if (ctrl.signal.aborted) return;
          await new Promise<void>((resolve, reject) => {
            a.onended = () => resolve();
            ctrl.signal.addEventListener("abort", () => resolve(), { once: true });
            a.onerror = () => reject(new Error("play"));
            a.src = url;
            a.play().catch(reject);
          });
          played++;
          if (ctrl.signal.aborted) return;
        }
        settle();
      } catch (err) {
        if (ctrl.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return settle();
        // What wasn't said yet goes to the phone's own voice.
        const rest = pieces.slice(played).join(" ");
        if (rest) deviceSpeak(rest);
        else settle();
      } finally {
        if (pending.current === ctrl) pending.current = null;
      }
  }

  /**
   * iPhone Safari only plays sound that began inside a tap. Call this in the tap handler before an
   * await, so a summary spoken after the server answers is still allowed.
   */
  const prime = useCallback(() => {
    if (!enabled) return;
    try {
      const a = player();
      if (cloud && a) {
        a.onended = null;
        a.onerror = null;
        a.src = silentWav();
        a.play().catch(() => {});
      } else {
        const s = synth();
        if (!s) return;
        const u = new SpeechSynthesisUtterance(" ");
        u.volume = 0;
        s.speak(u);
      }
    } catch {
      // see deviceSpeak
    }
  }, [cloud, enabled]);

  return {
    speak,
    speaking,
    prime,
    stop,
    cloud,
    supported: cloud || supported,
    voice: picked.voice,
    match: cloud ? ("exact" as const) : picked.match,
    loaded: cloud || voices.length > 0,
  };
}

/**
 * What Loro says, in pieces it can start on quickly: sentence by sentence, with very short ones joined
 * to the next so it never sounds choppy. The first piece is kept short so the voice starts at once.
 */
export function speakPieces(text: string): string[] {
  const flat = text.replace(/\s+/g, " ").trim();
  // Something short is said in one breath: cut in pieces, each sentence starts cold and it sounds read.
  if (flat && flat.length <= 170) return [flat];
  const sentences = flat.match(/[^.!?…]+[.!?…]+["»”)]*\s*|[^.!?…]+$/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
  const out: string[] = [];
  for (const s of sentences) {
    const last = out[out.length - 1];
    if (last !== undefined && (last.length < 25 || (out.length > 1 && last.length + s.length < 160))) out[out.length - 1] = `${last} ${s}`;
    else out.push(s);
  }
  return out.length ? out : [text];
}
