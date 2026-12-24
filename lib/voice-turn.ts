import { readTurn } from "./ai/converse";
import { cleanAnswers, parseRequest, type AiClient, type ParsedRequest, type ParseResult, type TokenUsage } from "./ai/parse";
import type { ConvTurn } from "./ai/prompts/converse";
import type { CatalogEntry, DetailAnswer, PriceListEntry, SpokenTone } from "./ai/prompts/parse-request";
import { friend } from "./persona";
import type { Lang, Settings } from "./types";
import { speaksLocal } from "./voice";

// One turn of talking to Loro out loud in the app (iPhone, Android, the website's microphone).
// What he said is first read for what it means: talk gets talk back, at once; work goes to the
// writer, who also writes what Loro says about the draft. Nothing here is a script: every line Loro
// speaks is the model's own wording, checked (amounts) before it is used. The apps only play it.

/** Who Loro is talking to, for the way he words what he says. */
export function toneFor(settings: Pick<Settings, "lang" | "country" | "voiceName">, personName: string): SpokenTone {
  const local = speaksLocal(settings.lang, settings.country, settings.voiceName);
  return { owner: personName.trim().split(/\s+/)[0] ?? "", friend: friend({ lang: settings.lang, country: settings.country, local }) };
}

export const MAX_CALL_TURNS = 10;
const TURN_CHARS = 400;

/** The conversation so far, as the app kept it: only well-formed turns, the last few, clipped. */
export function cleanLog(raw: unknown): ConvTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is { who: string; text: string } => Boolean(t) && typeof t === "object" && typeof (t as { text?: unknown }).text === "string")
    .filter((t) => t.who === "owner" || t.who === "loro")
    .map((t): ConvTurn => ({ who: t.who as ConvTurn["who"], text: t.text.replace(/\s+/g, " ").trim().slice(0, TURN_CHARS) }))
    .filter((t) => t.text)
    .slice(-MAX_CALL_TURNS);
}

/**
 * Words that are very likely a job (an amount, the word invoice or estimate, or a long sentence):
 * the writer starts on them while the reading is still being made, so a real request loses no time.
 * It only decides what starts early; what he meant is still the reading's call.
 */
export function likelyJob(said: string): boolean {
  const t = said.toLowerCase();
  return /\d/.test(t) || /\b(factura|invoice|estimado|estimate|presupuesto|cotizaci[oó]n|quote)\b/.test(t) || t.trim().split(/\s+/).length >= 8;
}

export type VoiceTurn =
  /** Talk: Loro says this and keeps listening. */
  | { intent: "chat"; say: string }
  /** Work: the draft (or the questions before it), with what Loro says in `parsed.say`. */
  | { intent: "job"; parsed: ParsedRequest }
  /** It was meant as work but couldn't be read: Loro asks again, like a person. */
  | { intent: "again"; say: string };

export interface VoiceTurnInput {
  /** What he just said. */
  said: string;
  /** Everything said about the job so far, this turn included (he may build it up over turns). */
  transcript: string;
  log: ConvTurn[];
  lang: Lang;
  business: string;
  tone: SpokenTone;
  catalog: CatalogEntry[];
  prices: PriceListEntry[];
  today: string;
  answers?: DetailAnswer[];
  client?: AiClient;
}

const again = (lang: Lang, f: string): string =>
  lang === "es"
    ? `Perdón${f ? `, ${f}` : ""}, no te agarré bien. ¿Me lo dices otra vez, con el trabajo y cuánto es?`
    : "Sorry, I didn't catch that. Can you tell me again, the job and how much?";

/**
 * Reads the turn and, when it is work, writes the draft. `usage` separates the two so the reading
 * (talking to Loro) is never counted as one of his plan's AI requests.
 */
export async function voiceTurn(input: VoiceTurnInput): Promise<{
  turn: VoiceTurn;
  usage: { reading: TokenUsage; writing: TokenUsage | null };
  /** Writing that was started early and not needed: its tokens, once it ends, for the usage record. */
  unused?: Promise<TokenUsage | null>;
  /**
   * For the console: each model call of this turn as it went (how long, how many tries, what came
   * back). `early` is the writing that was let go, once it ends.
   */
  calls: {
    reading: { ms: number; ok: boolean; attempts: number; usage: TokenUsage } | null;
    writing: { ms: number; result: ParseResult } | null;
    early?: Promise<{ ms: number; result: ParseResult } | null>;
  };
}> {
  const none: TokenUsage = { input: 0, output: 0 };
  const write = (): Promise<{ ms: number; result: ParseResult }> => {
    const started = Date.now();
    return parseRequest({
      transcript: input.transcript, lang: input.lang, catalog: input.catalog, prices: input.prices, today: input.today,
      answers: input.answers, ask: "necessary", voice: input.tone, client: input.client,
    }).then((result) => ({ ms: Date.now() - started, result }));
  };
  const fromWriter = (r: ParseResult): VoiceTurn =>
    r.ok ? { intent: "job", parsed: r.value }
    : r.error === "not_a_job" && r.reply ? { intent: "chat", say: r.reply }
    : { intent: "again", say: again(input.lang, input.tone.friend) };

  // Answers to Loro's own questions are always about the job: straight to the writer.
  if (input.answers) {
    const w = await write();
    return { turn: fromWriter(w.result), usage: { reading: none, writing: w.result.usage }, calls: { reading: null, writing: w } };
  }

  // The writer starts early on words that look like work; a failure there surfaces only if it is used.
  const early = likelyJob(input.said) ? write() : null;
  early?.catch(() => {});
  let reading: Awaited<ReturnType<typeof readTurn>> | null = null;
  const readStarted = Date.now();
  try {
    reading = await readTurn(
      { lang: input.lang, business: input.business, owner: input.tone.owner, friend: input.tone.friend, waiting: "", draft: null, log: input.log, message: input.said, voice: true, channel: "call" },
      input.client,
    );
  } catch (err) {
    console.error("[voice turn]", err);
  }
  const read = reading ? { ms: Date.now() - readStarted, ok: reading.ok, attempts: reading.attempts ?? 1, usage: reading.usage } : null;
  if (reading?.ok && reading.turn.intent === "chat") {
    // The early writing, if any, is let go: he gets his answer now, and its tokens are recorded when it ends.
    return {
      turn: { intent: "chat", say: reading.turn.reply },
      usage: { reading: reading.usage, writing: null },
      ...(early ? { unused: early.then((w) => w.result.usage, () => null) } : {}),
      calls: { reading: read, writing: null, ...(early ? { early: early.then((w) => w, () => null) } : {}) },
    };
  }
  // Work (or a reading that couldn't be had: then his words are treated as work, as before).
  const w = await (early ?? write());
  return { turn: fromWriter(w.result), usage: { reading: reading?.usage ?? none, writing: w.result.usage }, calls: { reading: read, writing: w } };
}

export { cleanAnswers };
