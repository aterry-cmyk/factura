"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Lang } from "@/lib/types";

type Status = "open" | "answered" | "closed";

/** Under a ticket in /admin/support: write the team's answer (the person is told), or close / reopen it. */
export function TicketAnswer({ lang, id, status, hasReply }: { lang: Lang; id: string; status: Status; hasReply: boolean }) {
  const es = lang === "es";
  const router = useRouter();
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<"" | "reply" | "status">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function post(body: { reply?: string; status?: Status }, what: "reply" | "status") {
    setBusy(what);
    setMsg(null);
    const res = await fetch(`/api/admin/support/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy("");
    if (!res?.ok) {
      setMsg({ ok: false, text: es ? "No se pudo guardar. Inténtalo otra vez." : "It couldn't be saved. Try again." });
      return;
    }
    if (what === "reply") {
      setReply("");
      setMsg({ ok: true, text: es ? "Respuesta enviada. La ve en Más → Soporte." : "Answer sent. They see it in More → Support." });
    }
    router.refresh();
  }

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) void post({ reply }, "reply"); }} noValidate>
      <div className="field">
        <label htmlFor={`reply-${id}`}>{hasReply ? (es ? "Responder otra vez (reemplaza la respuesta)" : "Answer again (replaces the answer)") : es ? "Tu respuesta" : "Your answer"}</label>
        <textarea id={`reply-${id}`} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={4000} rows={3} />
      </div>
      <div className="row">
        <button className="btn primary" disabled={busy !== "" || !reply.trim()} aria-busy={busy === "reply" || undefined} data-testid="ticket-answer">{es ? "Responder" : "Answer"}</button>
        {status !== "closed"
          ? <button type="button" className="btn small" disabled={busy !== ""} aria-busy={busy === "status" || undefined} onClick={() => post({ status: "closed" }, "status")} data-testid="ticket-close">{es ? "Cerrar" : "Close"}</button>
          : <button type="button" className="btn small" disabled={busy !== ""} aria-busy={busy === "status" || undefined} onClick={() => post({ status: "open" }, "status")} data-testid="ticket-reopen">{es ? "Abrir otra vez" : "Open again"}</button>}
        {msg && <span className={msg.ok ? "muted small" : "note bad small"} role="status">{msg.text}</span>}
      </div>
    </form>
  );
}
