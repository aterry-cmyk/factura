import { US_STATES } from "./i18n";
import type { Business, Lang, LegalEntity, PaymentMethods } from "./types";
import { REMINDER_CHOICES } from "./types";
import { validateBusiness, validatePayment } from "./validate";
import { isCountry, isGender } from "./voice";
import { cleanTrades } from "./waitlist";

// The setup questions a new account answers once (app/welcome). Everything is checked with the
// same rules invoices use, so what they type here is exactly what prints on their first invoice.

export const DUE_CHOICES = [0, 7, 15, 30] as const;

export interface Setup {
  business: Business;
  /** The kinds of work he does, joined by commas ("painting,drywall"); "" when he didn't say. */
  trade: string;
  state: string;
  taxRate: number;
  dueDays: number;
  reminderDays: number;
  paymentMethods: PaymentMethods;
  country: string;
  voiceGender: "female" | "male";
  lang: Lang;
  /** Is the business registered (an LLC, a corporation, a sole proprietor, or not yet), and does it have an EIN. */
  legalEntity: LegalEntity | null;
  hasEin: boolean | null;
}

export function validateSetup(raw: unknown): { ok: true; value: Setup } | { ok: false; errors: string[] } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const errors: string[] = [];
  const business = validateBusiness(r.business, errors);
  // `trades` (a list) from the apps that let him pick several; `trade` (one, or several joined) otherwise.
  const trade = r.trades !== undefined ? cleanTrades(r.trades) : r.trade === undefined ? "" : cleanTrades(r.trade);
  if (trade === null) errors.push("trade: Pick your trade from the list.");
  const state = typeof r.state === "string" ? r.state : "";
  if (!US_STATES.some(([code]) => code === state)) errors.push("state: Pick the state where you work.");
  const taxRate = typeof r.taxRate === "number" ? r.taxRate : NaN;
  if (!(taxRate >= 0 && taxRate <= 30)) errors.push("taxRate: The tax rate must be between 0 and 30%.");
  const dueDays = typeof r.dueDays === "number" ? r.dueDays : NaN;
  if (!(DUE_CHOICES as readonly number[]).includes(dueDays)) errors.push("dueDays: Pick when invoices are due.");
  const reminderDays = typeof r.reminderDays === "number" ? r.reminderDays : NaN;
  if (!(REMINDER_CHOICES as readonly number[]).includes(reminderDays)) errors.push("reminderDays: Pick how often to remind.");
  const paymentMethods = validatePayment(r.paymentMethods, errors);
  if (!isCountry(r.country)) errors.push("country: Pick your country.");
  if (!isGender(r.voiceGender)) errors.push("voiceGender: Pick a voice.");
  const lang = r.lang === "en" ? "en" : r.lang === "es" ? "es" : null;
  if (!lang) errors.push("lang: Pick a language.");
  const legalEntity = r.legalEntity == null || r.legalEntity === "" ? null : ["llc", "corp", "sole", "none"].includes(r.legalEntity as string) ? (r.legalEntity as LegalEntity) : undefined;
  if (legalEntity === undefined) errors.push("legalEntity: Pick how your business is registered.");
  const hasEin = r.hasEin == null ? null : typeof r.hasEin === "boolean" ? r.hasEin : undefined;
  if (hasEin === undefined) errors.push("hasEin: Say whether you have an EIN.");
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      business, trade: trade ?? "", state, taxRate: Math.round(taxRate * 1000) / 1000, dueDays, reminderDays,
      paymentMethods, country: r.country as string, voiceGender: r.voiceGender as "female" | "male", lang: lang as Lang,
      legalEntity: legalEntity ?? null, hasEin: hasEin ?? null,
    },
  };
}

/** Which step a field error belongs to, so the form can send them back to the right screen. */
export function stepOfError(error: string): number {
  const field = error.split(":")[0];
  if (field.startsWith("business.name") || field === "trade") return 1;
  if (field === "business.website" || field === "legalEntity" || field === "hasEin") return 2;
  if (field.startsWith("business.")) return 3;
  if (field === "state" || field === "taxRate") return 4;
  if (field.startsWith("payment") || field === "dueDays" || field === "reminderDays") return 5;
  return 6;
}
