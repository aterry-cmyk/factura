"use client";

import { useState } from "react";
import { canDo, changeOrderLabel, statusLabel, type ChangeOrder } from "@/lib/change-orders";
import { formatMoney, parseMoney } from "@/lib/money";
import type { MoneySummary } from "@/lib/projects";
import type { Lang } from "@/lib/types";

const L = (lang: Lang, es: string, en: string) => (lang === "es" ? es : en);

/**
 * The owner's change orders on a project: the money (initial → updated total), the list with each
 * one's status and signature, a form for a new one, and Send for drafts. Approving is the
 * customer's, from their link; nothing here can approve.
 */
export function ChangeOrders({ lang, projectId, initial, money }: { lang: Lang; projectId: string; initial: ChangeOrder[]; money: MoneySummary }) {
  const [list, setList] = useState(initial);
  const [editing, setEditing] = useState<ChangeOrder | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [sign, setSign] = useState<"add" | "credit">("add");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const m = (c: number) => formatMoney(c, lang);
  const signed = (c: number) => (c < 0 ? `−${m(-c)}` : `+${m(c)}`);
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { day: "numeric", month: "short", year: "numeric" });
  const approved = list.filter((c) => c.status === "approved").reduce((a, c) => a + c.amountCents, 0);
  const updated = money.initial + approved;

  function startEdit(co: ChangeOrder) {
    setEditing(co);
    setTitle(co.title);
    setDescription(co.description);
    setAmount((Math.abs(co.amountCents) / 100).toFixed(2));
    setSign(co.amountCents < 0 ? "credit" : "add");
  }
  function reset() {
    setEditing(null);
    setTitle("");
    setDescription("");
    setAmount("");
    setSign("add");
  }

  async function save(e: React.FormEvent, send: boolean) {
    e.preventDefault();
    const cents = parseMoney(amount);
    if (!title.trim() || cents === null || cents === 0) {
      return setNote({ kind: "bad", text: L(lang, "Pon un título y un monto mayor que cero.", "Give it a title and an amount above zero.") });
    }
    setBusy("save");
    setNote(null);
    const body = { title, description, amountCents: sign === "credit" ? -cents : cents, send };
    const res = editing
      ? await fetch(`/api/projects/${projectId}/change-orders/${editing.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
      : await fetch(`/api/projects/${projectId}/change-orders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { changeOrder?: ChangeOrder; error?: string }) : {};
    setBusy(null);
    if (!res?.ok || !json.changeOrder) {
      return setNote({ kind: "bad", text: res?.status === 409 ? L(lang, "Esa orden ya se envió y no se puede cambiar.", "That change order was already sent and can't be changed.") : L(lang, "No se pudo guardar. Intenta de nuevo.", "Couldn't save. Try again.") });
    }
    const co = json.changeOrder;
    setList((l) => (l.some((x) => x.id === co.id) ? l.map((x) => (x.id === co.id ? co : x)) : [...l, co]));
    reset();
    setNote({ kind: "ok", text: co.status === "sent" ? L(lang, `${changeOrderLabel(co)} enviada. El cliente la aprueba o rechaza desde su enlace.`, `${changeOrderLabel(co)} sent. The customer approves or declines it from their link.`) : L(lang, `${changeOrderLabel(co)} guardada como borrador.`, `${changeOrderLabel(co)} saved as a draft.`) });
  }

  async function act(co: ChangeOrder, action: "send" | "delete") {
    setBusy(`${action}-${co.id}`);
    setNote(null);
    const res = await fetch(`/api/projects/${projectId}/change-orders/${co.id}`, { method: action === "send" ? "POST" : "DELETE" }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { changeOrder?: ChangeOrder }) : {};
    setBusy(null);
    if (!res?.ok) return setNote({ kind: "bad", text: L(lang, "No se pudo. Recarga la página e intenta otra vez.", "Couldn't do that. Reload the page and try again.") });
    if (action === "delete") setList((l) => l.filter((x) => x.id !== co.id));
    else if (json.changeOrder) {
      const sent = json.changeOrder;
      setList((l) => l.map((x) => (x.id === sent.id ? sent : x)));
      setNote({ kind: "ok", text: L(lang, `${changeOrderLabel(sent)} enviada. El cliente la aprueba o rechaza desde su enlace.`, `${changeOrderLabel(sent)} sent. The customer approves or declines it from their link.`) });
    }
  }

  return (
    <div className="stack" data-testid="change-orders">
      <section className="tiles" style={{ marginBottom: 0 }}>
        <div className="tile"><span className="kpi-label">{L(lang, "Total inicial", "Initial total")}</span><span className="tile-value" data-testid="initial-total">{m(money.initial)}</span></div>
        <div className="tile"><span className="kpi-label">{L(lang, "Cambios aprobados", "Approved changes")}</span><span className="tile-value" data-testid="approved-changes">{approved ? signed(approved) : m(0)}</span></div>
        <div className="tile good"><span className="kpi-label">{L(lang, "Total actualizado", "Updated total")}</span><span className="tile-value" data-testid="updated-total">{m(updated)}</span></div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>{L(lang, "Órdenes de cambio", "Change orders")}</h3>
        {list.length === 0 && <p className="muted small">{L(lang, "Todavía no hay cambios. Cuando el cliente pida algo fuera del estimado, anótalo aquí y mándaselo a aprobar.", "No changes yet. When the customer asks for something outside the estimate, write it here and send it for approval.")}</p>}
        <ul className="list">
          {list.map((co) => (
            <li key={co.id} className="row" style={{ padding: "10px 0", borderBottom: "1px solid var(--line)", alignItems: "flex-start", gap: 12 }} data-testid="change-order" data-status={co.status}>
              <div className="grow">
                <strong>[{changeOrderLabel(co)}] {co.title}</strong>
                {co.description && <div className="muted small" style={{ whiteSpace: "pre-wrap" }}>{co.description}</div>}
                <div className="muted small">
                  <span className={`badge ${co.status === "approved" ? "" : co.status === "declined" ? "bad" : co.status === "sent" ? "warn" : "grey"}`}>{statusLabel(co.status, lang)}</span>
                  {co.decidedAt && <> · {co.decidedByName} · {date(co.decidedAt)}</>}
                  {!co.decidedAt && co.sentAt && <> · {L(lang, "enviada el", "sent on")} {date(co.sentAt)}</>}
                  {co.invoiceId && <> · {L(lang, "cobrada con un hito", "billed with a milestone")}</>}
                </div>
              </div>
              <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                <div style={{ fontWeight: 700, color: co.amountCents < 0 ? "var(--bad)" : undefined }}>{signed(co.amountCents)}</div>
                {canDo(co.status, "send") && (
                  <div className="row" style={{ justifyContent: "flex-end", marginTop: 6 }}>
                    <button className="btn small" onClick={() => startEdit(co)} disabled={busy !== null}>{L(lang, "Editar", "Edit")}</button>
                    <button className="btn small" onClick={() => { if (confirm(L(lang, "¿Borrar esta orden de cambio?", "Delete this change order?"))) void act(co, "delete"); }} disabled={busy !== null}>{L(lang, "Borrar", "Delete")}</button>
                    <button className="btn small primary" onClick={() => act(co, "send")} disabled={busy !== null} data-testid="send-change-order">{L(lang, "Enviar al cliente", "Send to customer")}</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <form className="card" onSubmit={(e) => save(e, false)} data-testid="change-order-form">
        <h3 style={{ marginTop: 0 }}>{editing ? L(lang, `Editar ${changeOrderLabel(editing)}`, `Edit ${changeOrderLabel(editing)}`) : L(lang, "Nueva orden de cambio", "New change order")}</h3>
        <label className="field"><span className="field-label">{L(lang, "Qué cambia", "What changes")}</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={L(lang, "Extender el deck 2 metros", "Extend the deck by 2 meters")} maxLength={160} data-testid="co-title" /></label>
        <label className="field" style={{ marginTop: 8 }}><span className="field-label">{L(lang, "Detalle (opcional)", "Details (optional)")}</span><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={2000} data-testid="co-description" /></label>
        <div className="grid2" style={{ marginTop: 8 }}>
          <label className="field"><span className="field-label">{L(lang, "Monto", "Amount")}</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="800.00" data-testid="co-amount" /></label>
          <div className="field">
            <span className="field-label">{L(lang, "Suma o descuenta", "Adds or credits")}</span>
            <div className="chips">
              <button type="button" className="chip" aria-pressed={sign === "add"} onClick={() => setSign("add")}>{L(lang, "Suma al total", "Adds to the total")}</button>
              <button type="button" className="chip" aria-pressed={sign === "credit"} onClick={() => setSign("credit")}>{L(lang, "Descuenta", "Credits")}</button>
            </div>
          </div>
        </div>
        {note && <p className={`note ${note.kind}`} role="status" style={{ marginTop: 8 }}>{note.text}</p>}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 10, flexWrap: "wrap" }}>
          {editing && <button type="button" className="btn" onClick={reset} disabled={busy !== null}>{L(lang, "Cancelar", "Cancel")}</button>}
          <button className="btn" disabled={busy !== null} data-testid="save-change-order">{L(lang, "Guardar borrador", "Save draft")}</button>
          {!editing && <button type="button" className="btn primary" onClick={(e) => save(e, true)} disabled={busy !== null} data-testid="send-new-change-order">{L(lang, "Guardar y enviar al cliente", "Save and send to customer")}</button>}
        </div>
      </form>
    </div>
  );
}
