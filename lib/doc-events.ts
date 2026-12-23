// A document's history in words: what each event kind is called in Spanish and English, and the
// one line shown for it. The document page and the phone app's API read the same lines.
import { formatMoney } from "./money";
import type { Lang } from "./types";

export const EVENT_LABELS: Record<string, [string, string]> = {
  created: ["Creada", "Created"],
  edited: ["Editada", "Edited"],
  sent_email: ["Enviada por correo a", "Emailed to"],
  sent_sms: ["Enviada por SMS a", "Texted to"],
  reminder_email: ["Recordatorio por correo a", "Reminder emailed to"],
  reminder_sms: ["Recordatorio por SMS a", "Reminder texted to"],
  sent_email_failed: ["Falló el correo", "Email failed"],
  sent_sms_failed: ["Falló el SMS", "Text failed"],
  sent_whatsapp: ["Enviada por WhatsApp a", "Sent on WhatsApp to"],
  reminder_whatsapp: ["Recordatorio por WhatsApp a", "Reminder on WhatsApp to"],
  sent_whatsapp_failed: ["Falló el WhatsApp", "WhatsApp failed"],
  reminder_whatsapp_failed: ["Falló el recordatorio por WhatsApp", "Reminder on WhatsApp failed"],
  whatsapp_created: ["Hecha por WhatsApp por", "Made on WhatsApp by"],
  shared_whatsapp: ["Enviada desde el WhatsApp de", "Sent from the WhatsApp of"],
  client_replied_whatsapp: ["El cliente respondió por WhatsApp:", "The client replied on WhatsApp:"],
  reminder_email_failed: ["Falló el recordatorio por correo", "Reminder email failed"],
  reminder_sms_failed: ["Falló el recordatorio por SMS", "Reminder text failed"],
  paid: ["Marcada pagada", "Marked paid"],
  unpaid: ["Marcada no pagada / enviada", "Marked unpaid / sent"],
  void: ["Anulada", "Voided"],
  accepted: ["Aceptado", "Accepted"],
  accepted_by_customer: ["El cliente lo aceptó", "The customer accepted it"],
  paid_online: ["Pagada en línea:", "Paid online:"],
  payment_processing: ["Pago bancario en proceso", "Bank payment processing"],
  payment_failed: ["El pago bancario falló", "Bank payment failed"],
  viewed: ["👀 El cliente la abrió", "👀 The client opened it"],
  email_delivered: ["El correo llegó a", "The email reached"],
  email_opened: ["📧 El cliente abrió el correo", "📧 The client opened the email"],
  email_clicked: ["El cliente tocó el enlace del correo", "The client tapped the email's link"],
  email_bounced: ["⚠️ El correo rebotó:", "⚠️ The email bounced:"],
  email_complained: ["El cliente marcó el correo como spam", "The client marked the email as spam"],
};

/** What the kind is called; a kind nobody named yet is shown as it is. */
export const eventLabel = (kind: string, lang: Lang): string => (EVENT_LABELS[kind] ?? [kind, kind])[lang === "es" ? 0 : 1];

/**
 * What goes after the label: who it was sent to, the number, the client's words. A failure's detail
 * is the provider's raw error, so it is never shown; an online payment's detail is cents.
 */
export function eventDetail(e: { kind: string; detail: string }, lang: Lang): string {
  if (e.kind.endsWith("failed")) return "";
  if (e.kind === "paid_online") return formatMoney(Number(e.detail), lang);
  return e.detail;
}

/** The whole line for one event, in one language. */
export const eventText = (e: { kind: string; detail: string }, lang: Lang): string =>
  `${eventLabel(e.kind, lang)} ${eventDetail(e, lang)}`.trim();
