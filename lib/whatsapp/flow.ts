import { errorText } from "../error-text";
import { blockForCtx, recordUsage } from "../accounts";
import { noteActivity } from "../activity";
import { MODEL } from "../ai/config";
import { parseEvent, readingEvent, saveAi, saveDraftLink } from "../ai/events";
import { readTurn, type TurnReading } from "../ai/converse";
import { MAX_ANSWERS, parseRequest, type AiClient, type FollowUp, type ParsedRequest, type ParseResult } from "../ai/parse";
import type { ConvTurn, DraftOnTable, TurnContext } from "../ai/prompts/converse";
import type { DetailAnswer } from "../ai/prompts/parse-request";
import { reviseDraft } from "../ai/revise";
import { REVISE_PROMPT_VERSION } from "../ai/prompts/revise";
import { sql } from "../db";
import { appBase, bestChannel, deliver, type Channel } from "../deliver";
import { publicUrl } from "../document-text";
import { daysBetween, formatMoney, todayIso } from "../money";
import { listPrices } from "../my-prices-store";
import { friend } from "../persona";
import { blockMessage, type AccountStatus, type PlanId } from "../plans";
import { catalog, createDocument, findCustomers, getDocument, getSettings, recordEvent, saveDefaults, setStatus, updateDraft } from "../store";
import type { Doc, Lang, Settings } from "../types";
import { validateDraft } from "../validate";
import { speaksLocal } from "../voice";
import { toneFor } from "../voice-turn";
import type { WaLink } from "./links";
import { pdfLink } from "./pdf-link";
import { answerFor, asksToCancel, asksToSend, contactIn, draftText, explicitJob, help, isThanks, pricesText, questionText, readChoice, revisedText, shareText, waMeLink, wordingText } from "./text";

// One WhatsApp conversation with a linked person. Loro first reads what the message means (thanks
// is thanks, a joke is a joke, "make it shorter" is about the draft they were just looking at) and
// only a real request becomes a job. A job runs the same reading as the app's microphone
// (parseRequest: his prices, his catalog, the same checks), never uses a suggested price he hasn't
// accepted, saves a DRAFT, and sends nothing to a client until he says so. What Loro is waiting
// for, the last few messages and the draft on the table live in whatsapp_threads.

type State =
  | { step: "idle" }
  | { step: "questions"; transcript: string; questions: FollowUp[]; answers: string[] }
  | { step: "prices"; transcript: string; answers: DetailAnswer[]; parsed: ParsedRequest }
  | { step: "who"; transcript: string; answers: DetailAnswer[]; parsed: ParsedRequest; asked?: string }
  | { step: "decide"; docId: string }
  | { step: "confirmSend"; docId: string }
  | { step: "contact"; docId: string };

/** The conversation as it is kept between messages. */
interface Thread {
  st: State;
  /** The last few messages, oldest first: what makes an answer feel connected. */
  log: ConvTurn[];
  /** The document they last worked on here, and whether it already went to the client. */
  last: { docId: string; sent: boolean } | null;
}

/** A conversation left this long starts fresh: "1" a day later shouldn't send last week's draft. */
const STALE_HOURS = 12;
/** How much of the conversation Loro keeps in mind. */
const LOG_TURNS = 12;
const LOG_CHARS = 600;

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
  /** He sent a voice note: the words are a transcription. */
  voice?: boolean;
}

/** Everything one message is handled with. */
interface Conv {
  link: WaLink;
  settings: Settings;
  lang: Lang;
  deps: FlowDeps;
  t: Thread;
  text: string;
}

const fresh = (): Thread => ({ st: { step: "idle" }, log: [], last: null });

async function loadThread(link: WaLink): Promise<Thread> {
  const [r] = await sql()`select state, updated_at from whatsapp_threads where phone = ${link.phone} and user_id = ${link.userId}`;
  if (!r) return fresh();
  if (Date.now() - new Date(r.updated_at as string).getTime() > STALE_HOURS * 3_600_000) return fresh();
  const raw = r.state as (State & { log?: unknown; last?: unknown }) | null;
  if (!raw || typeof raw !== "object" || !("step" in raw)) return fresh();
  const { log, last, ...st } = raw;
  const turns = (Array.isArray(log) ? log : [])
    .filter((x): x is ConvTurn => Boolean(x) && typeof x === "object" && (x.who === "owner" || x.who === "loro") && typeof x.text === "string")
    .slice(-LOG_TURNS);
  const l = last && typeof last === "object" ? (last as { docId?: unknown; sent?: unknown }) : null;
  // A draft waiting for his decision from before this was kept: it is the one on the table.
  const onTable = l && typeof l.docId === "string" ? { docId: l.docId, sent: l.sent === true } : "docId" in st ? { docId: st.docId, sent: false } : null;
  return { st: st as State, log: turns, last: onTable };
}

async function saveThread(link: WaLink, t: Thread): Promise<void> {
  const state = { ...t.st, log: t.log.slice(-LOG_TURNS), last: t.last };
  await sql()`insert into whatsapp_threads (phone, user_id, account_id, state, updated_at)
    values (${link.phone}, ${link.userId}, ${link.accountId}, ${sql().json(state as never)}, now())
    on conflict (phone) do update set user_id = excluded.user_id, account_id = excluded.account_id,
      state = excluded.state, updated_at = now()`;
}

async function accountOf(accountId: string): Promise<{ accountId: string; plan: PlanId; status: AccountStatus; trialEndsAt: string }> {
  const [a] = await sql()`select id, plan, status, trial_ends_at from accounts where id = ${accountId}`;
  return { accountId, plan: a.plan as PlanId, status: a.status as AccountStatus, trialEndsAt: new Date(a.trial_ends_at as string).toISOString() };
}

const es = (lang: Lang) => lang === "es";
const clip = (s: string) => (s.length > LOG_CHARS ? `${s.slice(0, LOG_CHARS)}…` : s);

/**
 * His message (typed, or a voice note already turned into text) → Loro's replies.
 * `heard` is null when he sent something Loro can't read (a sticker, a picture for now).
 */
export async function handleMessage(link: WaLink, heard: string | null, deps: FlowDeps = {}): Promise<Reply[]> {
  const settings = await getSettings(link.accountId);
  const lang = settings.lang;
  if (heard === null || !heard.trim())
    return [{ body: es(lang) ? "Por ahora entiendo notas de voz y mensajes de texto. Cuéntame por ahí." : "For now I understand voice notes and text messages. Tell me that way." }];
  const text = heard.trim().slice(0, 5000);
  // For the console's activity: he wrote to Loro (not what he wrote).
  await noteActivity({ accountId: link.accountId, userId: link.userId, kind: "whatsapp_message", platform: "whatsapp", detail: deps.voice ? "voice" : "text" });
  const c: Conv = { link, settings, lang, deps, t: await loadThread(link), text };
  let replies: Reply[];
  try {
    replies = await route(c);
  } catch (err) {
    // The model or a service failed mid-way: he is told, never left without an answer.
    console.error("[whatsapp]", err);
    replies = [{ body: es(lang) ? "Se me cruzaron los cables un momento. Mándamelo otra vez en un ratito, por favor." : "Something got crossed on my end for a moment. Please send it again in a little bit." }];
  }
  c.t.log.push({ who: "owner", text: clip(text) }, ...replies.map((r): ConvTurn => ({ who: "loro", text: clip(r.body) })));
  await saveThread(link, c.t);
  return replies;
}

/** Decides what this message is and does it. Exact commands first; everything else is read for meaning. */
async function route(c: Conv): Promise<Reply[]> {
  const { lang, text, t, settings, link } = c;
  const choice = readChoice(text);

  // Words that mean one thing wherever he is.
  if (choice === "help") return [{ body: help(lang, settings.name || link.name) }];
  if (choice === "new") {
    t.st = { step: "idle" };
    return [{ body: es(lang) ? "Listo, empecemos de nuevo. ¿Qué hacemos?" : "OK, starting over. What should we make?" }];
  }
  if (choice === "pdf") return sendPdf(c);

  // He was asked whether to send it: yes sends, anything else goes back to the draft.
  if (t.st.step === "confirmSend") {
    if (choice === "yes" || choice === "send") return sendDraft(c, t.st.docId);
    t.st = { step: "decide", docId: t.st.docId };
    if (choice === "cancel") return [{ body: es(lang) ? "Ok, no la envié. Ahí queda como borrador." : "OK, I didn't send it. It stays as a draft." }];
  }

  // The exact answers to the menu under a draft.
  if (t.st.step === "decide") {
    const docId = t.st.docId;
    if (choice === "send") return sendDraft(c, docId);
    if (choice === "edit")
      return [{ body: es(lang) ? `Ábrela aquí para editarla. Cuando termines, responde *1* para enviarla:\n${editLink(docId, c.deps)}` : `Open it here to edit it. When you're done, reply *1* to send it:\n${editLink(docId, c.deps)}` }];
    if (choice === "cancel") return cancelDraft(c, docId);
  }

  if (t.st.step === "contact") {
    const k = contactIn(text);
    if (k.phone || k.email) {
      await setContact(link.accountId, t.st.docId, k);
      return sendDraft(c, t.st.docId);
    }
    if (choice === "cancel") {
      t.st = { step: "decide", docId: t.st.docId };
      return [{ body: es(lang) ? "Ok, la dejé como borrador en la app." : "OK, I left it as a draft in the app." }];
    }
  }

  // A bare number is the option he picked.
  if (t.st.step === "questions" && /^\s*\d{1,2}\s*$/.test(text)) return answerQuestion(c, t.st, text);

  if (t.st.step === "prices") {
    if (choice === "yes") return makeDraft(c, t.st.parsed, t.st.transcript, true);
    if (choice === "cancel") {
      t.st = { step: "idle" };
      return [{ body: es(lang) ? "Ok, no hice nada." : "OK, nothing was made." }];
    }
  }

  const onTable = Boolean(t.last && !t.last.sent);
  if (t.st.step === "idle") {
    // "1" or "cancelar" with nothing on the table.
    if (choice === "send" && t.last && !t.last.sent) return sendDraft(c, t.last.docId);
    if (choice === "send" || choice === "cancel" || choice === "edit")
      return [{ body: es(lang) ? "No tengo nada pendiente ahora mismo." : "There's nothing waiting right now." }];
    // "Factura para Ana, pintar la cocina, 2,200": unmistakable, so no need to wonder what he meant.
    if (!onTable && explicitJob(text)) return understand(c, text, undefined);
  }

  // Everything else: what does he mean?
  const turn = await readMeaning(c);
  return act(c, turn);
}

/** Who an AI call is recorded for in the console: this person, in this business, on WhatsApp. */
const who = (link: WaLink) => ({ accountId: link.accountId, userId: link.userId, surface: "whatsapp" as const });

/** What he meant, read by the model with the conversation in view; careful defaults when it can't be had. */
async function readMeaning(c: Conv): Promise<TurnReading> {
  try {
    const ctx = await turnContext(c);
    const started = Date.now();
    const result = await readTurn(ctx, c.deps.ai);
    // Counted by its tokens, not as one of his plan's AI requests: talking to Loro is free.
    await recordUsage(c.link.accountId, "ai_request", 0, result.usage);
    await saveAi(readingEvent(who(c.link), "whatsapp_reading", { ms: Date.now() - started, ok: result.ok, attempts: result.attempts ?? 1, usage: result.usage }));
    if (result.ok) return result.turn;
    console.error("[whatsapp turn]", result.error);
  } catch (err) {
    console.error("[whatsapp turn]", err);
  }
  return fallbackTurn(c);
}

/** Without the reading: an answer where one is awaited, a courtesy for a courtesy, and work only for a real sentence. */
function fallbackTurn(c: Conv): TurnReading {
  const step = c.t.st.step;
  const none = { reply: "", change: "", value: "" };
  if (step === "questions" || step === "prices" || step === "who" || step === "contact") return { ...none, intent: "answer" };
  if (isThanks(c.text)) return { ...none, intent: "chat", reply: es(c.lang) ? "¡De nada!" : "You're welcome!" };
  if (c.text.split(/\s+/).length <= 3) return { ...none, intent: "chat", reply: "👍" };
  return { ...none, intent: "job" };
}

async function draftOnTable(c: Conv): Promise<{ doc: Doc; sent: boolean } | null> {
  const last = c.t.last;
  if (!last) return null;
  const doc = await getDocument(c.link.accountId, last.docId);
  if (!doc || doc.status === "void") {
    c.t.last = null;
    return null;
  }
  return { doc, sent: last.sent || doc.status !== "draft" };
}

async function turnContext(c: Conv): Promise<TurnContext> {
  const { settings, lang, t } = c;
  const on = await draftOnTable(c);
  const draft: DraftOnTable | null = on
    ? {
        kind: on.doc.kind,
        number: on.doc.number,
        customerName: on.doc.customer.name,
        lines: on.doc.items.map((i) => ({ title: i.description, detail: i.detail ?? "", quantity: i.quantity, price: formatMoney(i.unitPriceCents, lang) })),
        total: formatMoney(on.doc.totalCents, lang),
        sent: on.sent,
      }
    : null;
  const tone = { lang, country: settings.country, local: speaksLocal(lang, settings.country, settings.voiceName) };
  return {
    lang,
    business: settings.name,
    owner: (c.link.name || settings.ownerName || "").trim().split(/\s+/)[0] ?? "",
    friend: friend(tone),
    waiting: waitingFor(t.st, draft),
    draft,
    log: t.log,
    message: c.text,
    voice: c.deps.voice === true,
  };
}

/** What Loro asked and is still waiting on, in plain words for the reading. */
function waitingFor(st: State, draft: DraftOnTable | null): string {
  switch (st.step) {
    case "questions": {
      const q = st.questions[st.answers.length];
      return q ? `Before writing the document you asked him: "${q.question}"${q.options.length ? ` (likely answers: ${q.options.join(", ")})` : ""}.` : "";
    }
    case "prices":
      return `He didn't say a price, so you showed him suggested prices for: ${st.parsed.items.map((i) => i.description).join("; ")}. You asked whether they are right (yes) or what the right prices are.`;
    case "who":
      return st.asked ? `You asked him: "${st.asked}"` : "You asked which client the document is for.";
    case "contact":
      return `You asked for ${draft?.customerName || "the client"}'s cell number or email, to send the draft.`;
    case "confirmSend":
      return `You asked whether to send the draft to ${draft?.customerName || "the client"} now (yes or no).`;
    // A saved draft isn't a question: it is his to send, change, cancel or leave (the reading sees it in <draft>).
    default:
      return "";
  }
}

/** Carries out what he meant. */
async function act(c: Conv, turn: TurnReading): Promise<Reply[]> {
  const { lang, text, t } = c;
  const st = t.st;
  const say = (body: string): Reply[] => [{ body }];

  if (turn.intent === "pdf") return sendPdf(c);

  // Conversation: Loro answers, and whatever was open stays open.
  if (turn.intent === "chat") return say(turn.reply || "👍");

  // A new job: what was half-asked is dropped once this one is read; a saved draft stays in the app.
  if (turn.intent === "job") return understand(c, text, undefined);

  if (turn.intent === "cancel") {
    if (st.step === "decide" || st.step === "confirmSend" || st.step === "contact") {
      if (asksToCancel(text)) return cancelDraft(c, st.docId);
      t.st = { step: "decide", docId: st.docId };
      return say(es(lang) ? "¿La cancelo? Responde *3* y la cancelo; no se le envió nada al cliente." : "Should I cancel it? Reply *3* and I will; nothing was sent to the client.");
    }
    if (st.step !== "idle") {
      t.st = { step: "idle" };
      return say(es(lang) ? "Ok, lo dejamos ahí. No hice nada." : "OK, we'll leave it there. Nothing was made.");
    }
    if (t.last && !t.last.sent && asksToCancel(text)) return cancelDraft(c, t.last.docId);
    return say(es(lang) ? "No tengo nada pendiente que cancelar." : "There's nothing waiting to cancel.");
  }

  if (turn.intent === "send") {
    // Only the draft he is looking at: never an older one while a new job is still being asked about.
    const docId = "docId" in st ? st.docId : st.step === "idle" && t.last && !t.last.sent ? t.last.docId : null;
    if (!docId) return say(es(lang) ? "No tengo nada pendiente por enviar." : "There's nothing waiting to be sent.");
    // Sending reaches his client, so it takes his own word for it: "envíala", not a guess.
    if (asksToSend(text)) return sendDraft(c, docId);
    const doc = await getDocument(c.link.accountId, docId);
    t.st = { step: "confirmSend", docId };
    const who = doc?.customer.name || (es(lang) ? "el cliente" : "the client");
    return say(es(lang) ? `¿Se la envío a ${who} ahora? Responde *sí* y la mando.` : `Should I send it to ${who} now? Reply *yes* and I'll send it.`);
  }

  if (turn.intent === "revise") {
    // Mid-question, a correction is one more thing he said about the job.
    if (st.step === "questions") return answerQuestion(c, st, turn.change || text);
    if (st.step === "prices" || st.step === "who") return addToJob(c, st, turn.change || text);
    return revise(c, turn.change || text);
  }

  // An answer to what Loro asked.
  if (st.step === "questions") return answerQuestion(c, st, turn.value || text);
  if (st.step === "prices") return addToJob(c, st, text);
  if (st.step === "who") {
    // He was also asked the price, or said one: read it all again with his answer.
    if (st.asked || /\d/.test(text)) return addToJob(c, st, text);
    const name = (turn.value || text).replace(/^(es\s+)?(para|for)\s+/i, "").replace(/[.!]+$/, "").slice(0, 120);
    return afterParse(c, { ...st.parsed, customerName: name }, st.transcript, st.answers);
  }
  if (st.step === "contact")
    return say(es(lang) ? "No vi un teléfono de 10 dígitos ni un correo. Mándame uno, o escribe *cancelar*." : "I didn't see a 10-digit phone or an email. Send me one, or type *cancel*.");
  if (st.step === "confirmSend") return say(es(lang) ? "Ok, no la envié. Ahí queda como borrador." : "OK, I didn't send it. It stays as a draft.");
  // Nothing was being asked after all: his words are conversation, or (a real sentence) they are work.
  if (turn.reply) return say(turn.reply);
  return text.split(/\s+/).length >= 4 ? understand(c, text, undefined) : say("👍");
}

async function sendPdf(c: Conv): Promise<Reply[]> {
  const { lang, t, link, deps } = c;
  // "Mándame el PDF": the draft on the table, else the last one he made.
  const docId = "docId" in t.st ? t.st.docId : t.last?.docId ?? (await lastDocId(link.accountId));
  const doc = docId ? await getDocument(link.accountId, docId) : null;
  if (!doc) return [{ body: es(lang) ? "Todavía no tengo ninguna factura ni estimado tuyo. Cuéntame el trabajo y te lo preparo." : "I don't have any invoice or estimate of yours yet. Tell me the job and I'll write it up." }];
  const what = doc.kind === "invoice" ? (es(lang) ? "la factura" : "invoice") : es(lang) ? "el estimado" : "estimate";
  return [{
    body: es(lang) ? `Aquí está el PDF de ${what} ${doc.number} para ${doc.customer.name}.` : `Here's the PDF of ${what} ${doc.number} for ${doc.customer.name}.`,
    mediaUrl: pdfLink(deps.base ?? appBase(), doc),
    fileName: `${doc.number}.pdf`,
    say: es(lang) ? `Aquí tienes el PDF de ${what} ${doc.number}.` : `Here's the PDF of ${what} ${doc.number}.`,
  }];
}

async function cancelDraft(c: Conv, docId: string): Promise<Reply[]> {
  await setStatus(c.link.accountId, docId, "void");
  c.t.st = { step: "idle" };
  c.t.last = null;
  return [{ body: es(c.lang) ? "Cancelada. No se le envió nada al cliente." : "Cancelled. Nothing was sent to the client." }];
}

async function answerQuestion(c: Conv, st: Extract<State, { step: "questions" }>, said: string): Promise<Reply[]> {
  const answers = [...st.answers, answerFor(said, st.questions[st.answers.length])];
  if (answers.length < st.questions.length) {
    c.t.st = { ...st, answers };
    const i = answers.length;
    return [{ body: questionText(st.questions[i], i, st.questions.length, c.lang) }];
  }
  const given = st.questions.map((q, i) => ({ question: q.question, answer: answers[i] ?? "" })).filter((a) => a.answer);
  return understand(c, st.transcript, given);
}

/** What he added about a job being written (a price, who it's for, a correction): read it again with that, as said. */
async function addToJob(c: Conv, st: Extract<State, { step: "prices" | "who" }>, said: string): Promise<Reply[]> {
  const question = st.step === "who" ? st.asked ?? (es(c.lang) ? "¿Para qué cliente es?" : "Which client is it for?") : es(c.lang) ? "Precios correctos" : "Correct prices";
  // The latest things he said are the ones that count if he has gone back and forth a lot.
  return understand(c, st.transcript, [...st.answers, { question, answer: said.slice(0, 200) }].slice(-MAX_ANSWERS));
}

async function lastDocId(accountId: string): Promise<string | null> {
  const [r] = await sql()`select id from documents where account_id = ${accountId} and status <> 'void' order by created_at desc limit 1`;
  return r ? (r.id as string) : null;
}

const editLink = (docId: string, deps: FlowDeps) => `${deps.base ?? appBase()}/documents/${docId}`;

/** The AI reading of a job, with the plan's limits. */
async function understand(c: Conv, transcript: string, answers: DetailAnswer[] | undefined): Promise<Reply[]> {
  const { link, lang, deps } = c;
  const account = await accountOf(link.accountId);
  const block = await blockForCtx(account, "ai");
  if (block) return [{ body: blockMessage(block, lang) ?? "" }];
  const [past, prices] = [await catalog(link.accountId), await listPrices(link.accountId)];
  const started = Date.now();
  const result: ParseResult = await parseRequest({
    transcript,
    lang,
    catalog: past,
    prices,
    today: deps.today ?? todayIso(),
    answers,
    // In a chat every question is another message: only the ones the line can't be written without.
    ask: "necessary",
    voice: toneFor(c.settings, link.name || c.settings.ownerName),
    client: deps.ai,
  });
  await recordUsage(link.accountId, "ai_request", 1, result.usage);
  const event = parseEvent(who(link), result, { ms: Date.now() - started, transcript });
  if (event) await saveAi(event);
  if (!result.ok) {
    // It wasn't a job after all: Loro just answers, and nothing that was open is lost.
    if (result.error === "not_a_job") return [{ body: result.reply || "👍" }];
    // A job that was half-asked is dropped; a draft waiting for his decision stays where it is.
    const step = c.t.st.step;
    if (step === "questions" || step === "prices" || step === "who") c.t.st = { step: "idle" };
    return [{ body: es(lang) ? "No te entendí bien. ¿Me lo dices otra vez? Por ejemplo: \"Factura para Ana, pintar la cocina, 2,200\"." : "I didn't quite get that. Can you say it again? For example: \"Invoice for Ana, paint the kitchen, 2,200\"." }];
  }
  const p = result.value;
  if (p.questions.length && !answers) {
    const questions = p.questions.slice(0, 3);
    c.t.st = { step: "questions", transcript, questions, answers: [] };
    const intro = es(lang) ? (questions.length > 1 ? "Antes de hacerla, unas preguntas:" : "Antes de hacerla, una pregunta:") : questions.length > 1 ? "A few questions first:" : "One question first:";
    return [{ body: `${intro}\n\n${questionText(questions[0], 0, questions.length, lang)}` }];
  }
  return afterParse(c, p, transcript, answers ?? []);
}

async function afterParse(c: Conv, p: ParsedRequest, transcript: string, answers: DetailAnswer[]): Promise<Reply[]> {
  const { lang } = c;
  if (!p.customerName.trim()) {
    // He sees how it reads right away, and is asked only for what an invoice can't go without.
    const noPrice = p.items.some((i) => i.needsConfirm);
    const asked = noPrice ? (es(lang) ? "¿Para qué cliente es? ¿Y cuánto le cobras?" : "Which client is it for? And how much are you charging?") : undefined;
    c.t.st = { step: "who", transcript, answers, parsed: p, asked };
    const ask = asked ?? (es(lang) ? "¿Para qué cliente es?" : "Which client is it for?");
    const intro = es(lang) ? "Así la redacté:" : "Here's how I wrote it:";
    return [{ body: `${intro}\n\n${wordingText(p.items, lang)}\n\n${ask}`, say: ask }];
  }
  if (p.items.some((i) => i.needsConfirm)) {
    c.t.st = { step: "prices", transcript, answers, parsed: p };
    return [{ body: pricesText(p, lang) }];
  }
  return makeDraft(c, p, transcript, false);
}

/** His business defaults + the reading → the same checks as the app's form → a numbered draft. */
async function makeDraft(c: Conv, p: ParsedRequest, transcript: string, acceptedSuggested: boolean): Promise<Reply[]> {
  const { link, settings, lang, deps } = c;
  const account = await accountOf(link.accountId);
  const block = await blockForCtx(account, "document");
  if (block) return [{ body: blockMessage(block, lang) ?? "" }];
  const matches = await findCustomers(link.accountId, p.customerName);
  const known = matches.find((m) => m.name.toLowerCase() === p.customerName.toLowerCase()) ?? (matches.length === 1 ? matches[0] : null);
  const raw = {
    kind: p.kind,
    lang,
    customer: known ? { name: known.name, company: known.company, email: known.email, phone: known.phone } : { name: p.customerName, company: "", email: "", phone: "" },
    business: { name: settings.name, ownerName: settings.ownerName, address: settings.address, phone: settings.phone, email: settings.email, website: settings.website },
    items: p.items.map((i) => ({ description: i.description, detail: i.detail, quantity: i.quantity, unitPriceCents: i.unitPriceCents, source: i.source, basis: i.basis, confirmed: acceptedSuggested || !i.needsConfirm })),
    state: settings.state,
    taxEnabled: settings.taxEnabled,
    taxRate: settings.taxRate,
    dueDays: settings.dueDays,
    reminderDays: p.kind === "invoice" ? settings.reminderDays : 0,
    lateFee: settings.lateFee,
    paymentMethods: settings.paymentMethods,
    notes: p.notes,
    // The address he said for the job, if any (an older conversation in progress has none).
    jobAddress: typeof p.jobAddress === "string" ? p.jobAddress : "",
    transcript,
  };
  const checked = validateDraft(raw);
  if (!checked.ok) {
    c.t.st = { step: "idle" };
    const why = checked.errors.map((e) => `• ${errorText(e, lang)}`).join("\n");
    return [{ body: es(lang) ? `No la pude guardar todavía:\n${why}\n\nTermina tus datos en la app (Ajustes) y mándamela otra vez.` : `I couldn't save it yet:\n${why}\n\nFinish your details in the app (Settings) and send it again.` }];
  }
  const doc = await createDocument(link.accountId, checked.value, { today: deps.today ?? todayIso(), model: p.model, promptVersion: p.promptVersion, platform: "whatsapp", userId: link.userId });
  await recordUsage(link.accountId, "document");
  // The draft Loro wrote from these words became this document: the console compares the two.
  await saveDraftLink(link.accountId, doc.id, checked.value.transcript);
  await saveDefaults(link.accountId, checked.value);
  await recordEvent(doc.id, "whatsapp_created", link.name || link.phone);
  c.t.st = { step: "decide", docId: doc.id };
  c.t.last = { docId: doc.id, sent: false };
  const base = deps.base ?? appBase();
  return [
    {
      body: draftText(
        { kind: doc.kind, number: doc.number, customerName: doc.customer.name, items: doc.items, totalCents: doc.totalCents, taxCents: doc.taxCents, link: editLink(doc.id, deps) },
        lang,
      ),
      mediaUrl: pdfLink(base, doc),
      fileName: `${doc.number}.pdf`,
      // His own words about the draft when the writer gave them (and nothing changed since: no
      // tax added, no suggested price just accepted); the plain line otherwise.
      say: p.say && !acceptedSuggested && doc.taxCents === 0
        ? `${p.say} ${es(lang) ? "Ahí te mandé el PDF. Cuando quieras se la envío." : "I sent you the PDF. Say the word and I'll send it."}`
        : spokenDraft({ kind: doc.kind, number: doc.number, customerName: doc.customer.name, totalCents: doc.totalCents }, lang),
    },
  ];
}

/**
 * "Hazla más corta", "más profesional", "ponle 500": the draft on the table, changed the way he
 * asked. The same checks as the app's form run before anything is saved, and a draft that already
 * went to the client isn't touched from here.
 */
async function revise(c: Conv, change: string): Promise<Reply[]> {
  const { link, lang, deps } = c;
  const on = await draftOnTable(c);
  if (!on) return [{ body: es(lang) ? "Ahora no tengo un borrador abierto. Cuéntame el trabajo y te lo preparo." : "I don't have a draft open right now. Tell me the job and I'll write it up." }];
  const { doc } = on;
  const name = doc.kind === "invoice" ? (es(lang) ? `La factura ${doc.number}` : `Invoice ${doc.number}`) : es(lang) ? `El estimado ${doc.number}` : `Estimate ${doc.number}`;
  if (on.sent)
    return [{ body: es(lang) ? `${name} ya se envió, así que desde aquí no la puedo cambiar. Puedes verla en la app:\n${editLink(doc.id, deps)}` : `${name} was already sent, so I can't change it from here. You can see it in the app:\n${editLink(doc.id, deps)}` }];
  const account = await accountOf(link.accountId);
  const block = await blockForCtx(account, "ai");
  if (block) return [{ body: blockMessage(block, lang) ?? "" }];
  const inApp = es(lang) ? `Puedes cambiarla tú en la app:\n${editLink(doc.id, deps)}` : `You can change it yourself in the app:\n${editLink(doc.id, deps)}`;
  // His own words for this document, so the new wording can lean on what he actually said.
  const [row] = await sql()`select transcript from documents where account_id = ${link.accountId} and id = ${doc.id}`;
  const saidBefore = typeof row?.transcript === "string" ? row.transcript : "";
  const started = Date.now();
  const result = await reviseDraft({ kind: doc.kind, lang: doc.lang, customerName: doc.customer.name, items: doc.items, notes: doc.notes, jobAddress: doc.jobAddress, saidBefore, change }, deps.ai);
  await recordUsage(link.accountId, "ai_request", 1, result.usage);
  // For the console: the change he asked for and the draft as Loro rewrote it.
  await saveAi({
    ...who(link), task: "revise", model: MODEL, promptVersion: REVISE_PROMPT_VERSION, ms: Date.now() - started, usage: result.usage, attempts: result.attempts ?? 1,
    result: result.ok ? "ok" : result.error === "cannot" ? "cannot" : "failed", transcript: change, documentId: doc.id,
    ...(result.ok ? { output: { kind: doc.kind, customerName: result.value.customerName, items: result.value.items, notes: result.value.notes, ...(result.value.jobAddress ? { jobAddress: result.value.jobAddress } : {}) } } : {}),
  });
  if (!result.ok) return [{ body: result.reply ? result.reply : es(lang) ? `Ese cambio no lo pude hacer desde aquí. ${inApp}` : `I couldn't make that change from here. ${inApp}` }];
  const v = result.value;
  if (v.missingPrice.length) {
    const what = v.missingPrice.map((d) => `«${d}»`).join(", ");
    return [{ body: es(lang) ? `Para agregar ${what} me falta el precio. ¿Cuánto le pongo?` : `To add ${what} I need the price. How much should I put?` }];
  }
  // A different client: his saved details if Loro knows him, a new client otherwise.
  let customer = doc.customer;
  if (v.customerName.toLowerCase() !== doc.customer.name.toLowerCase()) {
    const matches = await findCustomers(link.accountId, v.customerName);
    const known = matches.find((m) => m.name.toLowerCase() === v.customerName.toLowerCase()) ?? (matches.length === 1 ? matches[0] : null);
    customer = known ? { name: known.name, company: known.company, email: known.email, phone: known.phone } : { name: v.customerName, company: "", email: "", phone: "" };
  }
  const today = deps.today ?? todayIso();
  const checked = validateDraft({
    kind: doc.kind,
    lang: doc.lang,
    customer,
    business: doc.business,
    items: v.items.map((i) => ({ ...i, confirmed: true })),
    state: doc.state,
    taxEnabled: doc.taxRate > 0,
    taxRate: doc.taxRate,
    dueDays: Math.max(0, daysBetween(doc.issueDate, doc.dueDate)),
    reminderDays: doc.reminderDays,
    lateFee: doc.lateFee,
    paymentMethods: doc.paymentMethods,
    notes: v.notes,
    jobAddress: v.jobAddress,
    transcript: `${saidBefore}\n${change}`.trim().slice(0, 5000),
  });
  if (!checked.ok) return [{ body: es(lang) ? `Ese cambio no lo pude guardar. ${inApp}` : `I couldn't save that change. ${inApp}` }];
  await updateDraft(link.accountId, doc.id, checked.value, today);
  if (customer.name !== doc.customer.name) await linkCustomer(link.accountId, doc.id, customer);
  const now = await getDocument(link.accountId, doc.id);
  if (!now) return [{ body: es(lang) ? "Ese borrador ya no existe." : "That draft is gone." }];
  c.t.st = { step: "decide", docId: doc.id };
  c.t.last = { docId: doc.id, sent: false };
  const summary = v.summary || (es(lang) ? "Listo, ya la cambié." : "Done, I changed it.");
  return [{
    body: revisedText({ summary, kind: now.kind, number: now.number, customerName: now.customer.name, items: now.items, totalCents: now.totalCents, taxCents: now.taxCents }, lang),
    say: summary,
  }];
}

/** The draft now belongs to this client's record (found by name, or made). */
async function linkCustomer(accountId: string, docId: string, customer: { name: string; company: string; email: string; phone: string }): Promise<void> {
  const db = sql();
  const [found] = await db`select id from customers where account_id = ${accountId} and lower(name) = ${customer.name.toLowerCase()} order by created_at desc limit 1`;
  const id = found
    ? (found.id as string)
    : ((await db`insert into customers (account_id, name, company, email, phone) values (${accountId}, ${customer.name}, ${customer.company}, ${customer.email}, ${customer.phone}) returning id`)[0].id as string);
  await db`update documents set customer_id = ${id} where account_id = ${accountId} and id = ${docId} and status = 'draft'`;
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
async function sendDraft(c: Conv, docId: string): Promise<Reply[]> {
  const { link, lang, deps, t } = c;
  const doc = await getDocument(link.accountId, docId);
  if (!doc || doc.status === "void") {
    t.st = { step: "idle" };
    t.last = null;
    return [{ body: es(lang) ? "Ese borrador ya no existe." : "That draft is gone." }];
  }
  const base = deps.base ?? appBase();
  const channel = await bestChannel(doc);
  if (!channel && !doc.customer.phone) {
    t.st = { step: "contact", docId };
    return [{ body: es(lang) ? `¿Cuál es el celular o el correo de ${doc.customer.name}?` : `What's ${doc.customer.name}'s cell or email?` }];
  }
  t.st = { step: "idle" };
  const share = doc.customer.phone ? waMeLink(doc.customer.phone, shareText(shareParts(doc, base), lang)) : "";
  if (!channel) {
    return [{ body: es(lang) ? `Mándasela tú desde tu WhatsApp (toca el enlace, ya va escrita):\n${share}` : `Send it yourself from your WhatsApp (tap the link, it's already written):\n${share}` }];
  }
  const result = await deliver(doc, channel, base);
  if (result.ok) {
    t.last = { docId, sent: true };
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
