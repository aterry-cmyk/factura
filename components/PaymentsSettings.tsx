"use client";

import { useState } from "react";
import type { Lang } from "@/lib/types";

const L = (lang: Lang, es: string, en: string) => (lang === "es" ? es : en);

/** Settings → online payments: connect Stripe, see if it's ready, open the Stripe dashboard. */
export function PaymentsSettings(props: {
  lang: Lang; configured: boolean; connected: boolean; ready: boolean; detailsSubmitted: boolean; feePercent: number; owner: boolean;
  achEnabled: boolean; fees: { achFeeBps: number; achFeeCapCents: number; cardFeeBps: number };
}) {
  const { lang } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [achPct, setAchPct] = useState((props.fees.achFeeBps / 100).toString());
  const [achCap, setAchCap] = useState((props.fees.achFeeCapCents / 100).toFixed(2));
  const [cardPct, setCardPct] = useState((props.fees.cardFeeBps / 100).toString());
  const [feeNote, setFeeNote] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);

  async function saveFees(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeeNote(null);
    const fees = { achFeeBps: Math.round(Number(achPct || 0) * 100), achFeeCapCents: Math.round(Number(achCap || 0) * 100), cardFeeBps: Math.round(Number(cardPct || 0) * 100) };
    const res = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fees }) }).catch(() => null);
    setBusy(false);
    setFeeNote(res?.ok
      ? { kind: "ok", text: L(lang, "Comisiones guardadas. Se muestran al cliente cuando elige cómo pagar.", "Fees saved. The customer sees them when choosing how to pay.") }
      : { kind: "bad", text: L(lang, "Porcentajes de 0 a 10 y un tope de hasta $100,000.", "Percentages from 0 to 10 and a cap up to $100,000.") });
  }

  async function go(url: "/api/payments/connect" | "/api/payments/dashboard") {
    setBusy(true);
    setError("");
    const res = await fetch(url, { method: "POST" }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { url?: string }) : {};
    if (res?.ok && json.url) {
      window.location.href = json.url;
      return;
    }
    setBusy(false);
    setError(L(lang, "Stripe no respondió. Intenta otra vez en un momento.", "Stripe didn't answer. Try again in a moment."));
  }

  const state = !props.configured ? "setup" : props.ready ? "ready" : props.connected ? "pending" : "off";
  return (
    <section className="card stack" id="pagos" data-testid="payments">
      <div className="row">
        <h2 className="grow" style={{ margin: 0 }}>{L(lang, "Cobros en línea", "Online payments")}</h2>
        <span className={`badge ${state === "ready" ? "" : state === "pending" ? "warn" : "grey"}`} data-testid="payments-state">
          {state === "ready" ? L(lang, "Activos", "On") : state === "pending" ? L(lang, "Falta terminar", "Not finished") : state === "setup" ? L(lang, "Pronto", "Coming soon") : L(lang, "Apagados", "Off")}
        </span>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        {L(lang,
          "Tus clientes pagan con tarjeta o cuenta bancaria desde el enlace de la factura, y la factura se marca «Pagada» sola. El dinero llega a tu banco por Stripe.",
          "Your customers pay by card or bank account from the invoice link, and the invoice marks itself “Paid”. The money reaches your bank through Stripe.")}
      </p>
      {state === "setup" ? (
        <p className="note">{L(lang, "Los cobros en línea todavía no están activados en Loro AI.", "Online payments aren't switched on in Loro AI yet.")}</p>
      ) : state === "ready" ? (
        <div className="row">
          <button className="btn" onClick={() => go("/api/payments/dashboard")} disabled={busy} aria-busy={busy || undefined}>{L(lang, "Abrir mi panel de Stripe", "Open my Stripe dashboard")}</button>
          <span className="muted small">{L(lang, "Ahí ves tus depósitos y cambias tu banco.", "See your payouts and change your bank there.")}</span>
        </div>
      ) : props.owner ? (
        <div className="stack">
          {state === "pending" && (
            <p className="note warn">{props.detailsSubmitted
              ? L(lang, "Stripe está revisando tus datos. Suele tardar minutos; a veces pide algo más.", "Stripe is reviewing your details. It usually takes minutes; sometimes it asks for more.")
              : L(lang, "Empezaste a conectar Stripe pero falta terminar.", "You started connecting Stripe but didn't finish.")}</p>
          )}
          <button className="btn primary" onClick={() => go("/api/payments/connect")} disabled={busy} aria-busy={busy || undefined}>
            {state === "pending" ? L(lang, "Seguir en Stripe", "Continue on Stripe") : L(lang, "Conectar con Stripe", "Connect with Stripe")}
          </button>
          <p className="muted small" style={{ flexBasis: "100%", margin: "6px 0 0" }}>
            {L(lang,
              `Stripe te pide tu nombre, tu negocio, tu banco y tu número de impuestos (SSN, ITIN o EIN). Por cada pago, Stripe cobra su tarifa y Loro AI cobra ${props.feePercent}%.`,
              `Stripe asks for your name, business, bank and tax number (SSN, ITIN or EIN). On each payment, Stripe charges its fee and Loro AI charges ${props.feePercent}%.`)}
          </p>
        </div>
      ) : (
        <p className="muted small">{L(lang, "La persona dueña de la cuenta conecta Stripe.", "The account owner connects Stripe.")}</p>
      )}
      {error && <p className="note bad" role="alert">{error}</p>}

      <form className="stack" onSubmit={saveFees} data-testid="method-fees" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
        <h3 style={{ margin: 0 }}>{L(lang, "Comisión por forma de pago", "Fee by payment method")}</h3>
        <p className="muted small" style={{ margin: 0 }}>
          {L(lang,
            "Lo que el cliente paga de más según cómo pague. Se le muestra antes de pagar y va como una línea aparte; la factura queda con su monto. Pon 0 si prefieres absorberla.",
            "What the customer pays on top, by method. It's shown before they pay and goes as its own line; the invoice keeps its amount. Set 0 to absorb it.")}
        </p>
        <div className="grid2">
          <label className="field"><span className="field-label">{L(lang, "Cuenta bancaria (ACH) %", "Bank account (ACH) %")}</span><input inputMode="decimal" value={achPct} onChange={(e) => setAchPct(e.target.value)} data-testid="ach-fee" /></label>
          <label className="field"><span className="field-label">{L(lang, "Tope ACH en dólares (0 = sin tope)", "ACH cap in dollars (0 = no cap)")}</span><input inputMode="decimal" value={achCap} onChange={(e) => setAchCap(e.target.value)} data-testid="ach-cap" /></label>
          <label className="field"><span className="field-label">{L(lang, "Tarjeta %", "Card %")}</span><input inputMode="decimal" value={cardPct} onChange={(e) => setCardPct(e.target.value)} data-testid="card-fee" /></label>
        </div>
        {props.connected && props.ready && !props.achEnabled && (
          <p className="note warn" style={{ margin: 0 }}>{L(lang, "Tu cuenta de Stripe todavía no acepta pagos por cuenta bancaria, así que el cliente solo ve tarjeta.", "Your Stripe account doesn't take bank payments yet, so the customer only sees card.")}</p>
        )}
        <p className="muted small" style={{ margin: 0 }}>{L(lang, "Algunos estados limitan lo que se puede cobrar por pagar con tarjeta. Revisa las reglas de tu estado.", "Some states limit what can be charged for paying by card. Check your state's rules.")}</p>
        {feeNote && <p className={`note ${feeNote.kind}`} role="status" style={{ margin: 0 }}>{feeNote.text}</p>}
        <div className="form-foot"><button className="btn secondary" disabled={busy} aria-busy={busy || undefined} data-testid="save-fees">{L(lang, "Guardar comisiones", "Save fees")}</button></div>
      </form>
    </section>
  );
}
