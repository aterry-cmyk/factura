import { errorText } from "../error-text";
import { blockForCtx, recordUsage } from "../accounts";
import { parseRequest, type AiClient, type FollowUp, type ParsedRequest } from "../ai/parse";
import type { DetailAnswer } from "../ai/prompts/parse-request";
import { sql } from "../db";
import { appBase, bestChannel, deliver, type Channel } from "../deliver";
import { publicUrl } from "../document-text";
import { formatMoney, todayIso } from "../money";
import { listPrices } from "../my-prices-store";
import { blockMessage, type AccountStatus, type PlanId } from "../plans";
import { catalog, createDocument, findCustomers, getDocument, getSettings, recordEvent, saveDefaults, setStatus } from "../store";
import type { Doc, Lang, Settings } from "../types";
import { validateDraft } from "../validate";
import type { WaLink } from "./links";
import { pdfLink } from "./pdf-link";
import { answerFor, contactIn, draftText, help, pricesText, questionText, readChoice, shareText, waMeLink } from "./text";

// One WhatsApp conversation with a linked person. It runs the same reading as the app's microphone
// (parseRequest: his prices, his catalog, the same checks), asks the same follow-up questions one at
// a time, never uses a suggested price he hasn't accepted, saves a DRAFT, and sends nothing to a
// client until he answers "Send". What it's waiting for lives in whatsapp_threads.

type State =
  | { step: "idle" }
  | { step: "questions"; transcript: string; questions: FollowUp[]; answers: string[] }
  | { step: "prices"; transcript: string; answers: DetailAnswer[]; parsed: ParsedRequest }
  | { step: "who"; transcript: string; answers: DetailAnswer[]; parsed: ParsedRequest }
  | { step: "decide"; docId: string }
  | { step: "contact"; docId: string };

/** A conversation left this long starts fresh: "1" a day later shouldn't send last week's draft. */
const STALE_HOURS = 12;

export interface Reply {
  body: string;
  /** A public file to attach (the PDF of the draft), and its name. */
  mediaUrl?: string;
  fileName?: string;
  /** What Loro says out loud when he answers a voice note with one (else the text, cleaned up). */
  say?: string;
}

export interface FlowDeps {
  ai?: AiClient;
  base?: string;
  today?: string;
}

async function loadState(link: WaLink): Promise<State> {
  const [r] = await sql()`select state, updated_at from whatsapp_threads where phone = ${link.phone} and user_id = ${link.userId}`;
  if (!r) return { step: "idle" };
  if (Date.now() - new Date(r.updated_at as string).getTime() > STALE_HOURS * 3_600_000) return { step: "idle" };
  const st = r.state as State;
  return st && typeof st === "object" && "step" in st ? st : { step: "idle" };
}

async function saveState(link: WaLink, st: State): Promise<void> {
  await sql()`insert into whatsapp_threads (phone, user_id, account_id, state, updated_at)
    values (${link.phone}, ${link.userId}, ${link.accountId}, ${sql().json(st as never)}, now())
    on conflict (phone) do update set user_id = excluded.user_id, account_id = excluded.account_id,
      state = excluded.state, updated_at = now()`;
}

async function accountOf(accountId: string): Promise<{ accountId: string; plan: PlanId; status: AccountStatus; trialEndsAt: string }> {
  const [a] = await sql()`select id, plan, status, trial_ends_at from accounts where id = ${accountId}`;
  return { accountId, plan: a.plan as PlanId, status: a.status as AccountStatus, trialEndsAt: new Date(a.trial_ends_at as string).toISOString() };
}

const es = (lang: Lang) => lang === "es";

/**
 * His message (typed, or a voice note already turned into text) → Loro's replies.
 * `heard` is null when he sent something Loro can't read (a sticker, a picture for now).
 */
export async function handleMessage(link: WaLink, heard: string | null, deps: FlowDeps = {}): Promise<Reply[]> {
  const settings = await getSettings(link.accountId);
  const lang = settings.lang;
  if (heard === null || !heard.trim())
    return [{ body: es(lang) ? "Por ahora entiendo notas de voz y mensajes de texto. Dime qué factura o estimado quieres hacer." : "For now I understand voice notes and text messages. Tell me what invoice or estimate to make." }];
  const text = heard.trim().slice(0, 5000);
  const choice = readChoice(text);
  let st = await loadState(link);

  if (choice === "help") return [{ body: help(lang, settings.name || link.name) }];
  if (choice === "new") {
    await saveState(link, { step: "idle" });
    return [{ body: es(lang) ? "Listo, empecemos de nuevo. ¿Qué hacemos?" : "OK, starting over. What should we make?" }];
  }

  // "Mándame el PDF": the draft waiting for him, else the last one he made.
  if (choice === "pdf") {
    const docId = st.step === "decide" || st.step === "contact" ? st.docId : await lastDocId(link.accountId);
    const doc = docId ? await getDocument(link.accountId, docId) : null;
    if (!doc) return [{ body: es(lang) ? "Todavía no tengo ninguna factura ni estimado tuyo. Dime cuál hacemos." : "I don't have any invoice or estimate of yours yet. Tell me what to make." }];
    const what = doc.kind === "invoice" ? (es(lang) ? "la factura" : "invoice") : es(lang) ? "el estimado" : "estimate";
    return [{
      body: es(lang) ? `Aquí está el PDF de ${what} ${doc.number} para ${doc.customer.name}.` : `Here's the PDF of ${what} ${doc.number} for ${doc.customer.name}.`,
      mediaUrl: pdfLink(deps.base ?? appBase(), doc),
      fileName: `${doc.number}.pdf`,
      say: es(lang) ? `Aquí tienes el PDF de ${what} ${doc.number}.` : `Here's the PDF of ${what} ${doc.number}.`,
    }];
  }

  // A draft waiting for his decision.
  if (st.step === "decide") {
    if (choice === "send") return sendDraft(link, settings, st.docId, deps);
    if (choice === "edit")
      return [{ body: es(lang) ? `Ábrela aquí para editarla. Cuando termines, responde *1* para enviarla:\n${editLink(st.docId, deps)}` : `Open it here to edit it. When you're done, reply *1* to send it:\n${editLink(st.docId, deps)}` }];
    if (choice === "cancel") {
      await setStatus(link.accountId, st.docId, "void");
      await saveState(link, { step: "idle" });
      return [{ body: es(lang) ? "Cancelada. No se le envió nada al cliente." : "Cancelled. Nothing was sent to the client." }];
    }
    // Anything else is a new request: the draft stays in the app.
    st = { step: "idle" };
  }

  if (st.step === "contact") {
    const c = contactIn(text);
    if (!c.phone && !c.email) {
      if (choice === "cancel") {
        await saveState(link, { step: "idle" });
        return [{ body: es(lang) ? "Ok, la dejé como borrador en la app." : "OK, I left it as a draft in the app." }];
      }
      return [{ body: es(lang) ? "No vi un teléfono de 10 dígitos ni un correo. Mándame uno, o escribe *cancelar*." : "I didn't see a 10-digit phone or an email. Send me one, or type *cancel*." }];
    }
    await setContact(link.accountId, st.docId, c);
    return sendDraft(link, settings, st.docId, deps);
  }

  if (st.step === "questions") {
    const answers = [...st.answers, answerFor(text, st.questions[st.answers.length])];
    if (answers.length < st.questions.length) {
      await saveState(link, { ...st, answers });
      const i = answers.length;
      return [{ body: questionText(st.questions[i], i, st.questions.length, lang) }];
    }
    const given = st.questions.map((q, i) => ({ question: q.question, answer: answers[i] ?? "" })).filter((a) => a.answer);
    return understand(link, settings, st.transcript, given, deps);
  }

  if (st.step === "prices") {
    if (choice === "yes") return makeDraft(link, settings, st.parsed, st.transcript, true, deps);
    if (choice === "cancel") {
      await saveState(link, { step: "idle" });
      return [{ body: es(lang) ? "Ok, no hice nada." : "OK, nothing was made." }];
    }
    // His prices: read again with them, so they count as said.
    const answers = [...st.answers, { question: es(lang) ? "Precios correctos" : "Correct prices", answer: text.slice(0, 200) }];
    return understand(link, settings, st.transcript, answers, deps);
  }

  if (st.step === "who") {
    const parsed = { ...st.parsed, customerName: text.replace(/^(para|for)\s+/i, "").slice(0, 120) };
    return afterParse(link, settings, parsed, st.transcript, st.answers, deps);
  }

  if (choice === "send" || choice === "yes" || choice === "cancel" || choice === "edit")
    return [{ body: es(lang) ? "No tengo nada pendiente. Dime qué factura o estimado quieres hacer." : "There's nothing waiting. Tell me what invoice or estimate to make." }];
  return understand(link, settings, text, undefined, deps);
}

async function lastDocId(accountId: string): Promise<string | null> {
  const [r] = await sql()`select id from documents where account_id = ${accountId} and status <> 'void' order by created_at desc limit 1`;
  return r ? (r.id as string) : null;
}

const editLink = (docId: string, deps: FlowDeps) => `${deps.base ?? appBase()}/documents/${docId}`;

/** The AI reading, with the plan's limits. */
async function understand(link: WaLink, settings: Settings, transcript: string, answers: DetailAnswer[] | undefined, deps: FlowDeps): Promise<Reply[]> {
  const lang = settings.lang;
  const account = await accountOf(link.accountId);
  const block = await blockForCtx(account, "ai");
  if (block) return [{ body: blockMessage(block, lang) ?? "" }];
  const result = await parseRequest({
    transcript,
    lang,
    catalog: await catalog(link.accountId),
    prices: await listPrices(link.accountId),
    today: deps.today ?? todayIso(),
    answers,
    client: deps.ai,
  });
  await recordUsage(link.accountId, "ai_request", 1, result.usage);
  if (!result.ok) {
    await saveState(link, { step: "idle" });
    return [{ body: es(lang) ? "No entendí bien. Dímelo otra vez con cada cosa y su precio, por ejemplo: \"Factura para Ana, pintar la cocina, 2,200\"." : "I didn't quite get that. Say it again with each thing and its price, for example: \"Invoice for Ana, paint the kitchen, 2,200\"." }];
  }
  const p = result.value;
  if (p.questions.length && !answers) {
    await saveState(link, { step: "questions", transcript, questions: p.questions.slice(0, 3), answers: [] });
    const intro = es(lang) ? "Antes de hacerla, unas preguntas:" : "A few questions first:";
    return [{ body: `${intro}\n\n${questionText(p.questions[0], 0, Math.min(3, p.questions.length), lang)}` }];
  }
  return afterParse(link, settings, p, transcript, answers ?? [], deps);
}

async function afterParse(link: WaLink, settings: Settings, p: ParsedRequest, transcript: string, answers: DetailAnswer[], deps: FlowDeps): Promise<Reply[]> {
  const lang = settings.lang;
  if (!p.customerName.trim()) {
    await saveState(link, { step: "who", transcript, answers, parsed: p });
    return [{ body: es(lang) ? "¿Para qué cliente es? Dime su nombre." : "Which client is it for? Tell me their name." }];
  }
  if (p.items.some((i) => i.needsConfirm)) {
    await saveState(link, { step: "prices", transcript, answers, parsed: p });
    return [{ body: pricesText(p, lang) }];
  }
  return makeDraft(link, settings, p, transcript, false, deps);
}

/** His business defaults + the reading → the same checks as the app's form → a numbered draft. */
async function makeDraft(link: WaLink, settings: Settings, p: ParsedRequest, transcript: string, acceptedSuggested: boolean, deps: FlowDeps): Promise<Reply[]> {
  const lang = settings.lang;
  const account = await accountOf(link.accountId);
  const block = await blockForCtx(account, "document");
  if (block) return [{ body: blockMessage(block, lang) ?? "" }];
  const matches = await findCustomers(link.accountId, p.customerName);
  const known = matches.find((c) => c.name.toLowerCase() === p.customerName.toLowerCase()) ?? (matches.length === 1 ? matches[0] : null);
  const raw = {
    kind: p.kind,
    lang,
    customer: known ? { name: known.name, company: known.company, email: known.email, phone: known.phone } : { name: p.customerName, company: "", email: "", phone: "" },
    business: { name: settings.name, ownerName: settings.ownerName, address: settings.address, phone: settings.phone, email: settings.email, website: settings.website },
    items: p.items.map((i) => ({ description: i.description, quantity: i.quantity, unitPriceCents: i.unitPriceCents, source: i.source, basis: i.basis, confirmed: acceptedSuggested || !i.needsConfirm })),
    state: settings.state,
    taxEnabled: settings.taxEnabled,
    taxRate: settings.taxRate,
    dueDays: settings.dueDays,
    reminderDays: p.kind === "invoice" ? settings.reminderDays : 0,
    lateFee: settings.lateFee,
    paymentMethods: settings.paymentMethods,
    notes: p.notes,
    transcript,
  };
  const checked = validateDraft(raw);
  if (!checked.ok) {
    await saveState(link, { step: "idle" });
    const why = checked.errors.map((e) => `• ${errorText(e, lang)}`).join("\n");
    return [{ body: es(lang) ? `No la pude guardar todavía:\n${why}\n\nTermina tus datos en la app (Ajustes) y mándamela otra vez.` : `I couldn't save it yet:\n${why}\n\nFinish your details in the app (Settings) and send it again.` }];
  }
  const doc = await createDocument(link.accountId, checked.value, { today: deps.today ?? todayIso(), model: p.model, promptVersion: p.promptVersion });
  await recordUsage(link.accountId, "document");
  await saveDefaults(link.accountId, checked.value);
  await recordEvent(doc.id, "whatsapp_created", link.name || link.phone);
  await saveState(link, { step: "decide", docId: doc.id });
  const base = deps.base ?? appBase();
  return [
    {
      body: draftText(
        { kind: doc.kind, number: doc.number, customerName: doc.customer.name, items: doc.items, totalCents: doc.totalCents, taxCents: doc.taxCents, link: editLink(doc.id, deps) },
        lang,
      ),
      mediaUrl: pdfLink(base, doc),
      fileName: `${doc.number}.pdf`,
      say: spokenDraft({ kind: doc.kind, number: doc.number, customerName: doc.customer.name, totalCents: doc.totalCents }, lang),
    },
  ];
}

/** The draft, said like a person would: who, what, how much, and the three choices. */
export function spokenDraft(d: { kind: "invoice" | "estimate"; number: string; customerName: string; totalCents: number }, lang: Lang): string {
  const amount = formatMoney(d.totalCents, lang).replace(/\.00$/, "");
  if (lang === "es") {
    const what = d.kind === "invoice" ? `la factura ${d.number}` : `el estimado ${d.number}`;
    const it = d.kind === "invoice" ? "la" : "lo";
    return `Listo. Hice ${what} para ${d.customerName}, por ${amount}. Te mandé el PDF para que ${it} revises. Dime uno para enviar${it}, dos para editar${it}, o tres para cancelar.`;
  }
  const what = d.kind === "invoice" ? `invoice ${d.number}` : `estimate ${d.number}`;
  return `Done. I made ${what} for ${d.customerName}, for ${amount}. I sent you the PDF to check it. Say one to send it, two to edit it, or three to cancel.`;
}

async function setContact(accountId: string, docId: string, c: { phone: string; email: string }): Promise<void> {
  const db = sql();
  const [d] = await db`select customer, customer_id from documents where account_id = ${accountId} and id = ${docId} and status = 'draft'`;
  if (!d) return;
  const customer = { ...(d.customer as Record<string, string>), ...(c.phone ? { phone: c.phone } : {}), ...(c.email ? { email: c.email } : {}) };
  await db`update documents set customer = ${db.json(customer as never)}, updated_at = now() where id = ${docId}`;
  if (d.customer_id)
    await db`update customers set phone = coalesce(nullif(${c.phone}, ''), phone), email = coalesce(nullif(${c.email}, ''), email)
      where id = ${d.customer_id as string} and account_id = ${accountId}`;
}

const via = (ch: Channel, lang: Lang) =>
  ch === "whatsapp" ? "WhatsApp" : ch === "email" ? (es(lang) ? "correo" : "email") : es(lang) ? "mensaje de texto" : "text message";

/** "Send": Loro sends it the best way it can, and always offers his own WhatsApp too. */
async function sendDraft(link: WaLink, settings: Settings, docId: string, deps: FlowDeps): Promise<Reply[]> {
  const lang = settings.lang;
  const doc = await getDocument(link.accountId, docId);
  if (!doc || doc.status === "void") {
    await saveState(link, { step: "idle" });
    return [{ body: es(lang) ? "Ese borrador ya no existe." : "That draft is gone." }];
  }
  const base = deps.base ?? appBase();
  const channel = await bestChannel(doc);
  if (!channel && !doc.customer.phone) {
    await saveState(link, { step: "contact", docId });
    return [{ body: es(lang) ? `¿Cuál es el celular o el correo de ${doc.customer.name}?` : `What's ${doc.customer.name}'s cell or email?` }];
  }
  await saveState(link, { step: "idle" });
  const share = doc.customer.phone ? waMeLink(doc.customer.phone, shareText(shareParts(doc, base), lang)) : "";
  if (!channel) {
    return [{ body: es(lang) ? `Mándasela tú desde tu WhatsApp (toca el enlace, ya va escrita):\n${share}` : `Send it yourself from your WhatsApp (tap the link, it's already written):\n${share}` }];
  }
  const result = await deliver(doc, channel, base);
  if (result.ok) {
    const done = es(lang) ? `✅ Enviada a ${doc.customer.name} por ${via(channel, lang)}.` : `✅ Sent to ${doc.customer.name} by ${via(channel, lang)}.`;
    return [{ body: done }];
  }
  const why =
    result.reason === "demo" ? (es(lang) ? "Esto es una demo: no se envió nada." : "This is a demo: nothing was sent.")
    : es(lang) ? "No se pudo enviar; el detalle quedó en el historial." : "It couldn't be sent; the details are in the history.";
  return [{ body: share ? `${why}\n${es(lang) ? "Puedes mandarla tú desde tu WhatsApp:" : "You can send it yourself from your WhatsApp:"}\n${share}` : why }];
}

export function shareParts(doc: Doc, base: string) {
  return { kind: doc.kind, number: doc.number, customerName: doc.customer.name, business: doc.business.name, amount: formatMoney(doc.totalCents, doc.lang), link: publicUrl(doc, base) };
}
