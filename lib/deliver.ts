import { dict } from "./i18n";
import { amountDueCents, formatMoney, lateFeeCents, lineTotalCents, todayIso } from "./money";
import { renderPdf } from "./pdf";
import { docTitle, followUpLine, formatDate, paymentLines, publicUrl, shortDate, smsBody } from "./document-text";
import { clientEmail, type ClientEmail } from "./email/template";
import { displayPhone } from "./validate";
import { emailConfigured, sendEmail, sendSms, smsConfigured } from "./send";
import { recordUsage } from "./accounts";
import { getLogo, markFollowedUp, markReminded, markSent, recordEvent } from "./store";
import type { Doc, FollowUpKind } from "./types";
import { isDemo } from "./demo";
import { sql } from "./db";
import { sendWhatsApp, whatsappConfigured, type WaTemplate } from "./whatsapp/telnyx";

export type Channel = "email" | "sms" | "whatsapp";
export type DeliverResult = { ok: true } | { ok: false; reason: "setup" | "no_recipient" | "no_consent" | "closed" | "failed" | "demo" };

/**
 * The approved WhatsApp template for this message, per kind and language: "name:language" as
 * approved by Meta in Telnyx (e.g. "loro_invoice_es:es"). A business may only start a WhatsApp
 * conversation with an approved template. Variables: 1 client's first name, 2 business, 3 number,
 * 4 amount, 5 link.
 */
export function waTemplate(doc: Pick<Doc, "kind" | "lang">, reminder = false): Omit<WaTemplate, "params"> | null {
  const what = reminder ? "REMINDER" : doc.kind === "invoice" ? "INVOICE" : "ESTIMATE";
  const m = /^([a-z0-9_]{1,512}):([a-z]{2}(?:_[A-Z]{2})?)$/.exec(process.env[`TELNYX_WA_TPL_${what}_${doc.lang.toUpperCase()}`] ?? "");
  return m ? { name: m[1], language: m[2] } : null;
}

/** Whether this document's client agreed to get WhatsApp messages from Loro's number. */
export async function clientAgreedToWhatsApp(documentId: string): Promise<boolean> {
  const [r] = await sql()`select c.whatsapp_ok from documents d join customers c on c.id = d.customer_id where d.id = ${documentId}`;
  return Boolean(r?.whatsapp_ok);
}

/**
 * Which approved WhatsApp template a follow-up uses: the reminder one when it is about the due
 * date; the document's own ("here is your invoice / estimate") when it's about not being opened or
 * an estimate running out.
 */
export const followUpIsReminder = (kind: FollowUpKind): boolean => kind === "due_soon" || kind === "due" || kind === "overdue";

/** WhatsApp when the client agreed and the template is approved; else email, else text. */
export async function bestChannel(doc: Doc, reminder = false): Promise<Channel | null> {
  if (doc.customer.phone && whatsappConfigured() && waTemplate(doc, reminder) && (await clientAgreedToWhatsApp(doc.id))) return "whatsapp";
  if (doc.customer.email && emailConfigured()) return "email";
  if (doc.customer.phone && smsConfigured()) return "sms";
  return null;
}

/** How many lines of work the email lists before it points to the PDF for the rest. */
export const EMAIL_ITEMS = 8;

/**
 * The email a client gets: its subject, the plain-text version, and the designed one
 * (lib/email/template.ts). `logo` says the business has one, so its picture goes on top; without it
 * the business's initials do. Every amount here is worked out from the document, never typed.
 */
export function emailContent(doc: Doc, base: string, opts: { reminder?: boolean; followUp?: FollowUpKind; today: string; logo?: boolean }) {
  const t = dict(doc.lang);
  const es = doc.lang === "es";
  const due = amountDueCents(doc, opts.today);
  const amount = formatMoney(opts.reminder ? due : doc.totalCents, doc.lang);
  const link = publicUrl(doc, base);
  const title = `${docTitle(doc)} ${doc.number}`;
  const f = opts.followUp;
  const of = es ? `${title} de ${doc.business.name}` : `${title} from ${doc.business.name}`;
  const subject = f
    ? f === "due_soon" ? (es ? `Vence mañana: ${of}` : `Due tomorrow: ${of}`)
      : f === "due" ? (es ? `Vence hoy: ${of}` : `Due today: ${of}`)
      : f === "overdue" ? (es ? `Recordatorio: ${of}` : `Reminder: ${of}`)
      : f === "expiring" ? (es ? `Válido hasta el ${formatDate(doc.dueDate, "es")}: ${of}` : `Valid until ${formatDate(doc.dueDate, "en")}: ${of}`)
      : `${title} — ${doc.business.name}`
    : opts.reminder
    ? es
      ? `Recordatorio: ${title} de ${doc.business.name}`
      : `Reminder: ${title} from ${doc.business.name}`
    : `${title} — ${doc.business.name}`;
  const followLine = f ? followUpLine(doc, f, due) : "";
  const intro = f
    ? followLine.charAt(0).toUpperCase() + followLine.slice(1)
    : opts.reminder
    ? es
      ? `Le recordamos que la ${title.toLowerCase()} por ${amount} venció el ${formatDate(doc.dueDate, "es")}.`
      : `This is a reminder that ${title.toLowerCase()} for ${amount} was due on ${formatDate(doc.dueDate, "en")}.`
    : doc.kind === "estimate"
      ? es
        ? `Adjuntamos el estimado ${doc.number} por ${amount}.`
        : `Attached is estimate ${doc.number} for ${amount}.`
      : es
        ? `Adjuntamos la factura ${doc.number} por ${amount}, con vencimiento el ${formatDate(doc.dueDate, "es")}.`
        : `Attached is invoice ${doc.number} for ${amount}, due ${formatDate(doc.dueDate, "en")}.`;
  const greeting = es ? `Hola ${doc.customer.name},` : `Hi ${doc.customer.name},`;
  // An invoice's button goes straight to the ways to pay; an estimate's to read and accept it.
  const payable = doc.kind === "invoice" && due > 0;
  const cta = payable ? (es ? "Ver y pagar la factura" : "View and pay the invoice") : es ? "Ver en línea" : "View online";
  const href = payable ? `${link}#pagar` : link;
  const ways = payable ? paymentLines(doc) : [];
  const waysTitle = es ? "Formas de pago:" : "Ways to pay:";
  // Where the work is done, when the document says so: a line here and a row in the card.
  const jobAt = doc.jobAddress ? `${t.jobAt}: ${doc.jobAddress}` : "";
  const text = [greeting, "", intro, ...(jobAt ? ["", jobAt] : []), "", `${cta}: ${href}`, ...(ways.length ? ["", waysTitle, ...ways.map((w) => `- ${w}`)] : []), "", t.thankYou, doc.business.name].join("\n");
  const home = base.replace(/\/$/, "");
  const late = doc.kind === "invoice" && doc.status !== "paid" && doc.status !== "void" ? lateFeeCents(doc, opts.today) : 0;
  const pastDue = doc.kind === "invoice" && doc.dueDate < opts.today;
  const money = (cents: number) => formatMoney(cents, doc.lang);
  const status: ClientEmail["status"] =
    f === "due_soon" ? { text: es ? "Vence mañana" : "Due tomorrow", tone: "sun" }
    : f === "due" ? { text: es ? "Vence hoy" : "Due today", tone: "sun" }
    : f === "overdue" || (opts.reminder && pastDue) ? { text: es ? "Vencida" : "Past due", tone: "bad" }
    : undefined;
  const shown = doc.items.slice(0, EMAIL_ITEMS);
  const left = doc.items.length - shown.length;
  const totalRows: [string, string][] = [];
  if (doc.taxCents > 0 || late > 0) totalRows.push([t.subtotal, money(doc.subtotalCents)]);
  if (doc.taxCents > 0) totalRows.push([`${t.tax} (${doc.taxRate}%)`, money(doc.taxCents)]);
  if (late > 0) totalRows.push([t.lateCharge, money(late)]);
  totalRows.push([payable ? t.amountDue : t.total, money(payable ? due : doc.totalCents)]);
  const html = clientEmail({
    lang: doc.lang,
    preheader: intro,
    business: {
      name: doc.business.name,
      logoUrl: opts.logo ? `${link}/logo` : undefined,
      lines: [[doc.business.ownerName, doc.business.phone ? displayPhone(doc.business.phone) : ""].filter(Boolean).join(" · "), doc.business.email].filter(Boolean),
    },
    status,
    greeting,
    intro,
    card: {
      label: payable ? t.amountDue : t.total,
      amount: money(payable ? due : doc.totalCents),
      rows: [
        [docTitle(doc), doc.number],
        [t.issued, shortDate(doc.issueDate, doc.lang)],
        [doc.kind === "estimate" ? t.validUntil : pastDue ? (es ? "Venció" : "Was due") : t.due, shortDate(doc.dueDate, doc.lang)],
        ...(late > 0 ? [[t.lateCharge, money(late)] as [string, string]] : []),
        ...(doc.jobAddress ? [[t.jobAt, doc.jobAddress] as [string, string]] : []),
      ],
    },
    detail: {
      title: es ? "Detalle" : "Details",
      items: shown.map((i) => ({
        name: i.description,
        note: i.quantity !== 1 ? `${i.quantity} × ${money(i.unitPriceCents)}` : undefined,
        amount: money(lineTotalCents(i)),
      })),
      more: left > 0 ? (es ? `y ${left} más en el PDF adjunto` : `and ${left} more in the attached PDF`) : undefined,
      totals: totalRows,
    },
    cta: { label: cta, href },
    attached: es ? "El PDF va adjunto a este correo." : "The PDF is attached to this email.",
    ways: ways.length ? { title: es ? "Formas de pago" : "Ways to pay", lines: ways } : undefined,
    thanks: t.thankYou,
    // Replies go to the business only when it has an email (it is the reply-to).
    reply: doc.business.email
      ? es ? `¿Preguntas? Responda a este correo y le llega a ${doc.business.name}.` : `Questions? Reply to this email and it reaches ${doc.business.name}.`
      : undefined,
    sentWith: { text: es ? "Enviado con Loro AI" : "Sent with Loro AI", href: home, icon: `${home}/brand/icon-192.png` },
  });
  return { subject, text, html };
}

/**
 * Sends a document (or a reminder) by email or text. On success the document becomes "sent";
 * every attempt, good or bad, is written to its history with the provider's real answer.
 */
export async function deliver(
  doc: Doc,
  channel: Channel,
  base: string,
  opts: { reminder?: boolean; followUp?: FollowUpKind; scheduled?: boolean; today?: string } = {},
): Promise<DeliverResult> {
  if (doc.status === "void" || doc.status === "paid") return { ok: false, reason: "closed" };
  // The public demo never emails or texts anyone, whatever keys it has.
  if (isDemo()) return { ok: false, reason: "demo" };
  const today = opts.today ?? todayIso();
  // What the history calls it. A follow-up and a scheduled send keep one name each and say how and
  // to whom in the detail ("due_soon:sms:+1703…", "email:maria@…"); the others carry the channel.
  const kind = opts.followUp ? "follow_up" : opts.scheduled ? "sent_scheduled" : `${opts.reminder ? "reminder" : "sent"}_${channel}`;
  const detailFor = (to: string) => (opts.followUp ? `${opts.followUp}:${channel}:${to}` : opts.scheduled ? `${channel}:${to}` : to);
  // The reminder wording and template: a manual reminder, or a follow-up about the due date.
  const asReminder = Boolean(opts.reminder) || (opts.followUp ? followUpIsReminder(opts.followUp) : false);
  let outcome;
  if (channel === "email") {
    if (!emailConfigured()) return { ok: false, reason: "setup" };
    if (!doc.customer.email) return { ok: false, reason: "no_recipient" };
    const logo = await getLogo(doc.accountId);
    const content = emailContent(doc, base, { reminder: opts.reminder, followUp: opts.followUp, today, logo: Boolean(logo) });
    const pdf = await renderPdf(doc, { logo, today });
    outcome = await sendEmail({
      to: doc.customer.email,
      replyTo: doc.business.email,
      fromName: doc.business.name,
      ...content,
      attachment: { filename: `${doc.number}.pdf`, content: pdf },
      documentId: doc.id,
    });
    // Resend's email id: its delivered / opened / bounced events come back with it.
    if (outcome.ok) await recordEvent(doc.id, kind, detailFor(doc.customer.email), outcome.id);
  } else if (channel === "whatsapp") {
    const template = waTemplate(doc, asReminder);
    if (!whatsappConfigured() || !template) return { ok: false, reason: "setup" };
    if (!doc.customer.phone) return { ok: false, reason: "no_recipient" };
    if (!(await clientAgreedToWhatsApp(doc.id))) return { ok: false, reason: "no_consent" };
    outcome = await sendWhatsApp(doc.customer.phone, {
      template: {
        ...template,
        params: [
          doc.customer.name.split(" ")[0] || doc.customer.name,
          doc.business.name,
          doc.number,
          formatMoney(asReminder ? amountDueCents(doc, today) : doc.totalCents, doc.lang),
          publicUrl(doc, base),
        ],
      },
    });
    if (outcome.ok) await recordEvent(doc.id, kind, detailFor(doc.customer.phone));
  } else {
    if (!smsConfigured()) return { ok: false, reason: "setup" };
    if (!doc.customer.phone) return { ok: false, reason: "no_recipient" };
    const body = smsBody(doc, base, { reminder: opts.reminder, followUp: opts.followUp, dueCents: amountDueCents(doc, today) });
    outcome = await sendSms(doc.customer.phone, body);
    if (outcome.ok) await recordEvent(doc.id, kind, detailFor(doc.customer.phone));
  }
  if (!outcome.ok) {
    await recordEvent(doc.id, `${kind}_failed`, outcome.detail);
    return { ok: false, reason: "failed" };
  }
  await recordUsage(doc.accountId, channel);
  if (opts.followUp) await markFollowedUp(doc.id, opts.followUp, today);
  else if (opts.reminder) await markReminded(doc.id);
  else await markSent(doc.id);
  return { ok: true };
}

/** The address printed in links: APP_URL, else Vercel's production address, else this request. */
export function appBase(requestUrl?: string): string {
  if (process.env.APP_URL) return process.env.APP_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return requestUrl ? new URL(requestUrl).origin : "http://localhost:3000";
}
