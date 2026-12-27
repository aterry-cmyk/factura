"use client";

import { useEffect, useState } from "react";
import { dict } from "@/lib/i18n";
import type { Doc, Lang, SendChannel } from "@/lib/types";
import { blockMessage } from "@/lib/plans";
import { followUpReason, type FollowUpState } from "@/lib/reminders";
import { firstSlot, MAX_AHEAD_DAYS, scheduleProblem, scheduleWords } from "@/lib/send-later";

/** What was about to happen when the client turned out to have no phone or email for it. */
type Pending = { type: "send"; channel: SendChannel } | { type: "schedule"; at: string; channel: SendChannel };

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** Every quarter-hour of a day, "08:15". */
const QUARTERS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);

type Doc4Actions = Pick<Doc, "id" | "kind" | "status" | "customer" | "publicToken">;

export function DocActions({
  doc,
  lang,
  emailReady,
  smsReady,
  publicLink,
  whatsappShare = "",
  whatsappLoro = false,
  scheduled = null,
  followUps = null,
  edited = false,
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
  /** Waiting to be sent later: when (an instant) and how. */
  scheduled?: { at: string; channel: SendChannel } | null;
  /** Loro's automatic follow-ups for this document; null hides the block. */
  followUps?: FollowUpState | null;
  /** He just saved changes to a document that was already sent. */
  edited?: boolean;
}) {
  const t = dict(lang);
  const es = lang === "es";
  const fem = doc.kind === "invoice";
  const [busy, setBusy] = useState<string | null>(null);
  // The client's contact as it stands now: it changes here when he fills it in to send.
  const [customer, setCustomer] = useState(doc.customer);
  const [pending, setPending] = useState<Pending | null>(null);
  const [contact, setContact] = useState({ phone: "", email: "" });
  const [contactError, setContactError] = useState("");
  const [later, setLater] = useState<{ day: string; time: string; channel: SendChannel } | null>(null);
  const [laterError, setLaterError] = useState("");
  const [justEdited, setJustEdited] = useState(edited && doc.status === "sent");
  // The switch moves at once; the line under it follows when the page comes back.
  const [followOn, setFollowOn] = useState(followUps?.on ?? false);
  // Said in his own time zone, so only once the page is in the browser.
  const [scheduledText, setScheduledText] = useState("");
  useEffect(() => {
    setScheduledText(scheduled ? scheduleWords(new Date(scheduled.at), scheduled.channel, lang) : "");
  }, [scheduled, lang]);
  // The address keeps "?edited=1" only until he has seen it.
  useEffect(() => {
    if (edited) window.history.replaceState(null, "", window.location.pathname);
  }, [edited]);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "bad"; text: string } | null>(null);

  async function post(url: string, body?: unknown): Promise<Response | null> {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
  }

  const [shared, setShared] = useState(false);

  const lacks = (channel: SendChannel, c = customer) => (channel === "email" ? !c.email : !c.phone);
  const demoText = (channel: SendChannel) => es
    ? `Esto es una demo: no se envió nada. En Loro, ${customer.name || "tu cliente"} lo recibe ${channel === "email" ? "por correo" : channel === "whatsapp" ? "por WhatsApp" : "por mensaje de texto"}, con el enlace para pagar.`
    : `This is a demo, so nothing was sent. In Loro, ${customer.name || "your client"} gets it ${channel === "email" ? "by email" : channel === "whatsapp" ? "on WhatsApp" : "by text"}, with the link to pay.`;
  const notYet = es ? "Todavía no está disponible." : "Not available yet.";

  /** Asks where to send it instead of failing: what was pressed goes ahead once he answers. */
  function askContact(next: Pending) {
    setPending(next);
    setContact({ phone: customer.phone.replace(/^\+1/, ""), email: customer.email });
    setContactError("");
  }

  async function saveContact() {
    if (!pending) return;
    const phone = contact.phone.trim();
    const email = contact.email.trim();
    if (!phone && !email) return setContactError(es ? "Pon un celular o un correo." : "Add a cell number or an email.");
    setBusy("contact");
    setContactError("");
    const res = await fetch(`/api/documents/${doc.id}/customer`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, email }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : "";
      return setContactError(
        code === "phone_invalid" ? (es ? "Pon un celular de 10 dígitos." : "Use a 10-digit cell number.")
        : code === "invalid_email" ? (es ? "Ese correo no se ve bien." : "That email doesn't look right.")
        : res?.status === 404 ? notYet
        : t.errorGeneric);
    }
    const saved = ((await res.json()) as { customer: Doc["customer"] }).customer;
    setCustomer(saved);
    const next = pending;
    setPending(null);
    // He may have filled in the other one: tell him which way is still missing.
    if (lacks(next.channel, saved)) return setMessage({ kind: "warn", text: next.channel === "email" ? t.noEmail : t.noPhone });
    if (next.type === "send") await send(next.channel, saved);
    else await schedule(next.at, next.channel, saved);
  }

  function openLater() {
    // Changing a schedule starts from the time it has; a new one from the next quarter-hour.
    const was = scheduled ? new Date(scheduled.at) : null;
    const first = was && was.getTime() > Date.now() ? new Date(Math.round(was.getTime() / 900_000) * 900_000) : firstSlot(new Date());
    const ways: SendChannel[] = [...(customer.phone || !customer.email ? (["sms"] as const) : []), "email", ...(whatsappLoro ? (["whatsapp"] as const) : [])];
    setLater({ day: localDay(first), time: localTime(first), channel: scheduled?.channel ?? (customer.email && !customer.phone ? "email" : ways[0]) });
    setLaterError("");
  }

  async function schedule(at: string, channel: SendChannel, c = customer) {
    if (lacks(channel, c)) return askContact({ type: "schedule", at, channel });
    setBusy("later");
    setLaterError("");
    const res = await post(`/api/documents/${doc.id}/schedule`, { at, channel });
    setBusy(null);
    if (res?.ok) return window.location.reload();
    const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : "";
    if (code === "no_recipient") return askContact({ type: "schedule", at, channel });
    const text =
      code === "demo" ? demoText(channel)
      : code === "bad_time" ? (es ? "Escoge una hora que sea al menos en 5 minutos y antes de 60 días." : "Pick a time at least 5 minutes from now and within 60 days.")
      : code === "no_consent" ? (es ? "Este cliente no ha aceptado mensajes por WhatsApp. Márcalo en su ficha de cliente." : "This client hasn't agreed to WhatsApp messages. Tick it on their client page.")
      : code === "setup" ? (channel === "email" ? t.emailSetup : channel === "whatsapp" ? (es ? "WhatsApp todavía no está listo para enviar a clientes." : "WhatsApp isn't ready to message clients yet.") : t.smsSetup)
      : code === "closed" ? (es ? "Esta ya está pagada o anulada." : "This one is already paid or void.")
      : res?.status === 404 ? notYet
      : t.errorGeneric;
    if (later) setLaterError(text);
    else setMessage({ kind: "warn", text });
  }

  function confirmLater() {
    if (!later) return;
    const at = new Date(`${later.day}T${later.time}:00`);
    if (scheduleProblem(at, new Date())) return setLaterError(es ? "Escoge una hora que sea al menos en 5 minutos y antes de 60 días." : "Pick a time at least 5 minutes from now and within 60 days.");
    void schedule(at.toISOString(), later.channel);
  }

  async function cancelLater() {
    setBusy("unschedule");
    const res = await fetch(`/api/documents/${doc.id}/schedule`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) return window.location.reload();
    setBusy(null);
    setMessage({ kind: "bad", text: t.errorGeneric });
  }

  async function setFollow(on: boolean) {
    setFollowOn(on);
    setBusy("follow");
    const res = await fetch(`/api/documents/${doc.id}/follow-ups`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ on }),
    }).catch(() => null);
    if (res?.ok) return window.location.reload();
    setFollowOn(!on);
    setBusy(null);
    setMessage({ kind: "bad", text: res?.status === 404 ? notYet : t.errorGeneric });
  }

  async function send(channel: SendChannel, c = customer) {
    // No phone or email for this way: ask for it, then send.
    if (lacks(channel, c)) return askContact({ type: "send", channel });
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
        ? `Esto es una demo: no se envió nada. En Loro, ${customer.name || "tu cliente"} lo recibe ${channel === "email" ? "por correo" : channel === "whatsapp" ? "por WhatsApp" : "por mensaje de texto"} al instante, con el enlace para pagar.`
        : `This is a demo, so nothing was sent. In Loro, ${customer.name || "your client"} gets it ${channel === "email" ? "by email" : channel === "whatsapp" ? "on WhatsApp" : "by text"} right away, with the link to pay.`)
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
          {justEdited && (
            <div className="note split" data-testid="edited-note">
              <span className="grow">{es ? (fem ? "Guardada. ¿Se la mandas otra vez?" : "Guardado. ¿Se lo mandas otra vez?") : "Saved. Send it again?"}</span>
              <button className="btn small ghost" onClick={() => setJustEdited(false)} data-testid="edited-not-now">{es ? "Ahora no" : "Not now"}</button>
            </div>
          )}
          <h2>{justEdited ? (es ? "Enviar de nuevo" : "Send again") : t.readyToSend}</h2>
          {scheduled && (
            <div className="note split" data-testid="scheduled-note">
              <span className="grow">{es ? "Programada" : "Scheduled"}: {scheduledText}</span>
              <button className="btn small" onClick={openLater} disabled={busy !== null} data-testid="schedule-change">{es ? "Cambiar" : "Change"}</button>
              <button className="btn small ghost" onClick={cancelLater} disabled={busy !== null} aria-busy={busy === "unschedule" || undefined} data-testid="schedule-cancel">{es ? "Cancelar" : "Cancel"}</button>
            </div>
          )}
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
          {(doc.status === "draft" || doc.status === "sent") && !scheduled && (
            <button className="btn" onClick={openLater} disabled={busy !== null} data-testid="send-later">
              {es ? "Enviar más tarde" : "Send later"}
            </button>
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
      {followUps && doc.status === "sent" && (
        <section className="card stack" data-testid="follow-ups">
          <label className="row switch-row">
            <span className="grow"><strong>{es ? "Seguimiento automático" : "Automatic follow-up"}</strong></span>
            <input type="checkbox" role="switch" className="switch" checked={followOn} disabled={busy !== null} onChange={(e) => setFollow(e.target.checked)} data-testid="follow-ups-switch" aria-label={es ? "Seguimiento automático" : "Automatic follow-up"} />
          </label>
          <p className="muted small" style={{ margin: 0 }} data-testid="follow-ups-line">
            {!followUps.on
              ? es ? "Apagado: Loro no le escribe a este cliente." : "Off: Loro won't write to this client."
              : followUps.next
                ? es
                  ? `Loro le escribe el ${new Date(`${followUps.next.on}T00:00:00Z`).toLocaleDateString("es-US", { day: "numeric", month: "long", timeZone: "UTC" })}: ${followUpReason(followUps.next.kind, doc.kind, "es")}.`
                  : `Loro writes to them on ${new Date(`${followUps.next.on}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}: ${followUpReason(followUps.next.kind, doc.kind, "en")}.`
                : followUps.sent > 0
                  ? es ? `Loro ya le escribió ${followUps.sent === 1 ? "1 vez" : `${followUps.sent} veces`}.` : `Loro has written to them ${followUps.sent === 1 ? "once" : `${followUps.sent} times`}.`
                  : es ? "Loro le escribe si hace falta." : "Loro writes to them if needed."}
            {followUps.on && followUps.next && followUps.sent > 0 ? (es ? ` Ya le escribió ${followUps.sent === 1 ? "1 vez" : `${followUps.sent} veces`}.` : ` Written ${followUps.sent === 1 ? "once" : `${followUps.sent} times`} so far.`) : ""}
          </p>
        </section>
      )}
      {pending && (
        <div className="overlay" role="presentation">
          <section className="card dialog stack" role="dialog" aria-modal="true" aria-labelledby="contact-q" data-testid="contact-dialog">
            <h2 id="contact-q" style={{ margin: 0 }}>{es ? `¿A dónde se ${fem ? "la" : "lo"} mandamos?` : "Where should we send it?"}</h2>
            <p className="muted small" style={{ margin: 0 }}>
              {es ? `${customer.name || "Este cliente"} no tiene ${pending.channel === "email" ? "correo" : "celular"} guardado. Con uno basta.` : `${customer.name || "This client"} has no ${pending.channel === "email" ? "email" : "cell number"} saved. One is enough.`}
            </p>
            <div><label htmlFor="ct-phone">{t.customerPhone}</label><input id="ct-phone" type="tel" inputMode="tel" autoComplete="off" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} autoFocus={pending.channel !== "email"} /></div>
            <div><label htmlFor="ct-email">{t.customerEmail}</label><input id="ct-email" type="email" inputMode="email" autoComplete="off" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} autoFocus={pending.channel === "email"} /></div>
            {contactError && <p className="note bad" role="alert" style={{ margin: 0 }}>{contactError}</p>}
            <div className="row">
              <button className="btn grow" onClick={() => setPending(null)} disabled={busy !== null}>{es ? "Cancelar" : "Cancel"}</button>
              <button className="btn primary grow" onClick={saveContact} disabled={busy !== null} aria-busy={busy === "contact" || undefined} data-testid="contact-save">
                {pending.type === "send" ? (es ? "Guardar y enviar" : "Save and send") : es ? "Guardar y programar" : "Save and schedule"}
              </button>
            </div>
          </section>
        </div>
      )}
      {later && !pending && (
        <div className="overlay" role="presentation">
          <section className="card dialog stack" role="dialog" aria-modal="true" aria-labelledby="later-q" data-testid="later-dialog">
            <h2 id="later-q" style={{ margin: 0 }}>{es ? "Enviar más tarde" : "Send later"}</h2>
            <div className="row">
              <div className="grow">
                <label htmlFor="lt-day">{es ? "Día" : "Day"}</label>
                <input id="lt-day" type="date" value={later.day} min={localDay(new Date())} max={localDay(new Date(Date.now() + MAX_AHEAD_DAYS * 86_400_000))} onChange={(e) => setLater({ ...later, day: e.target.value })} />
              </div>
              <div className="grow">
                <label htmlFor="lt-time">{es ? "Hora" : "Time"}</label>
                <select id="lt-time" value={later.time} onChange={(e) => setLater({ ...later, time: e.target.value })}>
                  {QUARTERS.map((q) => (
                    <option key={q} value={q}>{new Date(2000, 0, 1, Number(q.slice(0, 2)), Number(q.slice(3))).toLocaleTimeString(es ? "es-US" : "en-US", { hour: "numeric", minute: "2-digit" })}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <span className="field-label">{es ? "¿Cómo?" : "How?"}</span>
              <div className="chips">
                <button className="chip" aria-pressed={later.channel === "sms"} onClick={() => setLater({ ...later, channel: "sms" })} data-testid="later-sms">{es ? "Mensaje de texto" : "Text"}</button>
                <button className="chip" aria-pressed={later.channel === "email"} onClick={() => setLater({ ...later, channel: "email" })} data-testid="later-email">{es ? "Correo" : "Email"}</button>
                {whatsappLoro && <button className="chip" aria-pressed={later.channel === "whatsapp"} onClick={() => setLater({ ...later, channel: "whatsapp" })}>WhatsApp</button>}
              </div>
            </div>
            <p className="muted small" style={{ margin: 0 }}>{es ? `A tu hora. Loro ${fem ? "la" : "lo"} manda solo; te aviso cuando salga.` : "In your own time zone. Loro sends it by itself and tells you when it goes out."}</p>
            {laterError && <p className="note bad" role="alert" style={{ margin: 0 }}>{laterError}</p>}
            <div className="row">
              <button className="btn grow" onClick={() => setLater(null)} disabled={busy !== null}>{es ? "Cancelar" : "Cancel"}</button>
              <button className="btn primary grow" onClick={confirmLater} disabled={busy !== null} aria-busy={busy === "later" || undefined} data-testid="later-save">{es ? "Programar" : "Schedule"}</button>
            </div>
          </section>
        </div>
      )}
      <section className="row">
        {(doc.status === "draft" || doc.status === "sent") && <a className="btn" href={`/?edit=${doc.id}`} data-testid="edit-doc">{t.edit}</a>}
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
