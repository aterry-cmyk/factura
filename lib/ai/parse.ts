import Anthropic from "@anthropic-ai/sdk";
import { US_STATES } from "@/lib/i18n";
import { isMeasured, unitLabel } from "@/lib/my-prices";
import { cleanAddress } from "@/lib/validate";
import type { Lang, LineItem, DocKind } from "@/lib/types";
import { MODEL } from "./config";
import {
  PARSE_PROMPT_VERSION,
  type AskMode,
  type DetailAnswer,
  NOT_A_JOB_TOOL,
  RECORD_TOOL,
  parseSystemPrompt,
  parseUserMessage,
  type CatalogEntry,
  type PriceListEntry,
  type SpokenTone,
} from "./prompts/parse-request";

export interface AiClient {
  create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>;
}

export function anthropicClient(): AiClient {
  const client = new Anthropic();
  return { create: (params) => client.messages.create(params) };
}

export interface DraftItem extends LineItem {
  /** For a line the app couldn't match to his words: the owner has to confirm it. */
  needsConfirm: boolean;
}

export interface ParsedRequest {
  kind: DocKind;
  customerName: string;
  items: DraftItem[];
  notes: string;
  /** Where the work is done, only when he said it (checked against his words); "" otherwise. */
  jobAddress: string;
  /** Follow-up questions to ask before the invoice is made, each with tap-able answers. */
  questions: FollowUp[];
  /**
   * What Loro says out loud about this draft, in his own words (the model's, checked: every amount
   * in it is one of the draft's). Missing when the model's line didn't pass: the app then says its
   * own plain summary instead.
   */
  say?: string;
  model: string;
  promptVersion: string;
}

export interface FollowUp {
  question: string;
  options: string[];
}

/** Questions Loro asks before writing the lines. */
export const MAX_QUESTIONS = 3;
/** Answers a request can carry: those questions, plus what he added after (a price, who it's for). */
export const MAX_ANSWERS = 6;

/**
 * How hard the model thinks about one job. Unset keeps the model's own default (the slowest and
 * most careful). LORO_PARSE_EFFORT=low|medium|high lets it be measured and lowered without a code
 * change: most of the wait between "done talking" and Loro's answer is this one request.
 */
export function parseEffort(env: string | undefined = process.env.LORO_PARSE_EFFORT): "low" | "medium" | "high" | undefined {
  return env === "low" || env === "medium" || env === "high" ? env : undefined;
}

/** His answers as they come from the browser: kept only when both sides are real text. */
export function cleanAnswers(raw: unknown, max = MAX_QUESTIONS): DetailAnswer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, max)
    .map((a) => (a && typeof a === "object" ? (a as Record<string, unknown>) : {}))
    .map((a) => ({ question: asString(a.question, 200), answer: asString(a.answer, 200) }))
    .filter((a) => a.question && a.answer);
}

/** What counts as "said": his words plus his answers to the follow-up questions. */
export const heardText = (transcript: string, answers: DetailAnswer[]): string =>
  [transcript, ...answers.map((a) => a.answer)].join(" \n ");

/** Tokens the model used across every attempt (for the account's usage). */
export type TokenUsage = { input: number; output: number };
/**
 * For the console's quality numbers: how many times the model was asked (1 = the checks accepted its
 * first answer), and what became of the line Loro says out loud (true = kept, false = thrown away
 * by the amounts check, null = the model wrote none).
 */
export interface CallNotes {
  attempts?: number;
  sayOk?: boolean | null;
}
export type ParseResult =
  | ({ ok: true; value: ParsedRequest; usage: TokenUsage } & CallNotes)
  /** `reply` comes with error "not_a_job": what Loro says to words that weren't a job at all. */
  | ({ ok: false; error: string; usage: TokenUsage; reply?: string } & CallNotes);

const SPOKEN_NUMBERS: Record<string, number> = {
  un: 1, uno: 1, una: 1, one: 1, a: 1,
  dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4, cinco: 5, five: 5,
  seis: 6, six: 6, siete: 7, seven: 7, ocho: 8, eight: 8, nueve: 9, nine: 9,
  diez: 10, ten: 10, once: 11, eleven: 11, doce: 12, twelve: 12, docena: 12, dozen: 12,
  quince: 15, fifteen: 15, veinte: 20, twenty: 20, treinta: 30, thirty: 30,
  cuarenta: 40, forty: 40, cincuenta: 50, fifty: 50, cien: 100, hundred: 100,
};

/**
 * Every amount a person could mean in what was heard, in cents: "$2,200", "2200", "2.200"
 * (Spanish thousands), "2,200.50", "1.5", "2 mil", "3k", "dos mil".
 */
export function amountsHeard(transcript: string): Set<number> {
  const out = new Set<number>();
  const text = transcript.toLowerCase();
  const add = (dollars: number) => {
    if (Number.isFinite(dollars) && dollars >= 0) out.add(Math.round(dollars * 100));
  };
  for (const m of text.matchAll(/\d[\d.,]*/g)) {
    let raw = m[0].replace(/[.,]$/, "");
    const after = text.slice(m.index! + m[0].length).trimStart();
    const multiplier = /^(mil|k)\b/.test(after) ? 1000 : /^(millones|millón|million)\b/.test(after) ? 1_000_000 : 1;
    if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(raw)) raw = raw.replace(/,/g, "");
    else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(raw)) raw = raw.replace(/\./g, "").replace(",", ".");
    else if (/^\d+,\d{1,2}$/.test(raw)) raw = raw.replace(",", ".");
    const n = Number(raw);
    add(n);
    if (multiplier > 1) add(n * multiplier);
  }
  // "dos mil", "tres mil quinientos" are rare from dictation, but cheap to accept.
  for (const m of text.matchAll(/\b([a-záéíóúñ]+)\s+mil\b/g)) {
    const n = SPOKEN_NUMBERS[m[1]];
    if (n) add(n * 1000);
  }
  return out;
}

export function quantityHeard(quantity: number, transcript: string): boolean {
  if (quantity === 1) return true;
  const text = transcript.toLowerCase();
  if (amountsHeard(text).has(Math.round(quantity * 100))) return true;
  return Object.entries(SPOKEN_NUMBERS).some(
    ([word, n]) => n === quantity && new RegExp(`\\b${word}\\b`).test(text),
  );
}

export const asString = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** The plain numbers in some text, with thousands separators removed: "2,200 y 3" → {"2200","3"}. */
function numbersIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\d[\d.,]*\d|\d/g)) {
    out.add(m[0].replace(/[.,](?=\d{3}\b)/g, ""));
    for (const part of m[0].split(/[.,]/)) out.add(part);
  }
  return out;
}

/**
 * The descriptions are rewritten to read professionally, so this is the line the wording can't
 * cross: a number in a description (coats, square feet, hours, rooms) must be one he said or one
 * already in his past items. Anything else is an invented fact.
 */
export function inventedNumbers(description: string, transcript: string, catalog: CatalogEntry[]): string[] {
  const allowed = numbersIn([transcript, ...catalog.map((c) => c.description)].join(" "));
  return [...numbersIn(description)].filter((n) => !allowed.has(n) && !/[.,]/.test(n));
}

// Words that name a kind of street, a unit or a direction. Writing "Avenue" where he said "Ave" adds
// no fact, so these may appear in an address without having been heard letter for letter.
const ADDRESS_WORDS = new Set([
  "street", "avenue", "road", "drive", "boulevard", "court", "lane", "place", "highway", "parkway", "terrace", "circle",
  "apartment", "suite", "unit", "north", "south", "east", "west", "northwest", "northeast", "southwest", "southeast",
  "calle", "avenida", "carretera", "apartamento", "norte", "oeste", "este",
]);
const foldText = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * The job address is never guessed or completed: this keeps the model's address only when every
 * number in it (house number, apartment, zip code), every word of four letters or more (street,
 * city) and any state's two letters are in what he said or typed. One invented piece and the whole address is dropped: the
 * owner types it on the review screen, which is better than a wrong address on an invoice.
 */
export function saidAddress(address: unknown, heard: string): string {
  const a = cleanAddress(address);
  if (!a) return "";
  const said = foldText(heard);
  const numbers = new Set(said.match(/\d+/g) ?? []);
  const words = new Set(said.match(/[a-z]+/g) ?? []);
  const spoken = (n: string) => Object.entries(SPOKEN_NUMBERS).some(([word, value]) => String(value) === n && word.length > 1 && words.has(foldText(word)));
  for (const n of a.match(/\d+/g) ?? []) if (!numbers.has(n) && !spoken(n)) return "";
  for (const w of foldText(a).match(/[a-z]+/g) ?? []) if (w.length >= 4 && !ADDRESS_WORDS.has(w) && !words.has(w)) return "";
  // A state's two letters ("MD") count only if he said them or the state's name ("Maryland");
  // "NE" may also be the northeast of a street address.
  for (const code of a.match(/\b[A-Z]{2}\b/g) ?? []) {
    const state = US_STATES.find(([c]) => c === code);
    if (!state || words.has(code.toLowerCase())) continue;
    if (code === "NE" && (words.has("northeast") || words.has("noreste"))) continue;
    if (!said.includes(foldText(state[1]))) return "";
  }
  return a;
}

/** "1", "un", "una", "one": he said there was one of something. ("a" is too common a word to count.) */
const oneSaid = (transcript: string): boolean => amountsHeard(transcript).has(100) || /\b(un|uno|una|one)\b/i.test(transcript);

/** What he charged before, without the jobs that are in his price list: for those, the list is the price. */
export function withoutListed(catalog: CatalogEntry[], prices: PriceListEntry[]): CatalogEntry[] {
  const listed = new Set(prices.map((p) => p.description.trim().toLowerCase()));
  return catalog.filter((c) => !listed.has(c.description.trim().toLowerCase()));
}

/**
 * Check the model's answer against what was heard, his own price list and what he charged before.
 * A "said" price that isn't in the transcript, or a "catalog" price that is in neither his list nor
 * his past prices, is never trusted: it becomes a suggestion he has to confirm. So does a rate per
 * foot or per hour from his list when he never said how many. A job address with anything he didn't
 * say is dropped (saidAddress). Returns the problems that make the answer unusable.
 */
export function checkParsed(
  input: unknown,
  transcript: string,
  catalog: CatalogEntry[],
  lang: Lang,
  prices: PriceListEntry[] = [],
): { problems: string[]; value?: Omit<ParsedRequest, "model" | "promptVersion"> } {
  const problems: string[] = [];
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const rawItems = Array.isArray(r.items) ? r.items : [];
  if (rawItems.length === 0) problems.push("items: return at least one item.");
  const heard = amountsHeard(transcript);
  const catalogPrices = new Set(catalog.map((c) => c.unitPriceCents));
  const listPrices = new Set(prices.map((p) => p.unitPriceCents));
  // The list line a price came from, when it can only be a rate per foot or per hour.
  const rateOnly = (cents: number): PriceListEntry | null => {
    const lines = prices.filter((p) => p.unitPriceCents === cents);
    return lines.length && lines.every((p) => isMeasured(p.unit)) && !catalogPrices.has(cents) ? lines[0] : null;
  };
  const unheard = lang === "es" ? "No escuché este precio con claridad; confírmalo." : "I didn't catch this price clearly; please confirm it.";
  const unheardQty = lang === "es" ? "Revisa la cantidad." : "Check the quantity.";

  const items: DraftItem[] = rawItems.slice(0, 50).flatMap((v, i) => {
    const it = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const description = asString(it.description, 200);
    const detail = asString(it.detail, 400);
    const quantity = typeof it.quantity === "number" && it.quantity > 0 ? it.quantity : NaN;
    const price = typeof it.unit_price === "number" && it.unit_price >= 0 ? it.unit_price : NaN;
    if (!description) problems.push(`items[${i}].description is empty.`);
    const invented = description ? inventedNumbers(description, transcript, [...prices, ...catalog]) : [];
    if (invented.length) {
      problems.push(
        `items[${i}].description "${description}" has ${invented.join(", ")}, which he didn't say. Keep the professional wording but use only details he said.`,
      );
    }
    const inventedInDetail = detail ? inventedNumbers(detail, transcript, [...prices, ...catalog]) : [];
    if (inventedInDetail.length) {
      problems.push(
        `items[${i}].detail has ${inventedInDetail.join(", ")}, which he didn't say. Keep the professional wording but use only details he said.`,
      );
    }
    if (!Number.isFinite(quantity)) problems.push(`items[${i}].quantity must be a positive number.`);
    if (!Number.isFinite(price)) problems.push(`items[${i}].unit_price must be a number of dollars.`);
    if (!description || !Number.isFinite(quantity) || !Number.isFinite(price)) return [];
    const cents = Math.round(price * 100);
    let source = it.price_source === "said" || it.price_source === "catalog" ? it.price_source : "suggested";
    let basis = asString(it.basis, 200);
    if (source === "said" && !heard.has(cents)) {
      source = "suggested";
      basis = unheard;
    } else if (source === "catalog" && !listPrices.has(cents) && !catalogPrices.has(cents)) {
      source = "suggested";
      basis = basis || unheard;
    }
    const qtyOk = quantityHeard(quantity, transcript);
    if (!qtyOk && source !== "suggested") {
      source = "suggested";
      basis = unheardQty;
    }
    // His rate per foot or per hour, and he never said how many: one of them is not the job's price.
    const rate = source === "catalog" && quantity === 1 && !oneSaid(transcript) ? rateOnly(cents) : null;
    if (rate) {
      source = "suggested";
      basis = lang === "es" ? `Tu precio es ${unitLabel(rate.unit, "es")}: falta la cantidad.` : `Your price is ${unitLabel(rate.unit, "en")}: the quantity is missing.`;
    }
    const item: DraftItem = {
      description,
      quantity,
      unitPriceCents: cents,
      source: source as LineItem["source"],
      needsConfirm: source === "suggested",
    };
    if (detail) item.detail = detail;
    if (source === "suggested") item.basis = basis || (lang === "es" ? "Precio estimado." : "Estimated price.");
    return [item];
  });

  if (problems.length) return { problems };
  return {
    problems,
    value: {
      kind: r.kind === "estimate" ? "estimate" : "invoice",
      customerName: asString(r.customer_name, 120),
      items,
      notes: asString(r.notes, 1000),
      jobAddress: saidAddress(r.job_address, transcript),
      questions: (Array.isArray(r.questions) ? r.questions : [])
        .map((q): FollowUp => {
          const o = (q && typeof q === "object" ? q : {}) as Record<string, unknown>;
          return {
            question: asString(o.question, 120),
            options: (Array.isArray(o.options) ? o.options : []).map((x) => asString(x, 40)).filter(Boolean).slice(0, 4),
          };
        })
        .filter((q) => q.question)
        .slice(0, MAX_QUESTIONS),
    },
  };
}

/**
 * Loro's spoken line is the model's own wording, so this is the line it can't cross: every amount
 * he says out loud must be one of the draft's (a unit price, a line's amount, the sum of the lines)
 * or a number the owner said. A line with any other number is thrown away, not corrected: the app
 * says its plain summary instead, built from the items.
 */
export function checkSay(say: string, items: Pick<LineItem, "quantity" | "unitPriceCents">[], heard: string): string {
  const line = say.replace(/[*_#`]/g, "").replace(/\p{Extended_Pictographic}\uFE0F?/gu, "").replace(/\s+/g, " ").trim().slice(0, 500);
  if (!line) return "";
  const allowed = amountsHeard(heard);
  let sum = 0;
  for (const i of items) {
    const lineCents = Math.round(i.quantity * i.unitPriceCents);
    sum += lineCents;
    for (const c of [i.unitPriceCents, lineCents, Math.round(i.quantity * 100), sum]) allowed.add(c);
  }
  for (const cents of amountsHeard(line)) if (!allowed.has(cents)) return "";
  return line;
}

export const MAX_ATTEMPTS = 2;

/** One call with the record_request tool; one retry with the exact problems; then a clear failure. */
export async function parseRequest(opts: {
  transcript: string;
  lang: Lang;
  catalog: CatalogEntry[];
  today: string;
  /** His own price list ("Mis precios"): shown to the model first and trusted like his past prices. */
  prices?: PriceListEntry[];
  /** His answers to the first pass's questions: the second pass writes the lines from them. */
  answers?: DetailAnswer[];
  /** How freely to ask follow-up questions (see AskMode). The app's default is "trade". */
  ask?: AskMode;
  /** Who Loro is talking to, for the line he says out loud. */
  voice?: SpokenTone;
  client?: AiClient;
}): Promise<ParseResult> {
  const transcript = opts.transcript.trim().slice(0, 5000);
  const usage: TokenUsage = { input: 0, output: 0 };
  if (transcript.length < 3) return { ok: false, error: "empty", usage, attempts: 0 };
  const answers = cleanAnswers(opts.answers, MAX_ANSWERS);
  const heard = heardText(transcript, answers);
  const client = opts.client ?? anthropicClient();
  const prices = opts.prices ?? [];
  // A job that is in his list is left out of the history, so the list's price is the only one shown.
  const history = withoutListed(opts.catalog, prices);
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: parseUserMessage(transcript, history, answers, prices) },
  ];
  let lastProblems: string[] = [];
  const effort = parseEffort();
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const res = await client.create({
      model: MODEL,
      // The model thinks before answering, and that counts toward this limit.
      max_tokens: 8000,
      system: parseSystemPrompt(opts.lang, opts.today, { ask: opts.ask, voice: opts.voice }),
      messages,
      tools: [RECORD_TOOL, NOT_A_JOB_TOOL],
      // Forcing the tool is refused by current models; the prompt asks for it and the loop retries.
      tool_choice: { type: "auto" },
      ...(effort ? { output_config: { effort } } : {}),
    });
    usage.input += res.usage?.input_tokens ?? 0;
    usage.output += res.usage?.output_tokens ?? 0;
    const notJob = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === NOT_A_JOB_TOOL.name);
    if (notJob) return { ok: false, error: "not_a_job", usage, reply: asString((notJob.input as { reply?: unknown })?.reply, 600), attempts: attempt };
    const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    const checked = call
      ? checkParsed(call.input, heard, history, opts.lang, prices)
      : { problems: ["You didn't call record_request."] };
    if (checked.value) {
      // He's been asked once; the second pass never asks again, whatever the model returned.
      const questions = opts.answers ? [] : checked.value.questions;
      // His spoken line is kept only when every amount in it is the draft's. When he was told not
      // to ask again but the line is a question, it is dropped too.
      const said = asString((call!.input as { say?: unknown })?.say, 600);
      const say = said && !(opts.answers && checked.value.questions.length) ? checkSay(said, checked.value.items, heard) : "";
      return {
        ok: true, value: { ...checked.value, questions, ...(say ? { say } : {}), model: MODEL, promptVersion: PARSE_PROMPT_VERSION }, usage,
        attempts: attempt, sayOk: said ? Boolean(say) : null,
      };
    }
    lastProblems = checked.problems;
    if (call) {
      messages.push({ role: "assistant", content: res.content });
      messages.push({
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: call.id,
            is_error: true,
            content: `Fix these and call record_request again:\n- ${lastProblems.join("\n- ")}`,
          },
        ],
      });
    } else {
      messages.push({ role: "assistant", content: res.content.length ? res.content : "(no answer)" });
      messages.push({ role: "user", content: "Answer with the record_request tool." });
    }
  }
  return { ok: false, error: lastProblems.join(" "), usage, attempts: MAX_ATTEMPTS };
}
