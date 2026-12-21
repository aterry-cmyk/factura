"use client";

import { useState } from "react";
import { dict } from "@/lib/i18n";
import type { Doc, Lang } from "@/lib/types";
import { blockMessage } from "@/lib/plans";

type Doc4Actions = Pick<Doc, "id" | "kind" | "status" | "customer" | "publicToken">;

export function DocActions({
  doc,
  lang,
  emailReady,
  smsReady,
  publicLink,
  whatsappShare = "",
  whatsappLoro = false,
}: {
  doc: Doc4Actions;
  lang: Lang;
  emailReady: boolean;
  smsReady: boolean;
  publicLink: string;
  /** wa.me link that opens his own WhatsApp with the message written to this client ("" = no phone). */
  whatsappShare?: string;
  /** Loro's number can send it: the client agreed and the template is approved. */
  whatsappLoro?: boolean;
}) {
  const t = dict(lang);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "bad"; text: string } | null>(null);

  async function post(url: string, body?: unknown): Promise<Response | null> {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
  }

  const [shared, setShared] = useState(false);

  async function send(channel: "email" | "sms" | "whatsapp") {
    setBusy(channel);
    setMessage(null);
    const res = await post(`/api/documents/${doc.id}/send`, { channel });
    setBusy(null);
    if (res?.ok) {
      setMessage({ kind: "ok", text: `${t.sent} ✓` });
      setTimeout(() => window.location.reload(), 900);
      return;
    }
    const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : "";
    const text =
      code === "demo" ? (lang === "es"
        ? `Esto es una demo: no se envió nada. En Loro, ${doc.customer.name || "tu cliente"} lo recibe ${channel === "email" ? "por correo" : channel === "whatsapp" ? "por WhatsApp" : "por mensaje de texto"} al instante, con el enlace para pagar.`
        : `This is a demo, so nothing was sent. In Loro, ${doc.customer.name || "your client"} gets it ${channel === "email" ? "by email" : channel === "whatsapp" ? "on WhatsApp" : "by text"} right away, with the link to pay.`)
      : code === "no_consent" ? (lang === "es" ? "Este cliente no ha aceptado mensajes por WhatsApp. Márcalo en su ficha de cliente." : "This client hasn't agreed to WhatsApp messages. Tick it on their client page.")
      : code === "setup" ? (channel === "email" ? t.emailSetup : channel === "whatsapp" ? (lang === "es" ? "WhatsApp todavía no está listo para enviar a clientes." : "WhatsApp isn't ready to message clients yet.") : t.smsSetup)
      : code === "no_recipient" ? (channel === "email" ? t.noEmail : t.noPhone)
      : lang === "es" ? "No se pudo enviar. El detalle quedó en el historial." : "It couldn't be sent. The details are in the history.";
    setMessage({ kind: code === "setup" || code === "no_recipient" || code === "demo" ? "warn" : "bad", text });
  }

  async function copyLink() {
    if (busy !== null) return;
    setBusy("copy");
    // Sharing the link means it's out: a draft becomes "sent" so the customer's page opens.
    const sent = doc.status === "draft" ? await post(`/api/documents/${doc.id}/status`, { status: "sent" }) : null;
    try {
      await navigator.clipboard.writeText(publicLink);
      setMessage({ kind: "ok", text: `${t.copied}: ${publicLink}` });
    } catch {
      setMessage({ kind: "warn", text: publicLink });
    }
    setBusy(null);
    if (sent?.ok) setTimeout(() => window.location.reload(), 1200);
  }

  async function status(next: string, via?: "whatsapp") {
    setBusy(next);
    const res = await post(`/api/documents/${doc.id}/status`, { status: next, via });
    if (res?.ok) window.location.reload();
    else {
      setBusy(null);
      const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
      setMessage({ kind: "bad", text: blockMessage(code, lang) ?? t.errorGeneric });
    }
  }

  async function convert() {
    setBusy("convert");
    const res = await post(`/api/documents/${doc.id}/convert`);
    if (res?.ok) {
      const { id } = (await res.json()) as { id: string };
      window.location.href = `/documents/${id}`;
    } else {
      setBusy(null);
      setMessage({ kind: "bad", text: t.errorGeneric });
    }
  }

  const open = doc.status === "draft" || doc.status === "sent" || doc.status === "accepted";

  return (
    <div className="stack">
      {open && (
        <section className="card stack">
          <h2>{t.readyToSend}</h2>
          <div className="row">
            <button className="btn primary grow" onClick={() => send("email")} disabled={busy !== null} aria-busy={busy === "email" || undefined} data-testid="send-email">
              {busy === "email" ? t.sending : t.sendEmail}
            </button>
            <button className="btn primary grow" onClick={() => send("sms")} disabled={busy !== null} aria-busy={busy === "sms" || undefined} data-testid="send-sms">
              {busy === "sms" ? t.sending : t.sendSms}
            </button>
          </div>
          {(whatsappShare || whatsappLoro) && (
            <div className="row">
              {whatsappLoro && (
                <button className="btn primary grow" onClick={() => send("whatsapp")} disabled={busy !== null} aria-busy={busy === "whatsapp" || undefined} data-testid="send-whatsapp">
                  {busy === "whatsapp" ? t.sending : lang === "es" ? "Enviar por WhatsApp" : "Send on WhatsApp"}
                </button>
              )}
              {whatsappShare && (
                <a className="btn grow" href={whatsappShare} target="_blank" rel="noreferrer" onClick={() => setShared(true)} data-testid="share-whatsapp">
                  {lang === "es" ? "Enviar desde mi WhatsApp" : "Send from my WhatsApp"}
                </a>
              )}
            </div>
          )}
          {shared && doc.status === "draft" && (
            <div className="row note" data-testid="shared-confirm">
              <span className="grow">{lang === "es" ? "¿Ya se la mandaste?" : "Did you send it?"}</span>
              <button className="btn small primary" onClick={() => status("sent", "whatsapp")} disabled={busy !== null} data-testid="shared-mark-sent">{lang === "es" ? "Sí, marcar como enviada" : "Yes, mark it sent"}</button>
            </div>
          )}
          {(!emailReady || !smsReady) && (
            <p className="muted small" style={{ margin: 0 }}>
              {t.setupNeeded}: {[!emailReady && "Email", !smsReady && "SMS"].filter(Boolean).join(", ")}
            </p>
          )}
          <div className="row">
            <button className="btn grow" onClick={copyLink}>{t.copyLink}</button>
            <a className="btn grow" href={`/api/documents/${doc.id}/pdf`} target="_blank" rel="noreferrer">{t.downloadPdf}</a>
          </div>
          {doc.status !== "draft" && (
            <a className="btn small ghost" href={publicLink} target="_blank" rel="noreferrer" data-testid="public-link">
              {lang === "es" ? "Ver como lo ve tu cliente ↗" : "See it as your customer does ↗"}
            </a>
          )}
          {message && <p className={`note ${message.kind === "ok" ? "" : message.kind}`} role="status" style={{ wordBreak: "break-all" }}>{message.text}</p>}
        </section>
      )}
      <section className="row">
        {doc.status === "draft" && <a className="btn" href={`/?edit=${doc.id}`}>{t.edit}</a>}
        {doc.kind === "invoice" && (doc.status === "sent" || doc.status === "draft") && (
          <button className="btn primary" onClick={() => status("paid")} disabled={busy !== null}>{t.markPaid}</button>
        )}
        {doc.kind === "invoice" && doc.status === "paid" && (
          <button className="btn" onClick={() => status("sent")} disabled={busy !== null}>{t.markUnpaid}</button>
        )}
        {doc.kind === "estimate" && doc.status !== "void" && (
          <button className="btn primary" onClick={convert} disabled={busy !== null}>{t.toInvoice}</button>
        )}
        {doc.kind === "estimate" && (doc.status === "sent" || doc.status === "draft") && (
          <button className="btn" onClick={() => status("accepted")} disabled={busy !== null}>{t.markAccepted}</button>
        )}
        {doc.status !== "void" && doc.status !== "paid" && (
          <button className="btn danger" onClick={() => { if (confirm(t.voidDoc + "?")) status("void"); }} disabled={busy !== null}>{t.voidDoc}</button>
        )}
        {!open && <a className="btn" href={`/api/documents/${doc.id}/pdf`} target="_blank" rel="noreferrer">{t.downloadPdf}</a>}
      </section>
      {!open && message && <p className={`note ${message.kind}`}>{message.text}</p>}
    </div>
  );
}
