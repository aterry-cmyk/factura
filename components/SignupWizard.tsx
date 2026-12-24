"use client";

import Link from "next/link";
import { useState } from "react";
import { PasswordField } from "@/components/AuthForms";
import { authText, errorText } from "@/lib/auth-text";
import { PLANS, SIGNUP_PLANS, TRIAL_DAYS, type SignupPlan } from "@/lib/plans";
import type { Lang } from "@/lib/types";

// Sign-up, one question per screen: language first (everything after follows it), then name,
// birthday (optional), business, cell, email and password, the plan and WhatsApp. Someone joining a
// team skips the business and the plan. Nothing is saved until the last step.
//
// Someone who came in with their phone (a texted code, components/PhoneSignIn.tsx) already picked a
// language at the door and proved their cell, and has no password to choose: they get only the
// name, birthday, business, plan and WhatsApp, and the sign-up is finished with their proof.

type Step = "lang" | "name" | "birthday" | "company" | "phone" | "account" | "plan" | "whatsapp";

const PERKS: Record<SignupPlan, { es: string[]; en: string[] }> = {
  invoicing: { es: ["Facturas y estimados sin límite", "Cobros en línea y recordatorios", "1 usuario"], en: ["Unlimited invoices and estimates", "Online payments and reminders", "1 user"] },
  crm: { es: ["Todo lo de Invoicing", "Proyectos, órdenes de cambio y gastos", "Hasta 10 usuarios"], en: ["Everything in Invoicing", "Projects, change orders and costs", "Up to 10 users"] },
};

export function SignupWizard({
  initialLang, invite, invitedEmail, team, phone, doorHref,
}: {
  initialLang: Lang; invite?: string; invitedEmail?: string; team?: string;
  /** A phone sign-up: the server's proof that he holds the number, and where to prove it again if it runs out. */
  phone?: { proof: string; again: string };
  /** The front door he came from, for "Back" on the first question. */
  doorHref?: string;
}) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const t = authText(lang);
  const es = lang === "es";
  const steps: Step[] = phone
    ? ["name", "birthday", "company", "plan", "whatsapp"]
    : team ? ["lang", "name", "birthday", "phone", "account", "whatsapp"] : ["lang", "name", "birthday", "company", "phone", "account", "plan", "whatsapp"];
  // The phone and the code were his first two screens: the count and the bar carry on from them.
  const before = phone ? 2 : 0;
  const [at, setAt] = useState(0);
  const [v, setV] = useState({ name: "", birthday: "", company: "", phone: "", email: invitedEmail ?? "", password: "", plan: "invoicing" as SignupPlan, whatsapp: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const step = steps[at];
  const set = (k: keyof typeof v, val: string | boolean) => setV((o) => ({ ...o, [k]: val }));
  const next = () => {
    setError(null);
    setAt((n) => Math.min(steps.length - 1, n + 1));
  };
  const back = () => {
    setError(null);
    setAt((n) => Math.max(0, n - 1));
  };

  // Which step an error from the server belongs to, so the person lands where they can fix it.
  const stepFor: Record<string, Step> = {
    name_missing: "name", birthday_invalid: "birthday", company_missing: "company", phone_invalid: "phone",
    invalid_email: "account", email_taken: "account", password_short: "account", password_weak: "account", password_long: "account", plan_invalid: "plan",
  };

  async function finish(whatsapp: boolean) {
    setBusy(true);
    setError(null);
    // Someone joining a team picks no plan: the business already has one.
    const profile = { birthday: v.birthday || null, phone: v.phone, company: v.company, ...(team ? {} : { plan: v.plan }), whatsapp };
    // With a proven phone there is no email or password to send: the proof stands in for them.
    const body = phone ? { name: v.name, email: "", lang, profile, phoneProof: phone.proof } : { name: v.name, email: v.email, password: v.password, invite, lang, profile };
    const res = await fetch("/api/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (res?.ok) {
      window.location.href = "/welcome";
      return;
    }
    const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "" : "";
    setBusy(false);
    setError(code);
    const back = stepFor[code];
    if (back) setAt(steps.indexOf(back));
  }

  const phoneOk = v.phone.replace(/\D/g, "").length === 10 || (v.phone.replace(/\D/g, "").length === 11 && v.phone.replace(/\D/g, "").startsWith("1"));
  const canNext: Record<Step, boolean> = {
    lang: true,
    name: v.name.trim().length > 1,
    birthday: true,
    company: v.company.trim().length > 0,
    phone: phoneOk,
    account: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email) && v.password.length >= 8,
    plan: true,
    whatsapp: true,
  };
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    if (canNext[step]) next();
  };

  const head = (q: string, help?: string) => (
    <>
      <h1 className="wz-q">{q}</h1>
      {help && <p className="lede">{help}</p>}
    </>
  );

  return (
    <div className="wz" data-testid="signup-wizard" data-step={step}>
      <div className="wz-top">
        {at > 0 ? <button type="button" className="wz-back" onClick={back}>← {es ? "Atrás" : "Back"}</button>
          : doorHref ? <Link className="wz-back" href={doorHref}>← {es ? "Atrás" : "Back"}</Link> : <span />}
        <span className="muted small">{before + at + 1} / {before + steps.length}</span>
      </div>
      <div className="wz-bar" aria-hidden="true"><i style={{ width: `${((before + at + 1) / (before + steps.length)) * 100}%` }} /></div>
      {team && <p className="note">{es ? "Te unes al equipo de" : "You're joining the team at"} <strong>{team}</strong></p>}

      {step === "lang" && (
        <div className="stack auth-step">
          {head("¿En qué idioma? · Which language?")}
          {([["es", "🇲🇽", "Español"], ["en", "🇺🇸", "English"]] as const).map(([l, flag, label]) => (
            <button key={l} type="button" className="wz-opt" aria-pressed={lang === l} onClick={() => { setLang(l); next(); }} data-testid={`lang-${l}`}>
              <span className="wz-flag" aria-hidden="true">{flag}</span><b>{label}</b>
            </button>
          ))}
        </div>
      )}

      {step !== "lang" && step !== "plan" && step !== "whatsapp" && (
        // A new form for each question, so each one slides in and its field takes the cursor.
        <form className="stack auth-step" key={step} onSubmit={go} noValidate>
          {step === "name" && (
            <>
              {head(es ? "¿Cómo te llamas?" : "What's your name?", es ? "Así te saluda Loro." : "So Loro can greet you.")}
              <div className="field"><label htmlFor="wz-name">{t.yourName}</label>
                <input id="wz-name" autoComplete="name" value={v.name} onChange={(e) => set("name", e.target.value)} placeholder={t.namePlaceholder} maxLength={120} autoFocus /></div>
            </>
          )}
          {step === "birthday" && (
            <>
              {head(es ? "¿Cuándo es tu cumpleaños?" : "When's your birthday?", es ? "Loro te felicita ese día. Si prefieres, sáltalo." : "Loro wishes you a happy birthday. Skip it if you'd rather.")}
              <div className="field"><label htmlFor="wz-bday">{es ? "Fecha" : "Date"}</label>
                <input id="wz-bday" type="date" value={v.birthday} onChange={(e) => set("birthday", e.target.value)} max="2010-12-31" min="1900-01-01" /></div>
            </>
          )}
          {step === "company" && (
            <>
              {head(es ? "¿Cómo se llama tu negocio?" : "What's your business called?", es ? "Sale en tus facturas." : "It goes on your invoices.")}
              <div className="field"><label htmlFor="wz-company">{es ? "Negocio" : "Business"}</label>
                <input id="wz-company" autoComplete="organization" value={v.company} onChange={(e) => set("company", e.target.value)} placeholder={es ? "Pintura Hernández LLC" : "Smith Painting LLC"} maxLength={120} autoFocus /></div>
            </>
          )}
          {step === "phone" && (
            <>
              {head(es ? "Tu número de celular" : "Your cell number", es ? "Para que tus clientes y Loro te encuentren." : "So your clients and Loro can reach you.")}
              <div className="field"><label htmlFor="wz-phone">{es ? "Celular" : "Cell"}</label>
                <input id="wz-phone" type="tel" inputMode="tel" autoComplete="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} placeholder="(703) 555-0123" maxLength={20} autoFocus /></div>
            </>
          )}
          {step === "account" && (
            <>
              {head(es ? "Tu email y una contraseña" : "Your email and a password", es ? "Con esto entras a Loro." : "This is how you sign in.")}
              <div className="field"><label htmlFor="wz-email">{t.email}</label>
                <input id="wz-email" type="email" inputMode="email" autoComplete="email" value={v.email} onChange={(e) => set("email", e.target.value)} readOnly={Boolean(invitedEmail)} autoFocus={!invitedEmail} /></div>
              <PasswordField id="wz-password" label={t.password} value={v.password} onChange={(x) => set("password", x)} t={t} autoComplete="new-password" hint={t.passwordHint} />
            </>
          )}
          {error !== null && <p className="note bad" role="alert">{errorText(t, error || undefined)}</p>}
          <button className="btn primary block" disabled={!canNext[step]}>{step === "birthday" && !v.birthday ? (es ? "Saltar" : "Skip") : es ? "Siguiente" : "Next"}</button>
        </form>
      )}

      {step === "plan" && (
        <div className="stack auth-step">
          {head(es ? "Escoge tu plan" : "Choose your plan", es ? `Los dos empiezan con ${TRIAL_DAYS} días gratis. Puedes cambiarlo cuando quieras.` : `Both start with ${TRIAL_DAYS} free days. You can change it any time.`)}
          {SIGNUP_PLANS.map((p) => {
            const dollars = PLANS[p].priceCents / 100;
            return (
              <button key={p} type="button" className="wz-opt wz-plan" aria-pressed={v.plan === p} onClick={() => set("plan", p)} data-testid={`plan-${p}`}>
                <span className="wz-plan-top">
                  <b>{PLANS[p].name[lang]}</b>
                  {p === "invoicing" && <span className="wz-tag">{es ? "Más popular" : "Most popular"}</span>}
                </span>
                <span className="wz-trial" data-testid={`plan-${p}-price`}>
                  {es ? `${TRIAL_DAYS} días gratis, luego $${dollars} al mes` : `${TRIAL_DAYS} days free, then $${dollars} a month`}
                </span>
                <ul>{PERKS[p][lang].map((x) => <li key={x}>{x}</li>)}</ul>
              </button>
            );
          })}
          <p className="muted small" style={{ margin: 0 }} data-testid="plan-note">
            {es
              ? "Sin tarjeta. Al terminar la prueba, el equipo de Loro activa tu plan; el pago con tarjeta todavía no está en la app."
              : "No card needed. When the trial ends, the Loro team switches your plan on; card payments aren't in the app yet."}
          </p>
          <button type="button" className="btn primary block" onClick={next}>{es ? "Siguiente" : "Next"}</button>
        </div>
      )}

      {step === "whatsapp" && (
        <div className="stack wz-center auth-step">
          <span className="wz-wa" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="40" height="40" fill="#fff"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2s-1 .2-3.3-.7c-2.8-1.1-4.5-3.9-4.6-4.1-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z" /></svg>
          </span>
          {head(es ? "¿Loro por WhatsApp?" : "Loro on WhatsApp?", es ? "Mándale una nota de voz a Loro y te devuelve la factura lista. Nada le llega a tu cliente sin que digas «Enviar». Lo conectas después en Ajustes." : "Send Loro a voice note and get the invoice back, ready. Nothing reaches your client until you say \"Send\". You connect it afterwards in Settings.")}
          {error !== null && <p className="note bad" role="alert">{errorText(t, error || undefined)}</p>}
          {phone && (error === "proof_expired" || error === "phone_taken") && <Link className="btn block" href={phone.again}>{t.confirmPhoneAgain}</Link>}
          <button type="button" className="btn primary block" onClick={() => finish(true)} disabled={busy} aria-busy={busy || undefined} data-testid="wz-whatsapp-yes">{busy ? t.creating : es ? "Sí, quiero Loro en WhatsApp" : "Yes, I want Loro on WhatsApp"}</button>
          <button type="button" className="btn block" onClick={() => finish(false)} disabled={busy} data-testid="wz-whatsapp-no">{es ? "Ahora no" : "Not now"}</button>
          <p className="door-legal" data-testid="signup-legal">
            {t.legalCreate} <Link href={es ? "/terms" : "/terms?lang=en"} target="_blank">{t.legalTerms}</Link> {t.legalAnd} <Link href={es ? "/privacy" : "/privacy?lang=en"} target="_blank">{t.legalLink}</Link>.
          </p>
        </div>
      )}
    </div>
  );
}
