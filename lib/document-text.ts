import { dict } from "./i18n";
import { formatMoney } from "./money";
import type { Doc, FollowUpKind } from "./types";
import { displayPhone } from "./validate";

/** The wording shared by the PDF, the customer's page, the email and the text message. */

export const docTitle = (doc: Pick<Doc, "kind" | "lang">): string => {
  const t = dict(doc.lang);
  return doc.kind === "invoice" ? t.invoice : t.estimate;
};

export function paymentLines(doc: Pick<Doc, "paymentMethods" | "lang">): string[] {
  const t = dict(doc.lang);
  const p = doc.paymentMethods;
  const lines: string[] = [];
  if (p.zelle?.enabled) lines.push(`${t.payZelle}: ${p.zelle.handle}`);
  if (p.venmo?.enabled) lines.push(`${t.payVenmo}: ${p.venmo.handle}`);
  if (p.check?.enabled) lines.push(`${t.payCheck} — ${t.payableTo.toLowerCase()}: ${p.check.payableTo}`);
  if (p.bank?.enabled) lines.push(`${t.payBank}: ${p.bank.details}`);
  if (p.card?.enabled) lines.push(`${t.payCard}: ${p.card.link}`);
  if (p.cash?.enabled) lines.push(t.payCash);
  if (p.other?.enabled) lines.push(p.other.text);
  return lines;
}

export function lateFeeTerms(doc: Pick<Doc, "lateFee" | "lang" | "kind">): string {
  const t = dict(doc.lang);
  const f = doc.lateFee;
  if (doc.kind !== "invoice" || f.type === "none") return "";
  if (f.type === "flat") return t.lateFeeLine(formatMoney(f.amountCents, doc.lang), f.graceDays);
  return t.lateFeePercentLine(String(f.percent), f.graceDays);
}

export function businessLines(doc: Pick<Doc, "business">): string[] {
  const b = doc.business;
  return [b.address, b.phone ? displayPhone(b.phone) : "", b.email, b.website].filter(Boolean);
}

export function formatDate(iso: string, lang: Doc["lang"]): string {
  return new Intl.DateTimeFormat(lang === "es" ? "es-US" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

/** "16 oct 2026" / "Oct 16, 2026": the short date for tight places (the amount card). */
export function shortDate(iso: string, lang: Doc["lang"]): string {
  return new Intl.DateTimeFormat(lang === "es" ? "es-US" : "en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })
    .format(new Date(`${iso}T00:00:00Z`));
}

/** Two letters for a business with no logo: "Pintura Hernández LLC" → "PH". */
export function monogram(name: string): string {
  const words = name.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase();
}

export function publicUrl(doc: Pick<Doc, "publicToken">, base: string): string {
  return `${base.replace(/\/$/, "")}/i/${doc.publicToken}`;
}

/**
 * What a follow-up says, without the greeting or the link, starting in lower case so it can follow
 * "Hola María: ". `dueCents` is what is owed today (late charge included), used once it's overdue.
 */
export function followUpLine(doc: Pick<Doc, "kind" | "lang" | "number" | "business" | "totalCents" | "dueDate">, kind: FollowUpKind, dueCents?: number): string {
  const es = doc.lang === "es";
  const amount = formatMoney(kind === "overdue" || kind === "due" ? dueCents ?? doc.totalCents : doc.totalCents, doc.lang);
  const what = doc.kind === "invoice" ? (es ? `la factura ${doc.number}` : `invoice ${doc.number}`) : es ? `el estimado ${doc.number}` : `estimate ${doc.number}`;
  const of = es ? `${what} de ${doc.business.name} por ${amount}` : `${what} from ${doc.business.name} for ${amount}`;
  const date = formatDate(doc.dueDate, doc.lang);
  switch (kind) {
    case "unopened": return es ? `aquí está ${of}.` : `here is ${of}.`;
    case "due_soon": return es ? `${of} vence mañana.` : `${of} is due tomorrow.`;
    case "due": return es ? `${of} vence hoy.` : `${of} is due today.`;
    case "overdue": return es ? `${of} venció el ${date}.` : `${of} was due on ${date}.`;
    case "expiring": return es ? `${of} es válido hasta el ${date}.` : `${of} is valid until ${date}.`;
  }
}

/** "Hola María: " / "Hi María, " — the first name only, or nothing when there is none. */
export function followUpGreeting(doc: Pick<Doc, "customer" | "lang">): string {
  const first = (doc.customer?.name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first) return "";
  return doc.lang === "es" ? `Hola ${first}: ` : `Hi ${first}, `;
}

const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The text message: short, one link. */
export function smsBody(doc: Doc, base: string, opts: { reminder?: boolean; followUp?: FollowUpKind; dueCents?: number } = {}): string {
  const es = doc.lang === "es";
  if (opts.followUp) {
    const hello = followUpGreeting(doc);
    const line = followUpLine(doc, opts.followUp, opts.dueCents);
    return `${hello}${hello ? line : upperFirst(line)} ${publicUrl(doc, base)}`;
  }
  const amount = formatMoney(opts.dueCents ?? doc.totalCents, doc.lang);
  const from = doc.business.name;
  const link = publicUrl(doc, base);
  if (opts.reminder)
    return es
      ? `${from}: recordatorio, la factura ${doc.number} por ${amount} está pendiente. ${link}`
      : `${from}: reminder, invoice ${doc.number} for ${amount} is unpaid. ${link}`;
  if (doc.kind === "estimate")
    return es ? `${from} le envió el estimado ${doc.number} por ${amount}: ${link}` : `${from} sent you estimate ${doc.number} for ${amount}: ${link}`;
  return es
    ? `${from} le envió la factura ${doc.number} por ${amount}, vence el ${formatDate(doc.dueDate, "es")}: ${link}`
    : `${from} sent you invoice ${doc.number} for ${amount}, due ${formatDate(doc.dueDate, "en")}: ${link}`;
}
