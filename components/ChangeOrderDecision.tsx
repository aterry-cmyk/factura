"use client";

import { useState } from "react";
import { changeOrderLabel, statusLabel, type ChangeOrder } from "@/lib/change-orders";
import { formatMoney } from "@/lib/money";
import type { Lang } from "@/lib/types";

const L = (lang: Lang, es: string, en: string) => (lang === "es" ? es : en);

/** The customer's view of the change orders on their link: each one's amount and status, and approve / decline with their name. */
export function ChangeOrderDecision({ lang, token, list }: { lang: Lang; token: string; list: ChangeOrder[] }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const m = (c: number) => formatMoney(c, lang);
  const signed = (c: number) => (c < 0 ? `−${m(-c)}` : `+${m(c)}`);
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { day: "numeric", month: "short", year: "numeric" });

  async function decide(co: ChangeOrder, decision: "approve" | "decline") {
    setBusy(`${decision}-${co.id}`);
    setError("");
    const res = await fetch(`/p/${token}/change-orders/${co.id}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, name }),
    }).catch(() => null);
    if (res?.ok) return window.location.reload();
    setBusy(null);
    setError(L(lang, "No se pudo guardar tu respuesta. Recarga la página e intenta otra vez.", "Couldn't save your answer. Reload the page and try again."));
  }

  const pending = list.filter((c) => c.status === "sent");
  return (
    <section className="card" data-testid="customer-change-orders">
      <h3 style={{ marginTop: 0 }}>{L(lang, "Cambios al proyecto", "Changes to the project")}</h3>
      <ul className="list">
        {list.map((co) => (
          <li key={co.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }} data-testid="customer-change-order" data-status={co.status}>
            <div className="row" style={{ alignItems: "flex-start" }}>
              <div className="grow">
                <strong>[{changeOrderLabel(co)}] {co.title}</strong>
                {co.description && <div className="muted small" style={{ whiteSpace: "pre-wrap" }}>{co.description}</div>}
                <div className="muted small">
                  <span className={`badge ${co.status === "approved" ? "" : co.status === "declined" ? "bad" : "warn"}`}>{co.status === "sent" ? L(lang, "Esperando tu respuesta", "Waiting for your answer") : statusLabel(co.status, lang)}</span>
                  {co.decidedAt && <> · {co.decidedByName} · {date(co.decidedAt)}</>}
                </div>
              </div>
              <strong style={{ whiteSpace: "nowrap", color: co.amountCents < 0 ? "var(--bad)" : undefined }}>{signed(co.amountCents)}</strong>
            </div>
          </li>
        ))}
      </ul>
      {pending.length > 0 && (
        <div className="cust" style={{ marginTop: 12, marginBottom: 0 }}>
          <strong>{L(lang, "Para responder, escribe tu nombre: queda como tu firma.", "To answer, type your name: it stands as your signature.")}</strong>
          <label className="sr" htmlFor="co-name">{L(lang, "Tu nombre", "Your name")}</label>
          <input id="co-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={L(lang, "Tu nombre", "Your name")} autoComplete="name" maxLength={120} />
          {pending.map((co) => (
            <div key={co.id} className="row" style={{ flexWrap: "wrap" }} data-testid="decide" data-co={co.id}>
              <span className="grow small">{changeOrderLabel(co)} · {co.title} · {signed(co.amountCents)}</span>
              <button className="btn" onClick={() => decide(co, "decline")} disabled={busy !== null || !name.trim()}>{L(lang, "Rechazar", "Decline")}</button>
              <button className="btn primary" onClick={() => decide(co, "approve")} disabled={busy !== null || !name.trim()}>{L(lang, "Aprobar", "Approve")}</button>
            </div>
          ))}
          {error && <p className="note bad" role="alert" style={{ margin: 0 }}>{error}</p>}
        </div>
      )}
    </section>
  );
}
