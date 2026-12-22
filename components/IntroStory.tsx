"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Lang } from "@/lib/types";

// The first time someone opens Loro (on the phone app or the web), the story plays: Loro takes a
// client's call, writes the invoice, flies it over and the money comes in. Then: sign up or sign in.
// Seen once per device (localStorage), skippable, and left out under reduced motion.

const KEY = "loro-intro-seen";
const SCENES = [
  { clip: "call", es: "Tu cliente llama. Loro toma el trabajo.", en: "Your client calls. Loro takes the job." },
  { clip: "type", es: "Loro escribe la factura por ti.", en: "Loro writes the invoice for you." },
  { clip: "fly", es: "Y vuela a entregarla.", en: "And flies it over." },
  { clip: "cash", es: "¡Cobrado!", en: "Paid!" },
];

export function IntroStory({ lang, signupHref, loginHref }: { lang: Lang; signupHref: string; loginHref: string }) {
  const es = lang === "es";
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [cash, setCash] = useState(0);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let seen = true;
    try {
      seen = localStorage.getItem(KEY) === "1";
    } catch {}
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // ?intro=1 plays it again (from "Más" or for a demo).
    const again = new URLSearchParams(window.location.search).get("intro") === "1";
    if ((!seen && !calm) || again) setOpen(true);
  }, []);
  useEffect(() => {
    if (!open || i !== 3) return;
    let v = 0;
    const t = setInterval(() => {
      v = Math.min(5000, v + 125);
      setCash(v);
      if (v >= 5000) clearInterval(t);
    }, 30);
    return () => clearInterval(t);
  }, [open, i]);

  function done() {
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
    setOpen(false);
  }
  if (!open) return null;
  const last = i === SCENES.length;
  return (
    <div className="intro" role="dialog" aria-modal="true" aria-label={es ? "Bienvenido a Loro" : "Welcome to Loro"} data-testid="intro">
      {!last ? (
        <>
          <button type="button" className="intro-skip" onClick={() => setI(SCENES.length)}>{es ? "Saltar" : "Skip"}</button>
          <div className="intro-stage">
            <video
              key={SCENES[i].clip}
              ref={video}
              src={`/brand/intro/${SCENES[i].clip}.mp4`}
              poster={`/brand/intro/${SCENES[i].clip}.jpg`}
              autoPlay
              muted
              playsInline
              onEnded={() => setI(i + 1)}
            />
          </div>
          <p className="intro-cap">{es ? SCENES[i].es : SCENES[i].en}</p>
          {i === 3 && <p className="intro-cash" aria-live="polite">+${cash.toLocaleString("en-US")}</p>}
          <div className="intro-dots" aria-hidden="true">{SCENES.map((_, j) => <i key={j} className={j === i ? "on" : ""} />)}</div>
          <button type="button" className="btn primary block" onClick={() => setI(i + 1)}>{es ? "Siguiente" : "Next"}</button>
        </>
      ) : (
        <div className="intro-end">
          <div className="intro-stage small">
            <video src="/brand/loro-hola.mp4" poster="/brand/loro-hola.jpg" autoPlay muted loop playsInline />
          </div>
          <h1>{es ? "Tu oficina, en tu voz" : "Your office, in your voice"}</h1>
          <p className="lede">{es ? "Estimados y facturas hablando. Loro hace el papeleo, tú cobras." : "Estimates and invoices by talking. Loro does the paperwork, you get paid."}</p>
          <Link className="btn primary block" href={signupHref} onClick={done} data-testid="intro-signup">{es ? "Crear mi cuenta" : "Create my account"}</Link>
          <Link className="btn block" href={loginHref} onClick={done} data-testid="intro-login">{es ? "Ya tengo cuenta" : "I have an account"}</Link>
        </div>
      )}
    </div>
  );
}
