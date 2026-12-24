"use client";

import { useState } from "react";
import type { Lang } from "@/lib/types";

// Más → Soporte for someone signed in: tell the Loro team what happened, then see your messages and
// the team's answers under them. The apps have the same screen; all three talk to /api/support.

type Topic = "problem" | "question" | "idea";
type Status = "open" | "answered" | "closed";
export interface Ticket {
  id: string;
  number: string;
  topic: Topic;
  message: string;
  status: Status;
  reply: string;
  createdAt: string;
  answeredAt: string | null;
}

const TOPICS: [Topic, string, string][] = [["problem", "Problema", "Problem"], ["question", "Pregunta", "Question"], ["idea", "Idea", "Idea"]];
const STATUS: Record<Status, [string, string]> = { open: ["Abierto", "Open"], answered: ["Respondido", "Answered"], closed: ["Cerrado", "Closed"] };
const MAX = 2000;

function errorText(code: string, es: boolean): string {
  switch (code) {
    case "message_missing": return es ? "Escribe un poco más para que te entendamos." : "Write a little more so we understand.";
    case "message_long": return es ? "El mensaje es muy largo. Acórtalo un poco." : "That message is too long. Shorten it a little.";
    case "too_many": return es ? "Ya mandaste varios mensajes hoy. Mañana puedes mandar más." : "You've sent several messages today. You can send more tomorrow.";
    case "signed_out": return es ? "Tu sesión terminó. Entra otra vez." : "Your session ended. Sign in again.";
    default: return es ? "No se pudo enviar. Inténtalo otra vez." : "It couldn't be sent. Try again.";
  }
}

export function SupportBox({ lang, initial }: { lang: Lang; initial: Ticket[] }) {
  const es = lang === "es";
  const [topic, setTopic] = useState<Topic>("problem");
  const [message, setMessage] = useState("");
  const [tickets, setTickets] = useState<Ticket[]>(initial);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSent(false);
    // Where he came from (the page before this one) and what he is using, so the team can look at the same thing.
    let screen = "";
    try {
      const from = document.referrer ? new URL(document.referrer) : null;
      screen = from && from.origin === window.location.origin ? from.pathname.slice(0, 80) : "";
    } catch {}
    const res = await fetch("/api/support", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, topic, screen, device: navigator.userAgent.slice(0, 80) }),
    }).catch(() => null);
    if (!res?.ok) {
      const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "" : "";
      setBusy(false);
      setError(errorText(code, es));
      return;
    }
    setMessage("");
    setSent(true);
    const list = await fetch("/api/support").then((r) => (r.ok ? r.json() : null)).catch(() => null) as { tickets?: Ticket[] } | null;
    if (list?.tickets) setTickets(list.tickets);
    setBusy(false);
  }

  const date = (iso: string) => new Date(iso).toLocaleDateString(es ? "es-US" : "en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const left = MAX - message.length;

  return (
    <>
      <section className="card stack" data-testid="support-form">
        <h2>{es ? "Cuéntanos qué pasó" : "Tell us what happened"}</h2>
        <form onSubmit={send} className="stack" noValidate>
          <div className="chips" role="group" aria-label={es ? "Tipo de mensaje" : "Kind of message"}>
            {TOPICS.map(([k, a, b]) => (
              <button key={k} type="button" className="chip" aria-pressed={topic === k} onClick={() => setTopic(k)} data-testid={`topic-${k}`}>{es ? a : b}</button>
            ))}
          </div>
          <div className="field">
            <label htmlFor="support-message">{es ? "Tu mensaje" : "Your message"}</label>
            <textarea id="support-message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={MAX} rows={5}
              placeholder={es ? "¿Qué estabas haciendo y qué pasó?" : "What were you doing, and what happened?"} />
            {left <= 200 && <span className="hint">{es ? `Te quedan ${left} letras.` : `${left} characters left.`}</span>}
          </div>
          {error && <p className="note bad" role="alert">{error}</p>}
          {sent && <p className="note" role="status" data-testid="support-sent">{es ? "Recibido. Te respondemos aquí mismo." : "Got it. We'll answer you right here."}</p>}
          <button className="btn primary block" disabled={busy || message.trim().length < 5} aria-busy={busy || undefined}>{es ? "Enviar" : "Send"}</button>
        </form>
      </section>

      <section className="card stack" aria-labelledby="support-mine">
        <h2 id="support-mine">{es ? "Tus mensajes" : "Your messages"}</h2>
        {tickets.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>{es ? "Todavía no nos has escrito." : "You haven't written to us yet."}</p>
        ) : (
          <ul className="tk-list" data-testid="support-tickets">
            {tickets.map((t) => (
              <li key={t.id} className="tk" data-status={t.status}>
                <div className="row">
                  <strong className="grow">{t.number} · {TOPICS.find(([k]) => k === t.topic)?.[es ? 1 : 2]}</strong>
                  <span className={`badge ${t.status === "open" ? "warn" : t.status === "closed" ? "grey" : ""}`}>{STATUS[t.status][es ? 0 : 1]}</span>
                </div>
                <div className="muted small">{date(t.createdAt)}</div>
                <p className="tk-msg">{t.message}</p>
                {t.reply && (
                  <div className="tk-reply" data-testid="support-reply">
                    <span className="field-label">{es ? "Respuesta del equipo de Loro" : "The Loro team's answer"}{t.answeredAt ? ` · ${date(t.answeredAt)}` : ""}</span>
                    <p>{t.reply}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
