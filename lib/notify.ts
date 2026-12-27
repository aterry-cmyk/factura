import { after } from "next/server";
import { sql } from "./db";
import { formatMoney } from "./money";
import { sendPush, pushConfigured, type Push } from "./push/apns";
import { sendWhatsApp, whatsappConfigured } from "./whatsapp/telnyx";
import type { DocKind, Lang } from "./types";

// Telling the business what happened to its invoices and estimates: a notification on their iPhones
// and, when they wrote to Loro on WhatsApp in the last 24 hours (WhatsApp's rule for free messages),
// a WhatsApp from Loro too. Only real events, from the document's history.

export type Notice = "sent" | "reminder" | "follow_up" | "schedule_failed" | "viewed" | "email_opened" | "bounced" | "accepted" | "paid" | "payment_failed" | "replied";

/** Which history entries are worth telling him about. */
export function noticeFor(eventKind: string): Notice | null {
  if (/^sent_(email|sms|whatsapp)$/.test(eventKind)) return "sent";
  if (/^reminder_(email|sms|whatsapp)$/.test(eventKind)) return "reminder";
  if (eventKind === "sent_scheduled") return "sent";
  if (eventKind === "follow_up") return "follow_up";
  if (eventKind === "schedule_failed") return "schedule_failed";
  const m: Record<string, Notice> = {
    viewed: "viewed",
    email_opened: "email_opened",
    email_bounced: "bounced",
    accepted_by_customer: "accepted",
    paid_online: "paid",
    payment_failed: "payment_failed",
    client_replied_whatsapp: "replied",
  };
  return m[eventKind] ?? null;
}

/** WhatsApp only for what the client did; his own sends and reminders are a notification, not a chat message. */
const CHAT_WORTHY: Notice[] = ["viewed", "email_opened", "bounced", "accepted", "paid", "payment_failed"];

export interface NoticeDoc {
  id: string;
  kind: DocKind;
  number: string;
  customer: string;
  totalCents: number;
  viewCount: number;
}

const CHANNEL: Record<string, [string, string]> = {
  email: ["por correo", "by email"],
  sms: ["por mensaje de texto", "by text"],
  whatsapp: ["por WhatsApp", "on WhatsApp"],
};

export function noticeText(n: Notice, eventKind: string, detail: string, d: NoticeDoc, lang: Lang): Push {
  const es = lang === "es";
  const what = d.kind === "invoice" ? (es ? `la factura ${d.number}` : `invoice ${d.number}`) : es ? `el estimado ${d.number}` : `estimate ${d.number}`;
  const What = what.charAt(0).toUpperCase() + what.slice(1);
  const who = d.customer || (es ? "Tu cliente" : "Your client");
  const amount = formatMoney(d.totalCents, lang);
  // A scheduled send and a follow-up say how they went in the detail ("email:…", "due:sms:…").
  const how = eventKind === "sent_scheduled" ? detail.split(":")[0] : eventKind === "follow_up" ? detail.split(":")[1] : eventKind.split("_").pop();
  const via = CHANNEL[how ?? ""] ?? ["", ""];
  const url = `/documents/${d.id}`;
  switch (n) {
    case "sent":
      return { title: es ? `${What} enviada` : `${What} sent`, body: es ? `${What} (${amount}) le llegó a ${who} ${via[0]}.` : `${What} (${amount}) went to ${who} ${via[1]}.`, url };
    case "reminder":
      return { title: es ? "Recordatorio enviado" : "Reminder sent", body: es ? `Le recordé a ${who} ${what} ${via[0]}.` : `I reminded ${who} about ${what} ${via[1]}.`, url };
    case "follow_up":
      return {
        title: es ? "Loro le escribió a tu cliente" : "Loro wrote to your client",
        body: es
          ? `Loro le recordó a ${who} ${d.kind === "invoice" ? `su factura ${d.number}` : `su estimado ${d.number}`} ${via[0]}.`.replace(/ \.$/, ".")
          : `Loro reminded ${who} about ${what} ${via[1]}.`.replace(/ \.$/, "."),
        url,
      };
    case "schedule_failed":
      return {
        title: es ? "No se pudo mandar" : "It couldn't be sent",
        body: es ? `No pude mandar ${what} a ${who}. ${d.kind === "invoice" ? "Ábrela y mándala tú." : "Ábrelo y mándalo tú."}` : `I couldn't send ${what} to ${who}. Open it and send it yourself.`,
        url,
      };
    case "viewed": {
      const again = d.viewCount > 1;
      return {
        title: es ? `👀 ${who} abrió ${what}` : `👀 ${who} opened ${what}`,
        body: again
          ? es ? `La está viendo otra vez (${d.viewCount}ª vez). ${amount}.` : `Looking at it again (${d.viewCount} times). ${amount}.`
          : es ? `Acaba de abrirla por primera vez. ${amount}.` : `Just opened it for the first time. ${amount}.`,
        url,
      };
    }
    case "email_opened":
      return { title: es ? `📧 ${who} abrió tu correo` : `📧 ${who} opened your email`, body: es ? `El correo de ${what} (${amount}).` : `The email with ${what} (${amount}).`, url };
    case "bounced":
      return { title: es ? "⚠️ El correo no llegó" : "⚠️ The email bounced", body: es ? `El correo de ${what} a ${detail || who} rebotó. Revisa la dirección.` : `The email with ${what} to ${detail || who} bounced. Check the address.`, url };
    case "accepted":
      return { title: es ? `✅ ${who} aceptó ${what}` : `✅ ${who} accepted ${what}`, body: es ? `${amount}. Ya puedes hacer la factura.` : `${amount}. You can invoice it now.`, url };
    case "paid": {
      const paid = Number(detail) > 0 ? formatMoney(Number(detail), lang) : amount;
      return { title: es ? `💰 ${who} pagó` : `💰 ${who} paid`, body: es ? `Recibiste ${paid} por ${what}.` : `You got ${paid} for ${what}.`, url };
    }
    case "payment_failed":
      return { title: es ? "El pago no se completó" : "A payment didn't go through", body: es ? `El pago de ${who} para ${what} falló.` : `${who}'s payment for ${what} failed.`, url };
    case "replied":
      return { title: es ? `💬 ${who} respondió` : `💬 ${who} replied`, body: `${What}: «${detail.slice(0, 160)}»`, url };
  }
}

/** A client looking again and again: tell him the first three visits, then stop. */
const tooMany = (n: Notice, d: NoticeDoc) => n === "viewed" && d.viewCount > 3;

/** Sends the notice for one history entry. Never throws; failures go to the log. */
export async function notifyEvent(documentId: string, eventKind: string, detail: string): Promise<void> {
  const n = noticeFor(eventKind);
  if (!n || (!pushConfigured() && !whatsappConfigured())) return;
  const [r] = await sql()`select d.id, d.kind, d.number, d.customer->>'name' as customer, d.total_cents, d.view_count, d.account_id, s.lang
    from documents d left join settings s on s.account_id = d.account_id where d.id = ${documentId}`;
  if (!r?.account_id) return;
  const doc: NoticeDoc = { id: String(r.id), kind: r.kind === "estimate" ? "estimate" : "invoice", number: String(r.number), customer: String(r.customer ?? ""), totalCents: Number(r.total_cents), viewCount: Number(r.view_count) };
  if (tooMany(n, doc)) return;
  const lang: Lang = r.lang === "en" ? "en" : "es";
  const push = noticeText(n, eventKind, detail, doc, lang);
  const jobs: Promise<unknown>[] = [];

  if (pushConfigured()) {
    const devices = await sql()`select p.token from push_devices p
      join memberships m on m.user_id = p.user_id and m.account_id = p.account_id where p.account_id = ${r.account_id}`;
    const tokens = devices.map((d) => String(d.token));
    jobs.push(
      sendPush(tokens, push).then(async (results) => {
        const gone = results.filter((x) => x.gone).map((x) => x.token);
        if (gone.length) await sql()`delete from push_devices where token in ${sql()(gone)}`;
        for (const x of results) if (!x.ok && !x.gone) console.error("[push]", x.detail);
      }),
    );
  }

  if (whatsappConfigured() && CHAT_WORTHY.includes(n)) {
    // Only people who wrote to Loro in the last 24 hours: after that WhatsApp needs a template.
    const phones = await sql()`select l.phone from whatsapp_links l
      join memberships m on m.user_id = l.user_id and m.account_id = l.account_id
      where l.account_id = ${r.account_id} and l.verified_at is not null and l.last_inbound_at > now() - interval '23 hours 30 minutes'`;
    const base = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
    const body = `*${push.title}*\n${push.body}${base ? `\n\n${base}${push.url}` : ""}`;
    for (const p of phones)
      jobs.push(sendWhatsApp(String(p.phone), { body }).then((x) => { if (!x.ok) console.error("[notify whatsapp]", x.detail); }));
  }
  await Promise.allSettled(jobs);
}

/** After the response when there is one (a page or webhook doesn't wait on Apple), else right away. */
export async function queueNotice(documentId: string, eventKind: string, detail: string): Promise<void> {
  if (!noticeFor(eventKind)) return;
  const run = () => notifyEvent(documentId, eventKind, detail).catch((err) => console.error("[notify]", err));
  try {
    after(run);
  } catch {
    await run();
  }
}
