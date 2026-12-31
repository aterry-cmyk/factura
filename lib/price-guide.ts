import { formatMoney } from "./money";
import { unitLabel, type PriceUnit } from "./my-prices";
import type { Lang } from "./types";

// Loro's price guide as the screens use it: the range, where his own price sits against it, and
// the words. Nothing here talks to the model (lib/ai/price-guide.ts does), so screens can use it.

export interface Guide { lowCents: number; highCents: number; note: string }
/** His own number for the same job: from his price list, or what he charged before. */
export interface OwnPrice { cents: number; unit: PriceUnit; from: "list" | "past" }

/** Where a price he is about to save sits against the guide: far under, far over, or within reason. */
export function againstGuide(cents: number, g: Guide): "low" | "high" | "ok" {
  if (cents < g.lowCents * 0.6) return "low";
  if (cents > g.highCents * 1.6) return "high";
  return "ok";
}

/** The middle of the range as a price someone would actually quote: quarters under $10, dollars, fives, then twenty-fives. */
export function guideMid(g: Guide): number {
  const mid = (g.lowCents + g.highCents) / 2;
  const step = mid < 1000 ? 25 : mid < 10_000 ? 100 : mid < 100_000 ? 500 : 2500;
  return Math.min(g.highCents, Math.max(g.lowCents, Math.round(mid / step) * step));
}

const money = (cents: number, lang: Lang) => formatMoney(cents, lang).replace(/[.,]00(?=\D*$)/, "");

/** "$2.50–$4.50 por pie² en MD": the range the way it is read on screen. */
export function guideRange(g: Guide, unit: PriceUnit, state: string, lang: Lang): string {
  const where = state ? (lang === "es" ? ` en ${state}` : ` in ${state}`) : "";
  return `${money(g.lowCents, lang)}–${money(g.highCents, lang)} ${unitLabel(unit, lang)}${where}`;
}

/** What Loro says when his price is far from the guide; "" when it's within reason. */
export function guideWarning(cents: number, g: Guide, lang: Lang): string {
  const at = againstGuide(cents, g);
  if (at === "low") return lang === "es" ? "Tu precio está muy por debajo de lo típico. Revisa que cubra tu tiempo y los materiales." : "Your price is well under what's typical. Check that it covers your time and materials.";
  if (at === "high") return lang === "es" ? "Tu precio está muy por encima de lo típico. Si es por algo especial del trabajo, dilo en el detalle." : "Your price is well over what's typical. If the job calls for it, say why in the detail.";
  return "";
}

/** "Tú cobras $3 por pie²" / "Cobraste $2,200 por esto antes": his own number, said plainly. */
export function ownPriceText(o: OwnPrice, lang: Lang): string {
  const m = money(o.cents, lang);
  if (o.from === "list") return lang === "es" ? `En tu lista: ${m} ${unitLabel(o.unit, lang)}.` : `On your list: ${m} ${unitLabel(o.unit, lang)}.`;
  return lang === "es" ? `Cobraste ${m} por esto antes.` : `You charged ${m} for this before.`;
}
