"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/money";
import { aiSetupMessage, blockMessage } from "@/lib/plans";
import { guideMid, guideWarning, ownPriceText, type Guide, type OwnPrice } from "@/lib/price-guide";
import type { Lang } from "@/lib/types";

const L = (lang: Lang, es: string, en: string) => (lang === "es" ? es : en);
const money = (cents: number, lang: Lang) => formatMoney(cents, lang).replace(/[.,]00(?=\D*$)/, "");

type View = { at: "idle" } | { at: "busy" } | { at: "none"; of: string } | { at: "bad"; of: string; text: string } | { at: "ok"; of: string; guide: Guide; yours: OwnPrice | null; state: string };

/**
 * "¿Cuánto cobrar?" under one line of an invoice or estimate: Loro's typical range for that work in
 * his state, his own earlier price when he has one, and three amounts to tap. It only guides: the
 * price in the box is whatever he types or taps, and a word appears when it's far from the range.
 */
export function LineGuide({ lang, description, quantity, priceCents, onUse }: {
  lang: Lang;
  description: string;
  quantity: number;
  /** The price in the box now, in cents; null when empty or not a number. */
  priceCents: number | null;
  onUse: (cents: number) => void;
}) {
  const [seen, setSeen] = useState<View>({ at: "idle" });
  const job = description.replace(/\s+/g, " ").trim();
  const of = `${job.toLowerCase()}|${quantity}`;
  // A guide is for the words and quantity it was asked about: change them and it's asked again.
  const view: View = seen.at === "busy" || seen.at === "idle" || seen.of === of ? seen : { at: "idle" };
  if (job.length < 3) return null;

  async function ask() {
    setSeen({ at: "busy" });
    const res = await fetch("/api/prices/guide", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ description: job, unit: "job", ...(quantity > 0 && quantity !== 1 ? { quantity } : {}) }] }),
    }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { guides?: (Guide | null)[]; yours?: (OwnPrice | null)[]; state?: string; error?: string }) : {};
    if (!res?.ok || !json.guides) {
      const text = (res?.status === 402 ? blockMessage(json.error, lang) : aiSetupMessage(json.error, lang))
        ?? L(lang, "Loro no pudo dar la guía esta vez. Intenta otra vez.", "Loro couldn't give the guide this time. Try again.");
      return setSeen({ at: "bad", of, text });
    }
    const guide = json.guides[0];
    setSeen(guide ? { at: "ok", of, guide, yours: json.yours?.[0] ?? null, state: json.state ?? "" } : { at: "none", of });
  }

  if (view.at === "idle" || view.at === "bad") {
    return (
      <div className="line-guide" data-testid="line-guide">
        <button type="button" className="line-guide-ask" onClick={ask} data-testid="line-guide-ask">✦ {L(lang, "¿Cuánto cobrar?", "What to charge?")}</button>
        {view.at === "bad" && <span className="small line-guide-warn" role="status">{view.text}</span>}
      </div>
    );
  }
  if (view.at === "busy") return <div className="line-guide" data-testid="line-guide"><span className="muted small">{L(lang, "Loro está viendo qué se cobra…", "Loro is checking what's typical…")}</span></div>;
  if (view.at === "none") return <div className="line-guide" data-testid="line-guide"><span className="muted small">{L(lang, "Loro no tiene una guía para este trabajo. Descríbelo con más detalle y pregunta otra vez.", "Loro has no guide for this job. Describe it in more detail and ask again.")}</span></div>;
  const { guide, yours, state } = view;
  const each = quantity > 0 && quantity !== 1 ? L(lang, " por unidad", " per unit") : "";
  const where = state ? L(lang, ` en ${state}`, ` in ${state}`) : "";
  const warn = priceCents !== null ? guideWarning(priceCents, guide, lang) : "";
  return (
    <div className="line-guide" data-testid="line-guide">
      <span className="small">
        <b>✦ {L(lang, "Lo típico", "Typical")}: {money(guide.lowCents, lang)}–{money(guide.highCents, lang)}{each}{where}.</b> {guide.note}{yours ? ` ${ownPriceText(yours, lang)}` : ""}
      </span>
      <span className="line-guide-use">
        {[guide.lowCents, guideMid(guide), guide.highCents].filter((c, i, a) => a.indexOf(c) === i).map((c) => (
          <button type="button" className="chip" key={c} aria-pressed={priceCents === c} onClick={() => onUse(c)} aria-label={L(lang, `Usar ${formatMoney(c, lang)}`, `Use ${formatMoney(c, lang)}`)}>{money(c, lang)}</button>
        ))}
      </span>
      {warn && <span className="small line-guide-warn" role="status">{warn}</span>}
      <span className="muted small line-guide-note">{L(lang, "Es una guía de Loro, no una cotización: tu precio lo decides tú.", "This is Loro's guide, not a quote: you decide your price.")}</span>
    </div>
  );
}
