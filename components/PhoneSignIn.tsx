"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LoginForm } from "@/components/AuthForms";
import { SignupWizard } from "@/components/SignupWizard";
import { authText, errorText, prettyPhone as pretty, SITE_URL, tenDigits } from "@/lib/auth-text";
import type { Lang } from "@/lib/types";

// "Continue with phone": he types his cell, Loro texts a six-digit code, he types the code. The
// same screens sign in and sign up, because only the server knows which it is:
//   signed_in  the number already signs in → he's in.
//   new        no account → the sign-up questions, finished with the proof instead of a password.
//   link       an account typed this number at sign-up but never proved it → he signs in with his
//              email once, with the proof, and from then on the number signs him in.
// Nothing here decides who he is; it only shows what the server answered.

type Step = "phone" | "code" | "new" | "link" | "closed";

async function call(url: string, body: object): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, data: ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown> };
  } catch {
    return { ok: false, data: {} };
  }
}

export function PhoneSignIn({ lang, signupsOpen, doorHref }: { lang: Lang; signupsOpen: boolean; doorHref: string }) {
  const t = authText(lang);
  const and = lang === "en" ? "&lang=en" : "";
  const [step, setStep] = useState<Step>("phone");
  const [digits, setDigits] = useState("");
  // The number as the server wrote it (+1…): the code is checked against exactly this.
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);
  // Seconds until another code can be asked for. The clock time is kept, so a sleeping tab catches up.
  const [left, setLeft] = useState(0);
  const until = useRef(0);
  // Counts wrong codes: a new number replays the shake.
  const [shakes, setShakes] = useState(0);
  const [proof, setProof] = useState("");
  const [hint, setHint] = useState("");
  const codeBox = useRef<HTMLInputElement>(null);

  const counting = step === "code" && left > 0;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setLeft(Math.max(0, Math.ceil((until.current - Date.now()) / 1000))), 250);
    return () => clearInterval(id);
  }, [counting]);
  useEffect(() => {
    if (step === "code") codeBox.current?.focus();
  }, [step, shakes]);

  function countdown(seconds: number) {
    until.current = Date.now() + seconds * 1000;
    setLeft(seconds);
  }

  async function send(again: boolean) {
    setBusy(true);
    setError(null);
    setResent(false);
    const r = await call("/api/auth/phone/start", { phone: digits, lang });
    setBusy(false);
    if (r.ok) {
      setPhone(String(r.data.phone));
      countdown(Number(r.data.resendIn) || 30);
      setCode("");
      setResent(again);
      setStep("code");
      return;
    }
    if (r.data.error === "wait") {
      // A code went to this number seconds ago and is still good: he types that one.
      countdown(Number(r.data.wait) || 30);
      if (again) setError("wait");
      else {
        setPhone(`+1${digits}`);
        setCode("");
        setStep("code");
      }
      return;
    }
    setError(r.data.error === "too_many" ? "codes_too_many" : String(r.data.error ?? ""));
  }

  async function check(value: string) {
    setBusy(true);
    setError(null);
    setResent(false);
    const r = await call("/api/auth/phone/verify", { phone, code: value });
    if (r.ok && r.data.status === "signed_in") {
      window.location.href = "/";
      return;
    }
    setBusy(false);
    if (r.ok && (r.data.status === "new" || r.data.status === "link")) {
      setProof(String(r.data.proof));
      setHint(String(r.data.hint ?? ""));
      setStep(r.data.status === "link" ? "link" : signupsOpen ? "new" : "closed");
      return;
    }
    // Wrong or used up: the boxes shake and empty, and the reason shows under them.
    setCode("");
    setShakes((n) => n + 1);
    setError(r.data.error === "too_many" ? "codes_too_many" : String(r.data.error ?? ""));
    // A dead code (expired, or five wrong tries) can be replaced right away.
    if (r.data.error === "code_expired") countdown(0);
  }

  const top = (bar: number, back: React.ReactNode) => (
    <>
      <div className="wz-top">{back}</div>
      <div className="wz-bar" aria-hidden="true"><i style={{ width: `${bar}%` }} /></div>
    </>
  );
  const note = error !== null && <p className="note bad" role="alert" data-testid="phone-error">{errorText(t, error || undefined)}</p>;

  if (step === "new") return <SignupWizard initialLang={lang} phone={{ proof, again: `/login?via=phone${and}` }} />;

  if (step === "link") {
    return (
      <div className="stack auth-step" data-testid="phone-link">
        <h1 className="wz-q">{t.linkTitle}</h1>
        <p className="lede">{t.linkBefore}{hint && <> (<strong>{hint}</strong>)</>}. {t.linkAfter}</p>
        <LoginForm t={t} lang={lang} phoneProof={proof} />
      </div>
    );
  }

  if (step === "closed") {
    return (
      <div className="stack auth-step" data-testid="phone-closed">
        <h1 className="wz-q">{t.inviteOnlyTitle}</h1>
        <p className="lede">{t.noAccountForPhone} {t.inviteOnlyText}</p>
        <a className="btn primary block" href={`${SITE_URL}/#lista`}>{t.joinWaitlist}</a>
        <Link className="btn block" href={`/login?via=email${and}`}>{t.useEmailInstead}</Link>
      </div>
    );
  }

  if (step === "code") {
    return (
      <div className="stack auth-step" key="code" data-testid="phone-code">
        {top(28, <button type="button" className="wz-back" onClick={() => { setError(null); setStep("phone"); }}>← {t.back}</button>)}
        <h1 className="wz-q">{t.codeTitle}</h1>
        <p className="lede">{t.codeSentTo} <strong className="nowrap">{pretty(phone.replace(/^\+1/, ""))}</strong></p>
        <div className="otp">
          {/* One real field over six drawn boxes: the phone's "code from Messages" suggestion and a
              paste both fill a single field, and a screen reader hears one labelled input. */}
          <input
            ref={codeBox} id="otp" className="otp-input" aria-label={t.codeLabel} aria-describedby={error !== null ? "otp-error" : undefined}
            type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} enterKeyHint="done"
            value={code} readOnly={busy} aria-invalid={error !== null || undefined}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, 6);
              setCode(v);
              if (v) setError(null);
              // Six digits check themselves: there is no button to find.
              if (v.length === 6 && !busy) void check(v);
            }}
          />
          <div className={`otp-boxes${shakes ? " shake" : ""}`} key={shakes} aria-hidden="true" data-testid="otp-boxes">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span key={i} className={`otp-box${i === Math.min(code.length, 5) ? " at" : ""}${code[i] ? " full" : ""}`}>{code[i] ?? ""}</span>
            ))}
          </div>
        </div>
        <div id="otp-error">{note}</div>
        {busy && <p className="muted small" role="status" style={{ textAlign: "center" }}>{t.checkingCode}</p>}
        {resent && !error && <p className="note" role="status">{t.resent}</p>}
        <div className="otp-more">
          <button type="button" className="btn ghost" onClick={() => send(true)} disabled={busy || left > 0} data-testid="resend">
            {left > 0 ? `${t.resendIn} ${left} s` : t.resend}
          </button>
          <button type="button" className="btn ghost" onClick={() => { setError(null); setStep("phone"); }} data-testid="change-number">{t.changeNumber}</button>
        </div>
      </div>
    );
  }

  return (
    <form className="stack auth-step" key="phone" noValidate data-testid="phone-form" onSubmit={(e) => { e.preventDefault(); if (digits.length === 10 && !busy) void send(false); }}>
      {top(14, <Link className="wz-back" href={doorHref}>← {t.back}</Link>)}
      <h1 className="wz-q">{t.phoneTitle}</h1>
      <p className="lede">{t.phoneHelp}</p>
      <div className="field">
        <label htmlFor="login-phone">{t.phoneLabel}</label>
        <div className="tel">
          <span className="tel-cc" aria-hidden="true">🇺🇸 +1</span>
          <input id="login-phone" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="(201) 555-0123" maxLength={18}
            value={pretty(digits)} onChange={(e) => { setError(null); setDigits(tenDigits(e.target.value)); }} autoFocus />
        </div>
      </div>
      {note}
      {(error === "sms_setup" || error === "demo") && <Link className="btn block" href={`/login?via=email${and}`}>{t.useEmailInstead}</Link>}
      <button className="btn primary block" disabled={busy || digits.length !== 10} aria-busy={busy || undefined}>{busy ? t.sendingCode : t.sendCode}</button>
    </form>
  );
}
