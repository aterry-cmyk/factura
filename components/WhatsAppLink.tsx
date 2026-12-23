"use client";

import { useEffect, useRef, useState } from "react";
import type { Lang } from "@/lib/types";
import { displayPhone } from "@/lib/validate";

const L = (lang: Lang, es: string, en: string) => (lang === "es" ? es : en);

type Linked = { phone: string; linkedAt: string } | null;

/**
 * Settings → WhatsApp: he taps Connect, WhatsApp opens with a one-time code written to Loro's
 * number, he sends it, and this card turns green. The number it came from is his.
 */
export function WhatsAppLink({ lang, ready, linked: initial }: { lang: Lang; ready: boolean; linked: Linked }) {
  const [linked, setLinked] = useState<Linked>(initial);
  const [pending, setPending] = useState<{ code: string; open: string; sms: string; number: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  async function connect() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/whatsapp/link", { method: "POST" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError(L(lang, "No se pudo empezar. Inténtalo otra vez.", "Couldn't start. Try again."));
    const json = (await res.json()) as { code: string; open: string; sms?: string; number: string; minutes: number };
    setPending({ ...json, sms: json.sms ?? "" });
    const until = Date.now() + json.minutes * 60_000;
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(async () => {
      if (Date.now() > until) {
        if (timer.current) clearInterval(timer.current);
        setPending(null);
        return setError(L(lang, "El código venció. Toca Conectar otra vez.", "The code expired. Tap Connect again."));
      }
      const r = await fetch("/api/whatsapp/link").catch(() => null);
      const s = r?.ok ? ((await r.json()) as { linked: Linked }) : null;
      if (s?.linked) {
        if (timer.current) clearInterval(timer.current);
        setPending(null);
        setLinked(s.linked);
      }
    }, 3000);
  }

  async function disconnect() {
    if (!confirm(L(lang, "¿Desconectar este WhatsApp de Loro?", "Disconnect this WhatsApp from Loro?"))) return;
    setBusy(true);
    await fetch("/api/whatsapp/link", { method: "DELETE" }).catch(() => null);
    setBusy(false);
    setLinked(null);
  }

  return (
    <section className="card stack" id="whatsapp" data-testid="whatsapp-card">
      <div>
        <h3 style={{ margin: 0 }}>{L(lang, "WhatsApp y mensajes de texto", "WhatsApp and text messages")}</h3>
        <p className="muted small" style={{ margin: "4px 0 0" }}>
          {L(lang, "Haz facturas y estimados escribiéndole a Loro o mandándole una nota de voz, por WhatsApp o por mensaje de texto. Nada se le envía al cliente hasta que tú digas Enviar.", "Make invoices and estimates by writing to Loro or sending a voice note, on WhatsApp or by text message. Nothing goes to a client until you say Send.")}
        </p>
      </div>
      {linked ? (
        <div className="row">
          <p className="grow" style={{ margin: 0 }} data-testid="whatsapp-linked">
            ✅ {L(lang, "Conectado", "Connected")}: <strong>{displayPhone(linked.phone)}</strong>
          </p>
          <button className="btn small" onClick={disconnect} disabled={busy} aria-busy={busy || undefined}>{L(lang, "Desconectar", "Disconnect")}</button>
        </div>
      ) : !ready ? (
        <p className="note warn" style={{ margin: 0 }}>{L(lang, "WhatsApp y los mensajes de texto todavía no están activados en Loro.", "WhatsApp and text messages aren't turned on in Loro yet.")}</p>
      ) : pending ? (
        <div className="stack" data-testid="whatsapp-pending">
          <p style={{ margin: 0 }}>
            {pending.open
              ? L(lang, "Toca el botón: se abre WhatsApp con este código ya escrito para Loro. Solo dale Enviar.", "Tap the button: WhatsApp opens with this code already written to Loro. Just hit Send.")
              : L(lang, "Toca el botón: se abren tus mensajes con este código ya escrito para Loro. Solo dale Enviar.", "Tap the button: your messages open with this code already written to Loro. Just hit Send.")}
          </p>
          <p style={{ margin: 0, fontFamily: "monospace", fontSize: 18 }} data-testid="whatsapp-code">{pending.code}</p>
          {pending.open && <a className="btn primary" href={pending.open} target="_blank" rel="noreferrer">{L(lang, "Abrir WhatsApp", "Open WhatsApp")}</a>}
          {pending.sms && (
            <a className={`btn${pending.open ? "" : " primary"}`} href={pending.sms} data-testid="sms-open">
              {pending.open ? L(lang, "O mándalo por mensaje de texto", "Or send it by text message") : L(lang, "Abrir mensajes", "Open messages")}
            </a>
          )}
          <p className="muted small" style={{ margin: 0 }} aria-busy="true">
            {L(lang, `Esperando tu mensaje… (o mándale el código a ${displayPhone(pending.number)})`, `Waiting for your message… (or send the code to ${displayPhone(pending.number)})`)}
          </p>
        </div>
      ) : (
        <button className="btn primary" onClick={connect} disabled={busy} aria-busy={busy || undefined} data-testid="whatsapp-connect">
          {L(lang, "Conectar mi teléfono", "Connect my phone")}
        </button>
      )}
      {error && <p className="note bad" role="status" style={{ margin: 0 }}>{error}</p>}
    </section>
  );
}
