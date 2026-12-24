import type { FollowUp } from "../ai/parse";
import { formatMoney, totals } from "../money";
import type { DocKind, Lang, LineItem } from "../types";

// Everything Loro writes in a WhatsApp conversation, and how it reads short replies. Pure, so the
// wording and the reading are tested without Telnyx or a database.

export type Choice = "send" | "edit" | "cancel" | "yes" | "help" | "new" | "pdf" | null;

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();

/** A short reply as a choice: "1", "enviar", "Send it", "sí"… Anything longer is his words, not a choice. */
export function readChoice(text: string): Choice {
  const t = norm(text);
  // "Mándame el PDF", "send me the pdf", "el pdf otra vez": the PDF of the draft (or the last one).
  if (/\bpdf\b/.test(t) && t.split(" ").length <= 7) return "pdf";
  if (!t || t.split(" ").length > 4) return null;
  if (/^(1|enviar|enviala|envialo|mandala|mandalo|manda|envia|send|send it)$/.test(t)) return "send";
  if (/^(2|editar|edit|cambiar|change)$/.test(t)) return "edit";
  if (/^(3|cancelar|cancela|cancel|borrar|borrala|no la mandes|stop)$/.test(t)) return "cancel";
  if (/^(si|sí|yes|ok|okay|dale|correcto|de acuerdo|asi esta bien|esta bien|bien|perfecto|y|s)$/.test(t)) return "yes";
  if (/^(ayuda|help|menu|\?)$/.test(t)) return "help";
  if (/^(nuevo|nueva|new|empezar|empezar de nuevo|start over)$/.test(t)) return "new";
  return null;
}

/** "2" for a question with options → that option; otherwise his own words. */
export function answerFor(text: string, q: FollowUp): string {
  const n = /^\s*(\d{1,2})\s*$/.exec(text);
  if (n) {
    const i = Number(n[1]) - 1;
    if (i >= 0 && i < q.options.length) return q.options[i];
  }
  return text.trim().slice(0, 200);
}

export function questionText(q: FollowUp, index: number, total: number, lang: Lang): string {
  const head = total > 1 ? `(${index + 1}/${total}) ` : "";
  const opts = q.options.map((o, i) => `${i + 1}. ${o}`).join("\n");
  const how = lang === "es" ? "Responde con el número, o dímelo con tus palabras." : "Reply with the number, or in your own words.";
  return `${head}${q.question}\n${opts}\n\n${how}`;
}

const kindWord = (kind: DocKind, lang: Lang) =>
  kind === "invoice" ? (lang === "es" ? "Factura" : "Invoice") : lang === "es" ? "Estimado" : "Estimate";

/** One line of the document as a chat shows it: the title, what the work was, and what it costs. */
function line(i: LineItem & { needsConfirm?: boolean }, lang: Lang, price = true): string {
  const qty = i.quantity === 1 ? "" : `${i.quantity} × `;
  const mark = i.needsConfirm ? (lang === "es" ? " (sugerido)" : " (suggested)") : "";
  const cost = `${qty}${formatMoney(i.unitPriceCents, lang)}${mark}`;
  // Without a detail it is the short line it always was.
  if (!i.detail) return price ? `• ${i.description}: ${cost}` : `• ${i.description}`;
  return [`*${i.description}*`, i.detail, ...(price ? [cost] : [])].join("\n");
}

function lines(items: (LineItem & { needsConfirm?: boolean })[], lang: Lang): string {
  return items.map((i) => line(i, lang)).join(items.some((i) => i.detail) ? "\n\n" : "\n");
}

/** How Loro wrote his work, before there is a document: the wording, and only the prices he said. */
export function wordingText(items: (LineItem & { needsConfirm?: boolean })[], lang: Lang): string {
  return items.map((i) => line(i, lang, !i.needsConfirm)).join(items.some((i) => i.detail) ? "\n\n" : "\n");
}

/** Suggested prices are never used until he says yes or gives the right one. */
export function pricesText(p: { kind: DocKind; customerName: string; items: (LineItem & { needsConfirm: boolean })[] }, lang: Lang): string {
  const who = p.customerName ? ` — ${p.customerName}` : "";
  const total = formatMoney(totals(p.items, 0).subtotalCents, lang);
  const gap = p.items.some((i) => i.detail) ? "\n\n" : "\n";
  const one = p.items.filter((i) => i.needsConfirm).length === 1;
  return lang === "es"
    ? `${kindWord(p.kind, "es")}${who}${gap}${lines(p.items, "es")}${gap}Subtotal: ${total}\n\n${one ? "No me dijiste el precio, así que te sugerí uno. ¿Está bien?" : "No me dijiste algunos precios, así que te sugerí unos. ¿Están bien?"} Responde *SÍ* para usar${one ? "lo" : "los"}, o dime cuánto cobras.`
    : `${kindWord(p.kind, "en")}${who}${gap}${lines(p.items, "en")}${gap}Subtotal: ${total}\n\n${one ? "You didn't say the price, so I suggested one. Is it right?" : "You didn't say some prices, so I suggested them. Are they right?"} Reply *YES* to use ${one ? "it" : "them"}, or tell me what you charge.`;
}

type DraftShown = { kind: DocKind; number: string; customerName: string; items: LineItem[]; totalCents: number; taxCents: number };

function draftLines(d: DraftShown, lang: Lang): string {
  const head = `📝 ${kindWord(d.kind, lang)} ${d.number} — ${d.customerName}`;
  const sums = [...(d.taxCents ? [`${lang === "es" ? "Impuesto" : "Tax"}: ${formatMoney(d.taxCents, lang)}`] : []), `*Total: ${formatMoney(d.totalCents, lang)}*`].join("\n");
  // Lines with their sentences get air between them; short lines stay a tight list.
  const gap = d.items.some((i) => i.detail) ? "\n\n" : "\n";
  return [head, lines(d.items, lang), sums].join(gap);
}

export function draftText(d: DraftShown & { link: string }, lang: Lang): string {
  return lang === "es"
    ? `${draftLines(d, "es")}\n\nLa guardé como borrador. Nada se le envía al cliente hasta que tú digas.\n1. Enviar al cliente\n2. Editar en la app: ${d.link}\n3. Cancelar\n\nO dime qué le cambio, con tus palabras: «hazla más corta», «ponle 500».`
    : `${draftLines(d, "en")}\n\nSaved as a draft. Nothing goes to the client until you say so.\n1. Send to the client\n2. Edit in the app: ${d.link}\n3. Cancel\n\nOr tell me what to change, in your own words: "make it shorter", "make it 500".`;
}

/** After a change he asked for: what changed, and the draft as it reads now. No menu again. */
export function revisedText(d: DraftShown & { summary: string }, lang: Lang): string {
  return `${d.summary}\n\n${draftLines(d, lang)}`;
}

// ---- Words that settle something without a reading ----

const DOC_WORD = /\b(factura|facturas|invoice|estimado|estimate|presupuesto|cotizacion|quote)\b/;

/**
 * "Factura para Ana, pintar la cocina, 2,200": he named the document and said enough to be a job,
 * and it isn't a question. Nothing to wonder about, so Loro goes straight to writing it.
 */
export function explicitJob(text: string): boolean {
  const t = norm(text);
  return DOC_WORD.test(t) && t.split(" ").length >= 4 && !/[?¿]/.test(text);
}

/** A thank-you and nothing else. */
export function isThanks(text: string): boolean {
  return /^(muchas |mil |ok |okay |perfecto |listo |genial )?(gracias|thanks|thank you|thx|ty)( loro| amigo| bro| hermano| man)?( muchas)?$/.test(norm(text));
}

/** His own word for sending: Loro never sends to a client on a guess. */
export const asksToSend = (text: string): boolean => /\b(envi\w*|mand\w*|send\w*|share|compart\w*|pasasel\w*|pasal\w*)\b/.test(norm(text));

/** His own word for cancelling a draft. */
export const asksToCancel = (text: string): boolean => /\b(cancel\w*|borr\w*|elimin\w*|anul\w*|delete|void|descart\w*|discard|quital\w*)\b/.test(norm(text));

export const help = (lang: Lang, business: string): string =>
  lang === "es"
    ? `Soy Loro, de ${business}. Mándame una nota de voz o escríbeme, por ejemplo:\n"Factura para Juan Pérez, pintura exterior, 1,200, ya me dio 400 de depósito."\n\nTe muestro el borrador y nada se envía hasta que tú digas *Enviar*. Escribe *nuevo* para empezar otra vez.`
    : `I'm Loro, for ${business}. Send me a voice note or a message, for example:\n"Invoice for John Smith, exterior painting, 1,200, he already paid a 400 deposit."\n\nI show you the draft and nothing is sent until you say *Send*. Type *new* to start over.`;

/** For a number that isn't linked: nothing about any business, not even whether one exists. */
export const notLinked = (): string =>
  "Este número no está conectado a una cuenta de Loro. Conéctalo en la app: Ajustes → WhatsApp.\n\nThis number isn't connected to a Loro account. Connect it in the app: Settings → WhatsApp.";

/** The message a contractor sends from his own WhatsApp (way 2): his words, with the link. */
export function shareText(d: { kind: DocKind; number: string; customerName: string; business: string; amount: string; link: string }, lang: Lang): string {
  const first = d.customerName.split(" ")[0] || "";
  if (lang === "es")
    return d.kind === "invoice"
      ? `Hola ${first}, te mando la factura ${d.number} de ${d.business} por ${d.amount}. Aquí la puedes ver y pagar: ${d.link}`
      : `Hola ${first}, te mando el estimado ${d.number} de ${d.business} por ${d.amount}. Aquí lo puedes ver y aceptar: ${d.link}`;
  return d.kind === "invoice"
    ? `Hi ${first}, here's invoice ${d.number} from ${d.business} for ${d.amount}. You can view and pay it here: ${d.link}`
    : `Hi ${first}, here's estimate ${d.number} from ${d.business} for ${d.amount}. You can view and accept it here: ${d.link}`;
}

/** wa.me link that opens his WhatsApp with the message written to this client. */
export function waMeLink(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

/** A phone number or an email inside his reply ("su cel es 703 555 0123"). */
export function contactIn(text: string): { phone: string; email: string } {
  const email = /[^\s@]+@[^\s@]+\.[^\s@]+/.exec(text)?.[0]?.toLowerCase().replace(/[.,;]+$/, "") ?? "";
  const digits = (/(\+?1?[\s.-]?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})/.exec(text)?.[1] ?? "").replace(/\D/g, "");
  const phone = digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith("1") ? `+${digits}` : "";
  return { phone, email };
}

/** sms: link that opens his text messages with the code written to Loro's number (iPhone and Android). */
export const smsLink = (number: string, body: string): string => `sms:${number}?&body=${encodeURIComponent(body)}`;
