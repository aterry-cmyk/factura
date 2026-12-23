"use client";

import { useEffect, useRef } from "react";
import type { DocKind, Lang } from "@/lib/types";
import type { SpeechState } from "./useSpeech";

/**
 * Listening, full screen (like ChatGPT's voice mode): a living orb that moves while you talk, your
 * words under it as they arrive, and three buttons — keyboard, done, close. Factura/Estimado sits at
 * the top as a small switch; with neither picked, Loro tells from the words.
 */
export function VoiceMode({
  lang,
  state,
  heard,
  interim,
  thinking,
  speaking = false,
  convo = [],
  nothing,
  error,
  chosenKind,
  onKind,
  onTalk,
  onDone,
  onKeyboard,
  onClose,
}: {
  lang: Lang;
  state: SpeechState;
  heard: string;
  interim: string;
  thinking: boolean;
  /** Loro's voice is playing. */
  speaking?: boolean;
  /** The conversation so far, for the captions. */
  convo?: { who: "loro" | "me"; text: string }[];
  nothing: string;
  error: string;
  chosenKind: DocKind | null;
  onKind: (k: DocKind | null) => void;
  onTalk: () => void;
  onDone: () => void;
  onKeyboard: () => void;
  onClose: () => void;
}) {
  const es = lang === "es";
  const L = (a: string, b: string) => (es ? a : b);
  const orb = useRef<HTMLButtonElement>(null);
  const listening = state === "listening";
  const words = `${heard}${interim ? ` ${interim}` : ""}`.trim();
  // Loro's last line stays on screen until he answers it.
  const last = convo[convo.length - 1];
  const lastLoro = last?.who === "loro" ? last.text : "";

  // The orb's size follows the voice. In a browser that lets us hear the level, from the microphone;
  // in the app (and on iPhone Safari, where a second microphone stream would stop the speech
  // recognition), from the words arriving. Breathes slowly while waiting.
  const bump = useRef(0);
  const lastWords = useRef("");
  useEffect(() => {
    if (words !== lastWords.current) {
      lastWords.current = words;
      bump.current = 1;
    }
  }, [words]);
  useEffect(() => {
    if (!listening && !speaking) return;
    let raf = 0;
    let level = 0;
    let analyser: AnalyserNode | null = null;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    const w = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent);
    if (!w.Capacitor?.isNativePlatform?.() && !ios && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((s) => {
          stream = s;
          ctx = new AudioContext();
          analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          ctx.createMediaStreamSource(s).connect(analyser);
        })
        .catch(() => {});
    }
    const buf = new Uint8Array(128);
    const tick = (t: number) => {
      let target = 0.04 + 0.03 * Math.sin(t / 520);
      if (analyser) {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        target = Math.max(target, Math.min(1, Math.sqrt(sum / buf.length) * 5));
      } else if (speaking) {
        // Loro's voice: a lively, speech-like swell.
        target = 0.3 + 0.25 * Math.abs(Math.sin(t / 170)) * (0.6 + 0.4 * Math.sin(t / 410)) + 0.08 * Math.random();
      } else if (bump.current > 0) {
        target = Math.max(target, 0.25 + 0.55 * bump.current * (0.6 + 0.4 * Math.random()));
        bump.current = Math.max(0, bump.current - 0.06);
      }
      level += (target - level) * 0.22;
      if (orb.current) orb.current.style.setProperty("--lv", level.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
      ctx?.close().catch(() => {});
      orb.current?.style.setProperty("--lv", "0");
    };
  }, [listening, speaking]);

  // Escape closes, like any sheet.
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    document.documentElement.classList.add("voice-open");
    return () => {
      document.removeEventListener("keydown", key);
      document.documentElement.classList.remove("voice-open");
    };
  }, [onClose]);

  const status = speaking
    ? L("Loro está hablando · toca para interrumpir", "Loro is talking · tap to cut in")
    : thinking
    ? L("Loro está pensando…", "Loro is thinking…")
    : state === "transcribing"
      ? L("Escribiendo lo que dijiste…", "Writing down what you said…")
      : listening
        ? L("Te escucho", "Listening")
        : state === "denied"
          ? L("Sin permiso para el micrófono", "No microphone permission")
          : words
            ? L("Toca el círculo para seguir hablando", "Tap the circle to keep talking")
            : L("Toca el círculo para hablar", "Tap the circle to talk");

  const kinds: [DocKind | null, string][] = [[null, L("Loro decide", "Loro decides")], ["invoice", L("Factura", "Invoice")], ["estimate", L("Estimado", "Estimate")]];
  const goes = !chosenKind
    ? L("Una factura va a Facturas; un estimado, a Proyectos", "An invoice goes to Invoices; an estimate, to Projects")
    : chosenKind === "invoice"
      ? L("Va a Facturas y se cobra", "It goes to Invoices, to be paid")
      : L("Va a Proyectos: si el cliente acepta, se vuelve proyecto", "It goes to Projects: if the client accepts, it becomes one");

  return (
    <div className="vm" role="dialog" aria-modal="true" aria-label={L("Habla con Loro", "Talk to Loro")} data-testid="voice-mode">
      <div className="vm-top">
        <div className="vm-seg" role="group" aria-label={L("¿Qué hacemos?", "What are we making?")}>
          {kinds.map(([k, label]) => (
            <button key={label} type="button" aria-pressed={chosenKind === k} onClick={() => onKind(k)}>{label}</button>
          ))}
        </div>
        <p className="vm-goes" data-testid="kind-goes">{goes}</p>
      </div>
      <div className="vm-stage">
        <p className="vm-status" role="status">{status}</p>
        <button
          ref={orb}
          type="button"
          className={`vm-orb${listening ? " on" : ""}${speaking ? " talk" : ""}${thinking || state === "transcribing" ? " think" : ""}`}
          onClick={listening ? onDone : onTalk}
          disabled={thinking || state === "transcribing"}
          aria-label={listening ? L("Terminé", "Done") : speaking ? L("Interrumpir y hablar", "Cut in and talk") : L("Hablar", "Talk")}
        >
          <span className="l l0" />
          <span className="l l1" />
          <span className="l l2" />
          <span className="l l3" />
        </button>
        {lastLoro && (
          <p className={`vm-loro${speaking ? " now" : ""}`} data-testid="voice-loro" aria-live="polite">{lastLoro}</p>
        )}
        {nothing && !lastLoro ? (
          <div className="vm-nothing" role="alert" data-testid="voice-nothing">{nothing}</div>
        ) : error && !lastLoro ? (
          <div className="vm-nothing bad" role="alert">{error}</div>
        ) : words || !lastLoro ? (
          <p className={`vm-words${words ? "" : " hint"}`} data-testid="voice-words">
            {words
              ? words.split(/\s+/).slice(-40).map((w, i) => <span key={i} className="w">{w}</span>)
              : L("Dime el trabajo como se lo dirías a tu cliente", "Say the job the way you'd tell your client")}
          </p>
        ) : null}
      </div>
      <div className="vm-ctl">
        <button type="button" className="vm-btn" onClick={onKeyboard} aria-label={L("Escribir", "Type")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
        <button
          type="button"
          className="vm-btn big"
          onClick={onDone}
          disabled={thinking || state === "transcribing" || (!listening && !words)}
          aria-label={L("Listo", "Done")}
          data-testid="voice-done"
        >
          {listening ? (
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          )}
        </button>
        <button type="button" className="vm-btn dark" onClick={onClose} aria-label={L("Cerrar", "Close")} data-testid="voice-close">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
        </button>
      </div>
      <a className="vm-voice" href="/settings#voice" data-testid="change-voice">{L("Cambiar la voz de Loro", "Change Loro's voice")}</a>
    </div>
  );
}
