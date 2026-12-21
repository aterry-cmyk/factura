import type { Doc, LateFee, LineItem } from "./types";

/** Every amount is whole cents. Rounding happens once per line and once for tax. */
export const lineTotalCents = (item: Pick<LineItem, "quantity" | "unitPriceCents">): number =>
  Math.round(item.quantity * item.unitPriceCents);

export interface Totals {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
}

export function totals(items: LineItem[], taxRate: number): Totals {
  const subtotalCents = items.reduce((sum, i) => sum + lineTotalCents(i), 0);
  const taxCents = Math.round((subtotalCents * taxRate) / 100);
  return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents };
}

export function formatMoney(cents: number, lang: "es" | "en" = "en"): string {
  return new Intl.NumberFormat(lang === "es" ? "es-US" : "en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

/** "2,200.50" / "$2200" / "2200" → cents. Returns null for anything that isn't a plain amount. */
export function parseMoney(text: string): number | null {
  const cleaned = text.trim().replace(/[$\s]/g, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

const DAY = 86_400_000;

/** Calendar days from a to b (dates as YYYY-MM-DD, compared at UTC midnight). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** At most a year of monthly late charges, so a forgotten invoice can't grow without limit. */
export const MAX_LATE_PERIODS = 12;

/**
 * The late charge owed on `today`. Nothing until the grace days after the due date have passed.
 * A flat fee is charged once. A percentage is charged on the invoice total for each started
 * 30-day period after the grace days (simple, not compounding).
 */
export function lateFeeCents(
  doc: Pick<Doc, "totalCents" | "dueDate" | "lateFee">,
  today: string,
): number {
  const fee: LateFee = doc.lateFee;
  if (fee.type === "none") return 0;
  const late = daysBetween(addDays(doc.dueDate, fee.graceDays), today);
  if (late <= 0) return 0;
  if (fee.type === "flat") return fee.amountCents;
  const periods = Math.min(MAX_LATE_PERIODS, Math.ceil(late / 30));
  return Math.round((doc.totalCents * fee.percent * periods) / 100);
}

export function amountDueCents(
  doc: Pick<Doc, "totalCents" | "dueDate" | "lateFee" | "status">,
  today: string,
): number {
  if (doc.status === "paid" || doc.status === "void") return 0;
  return doc.totalCents + lateFeeCents(doc, today);
}

export const todayIso = (): string => new Date().toISOString().slice(0, 10);

// ---- Payment-method fees (the owner's settings, never hard-coded) ----

export type PayMethod = "card" | "ach";

/** A method's fee: basis points of the amount, with a cap in cents (0 = no cap). */
export interface MethodFee {
  bps: number;
  capCents: number;
}

export interface MethodFees {
  ach: MethodFee;
  card: MethodFee;
}

export const MAX_FEE_BPS = 1000; // 10%
export const MAX_FEE_CAP_CENTS = 10_000_000; // $100,000

/** The fee the customer covers for paying this amount by that method: whole cents, rounded once, never above the cap. */
export function methodFeeCents(amountCents: number, fee: MethodFee): number {
  if (amountCents <= 0 || fee.bps <= 0) return 0;
  const raw = Math.round((amountCents * fee.bps) / 10_000);
  return fee.capCents > 0 ? Math.min(raw, fee.capCents) : raw;
}

export interface PaymentOption {
  method: PayMethod;
  feeCents: number;
  totalCents: number;
}

/** The choices on the pay screen, ACH first when the business's Stripe account can take it. */
export function paymentOptions(amountCents: number, fees: MethodFees, achAvailable: boolean): PaymentOption[] {
  const out: PaymentOption[] = [];
  if (achAvailable) out.push({ method: "ach", feeCents: methodFeeCents(amountCents, fees.ach), totalCents: amountCents + methodFeeCents(amountCents, fees.ach) });
  out.push({ method: "card", feeCents: methodFeeCents(amountCents, fees.card), totalCents: amountCents + methodFeeCents(amountCents, fees.card) });
  return out;
}

/** "1 %" / "2.85 %" / "0.5 %", from basis points, for the fee line. */
export function bpsText(bps: number): string {
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/0$/, "")}%`;
}

/** The owner's fee settings as they come from the browser: whole basis points and cents within the limits. */
export function validateMethodFees(raw: unknown): { ok: true; value: MethodFees } | { ok: false; errors: string[] } {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const errors: string[] = [];
  const int = (v: unknown, max: number, key: string): number => {
    const x = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
    if (!Number.isInteger(x) || x < 0 || x > max) errors.push(`${key}: 0 to ${max}.`);
    return x;
  };
  const value: MethodFees = {
    ach: { bps: int(r.achFeeBps, MAX_FEE_BPS, "achFeeBps"), capCents: int(r.achFeeCapCents, MAX_FEE_CAP_CENTS, "achFeeCapCents") },
    card: { bps: int(r.cardFeeBps, MAX_FEE_BPS, "cardFeeBps"), capCents: 0 },
  };
  return errors.length ? { ok: false, errors } : { ok: true, value };
}
