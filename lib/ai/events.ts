import { sql } from "../db";
import { later } from "../later";
import { platformOf, type Surface } from "../platform";
import { CHAT_MODEL, MODEL } from "./config";
import type { ParseResult, TokenUsage } from "./parse";
import { CONVERSE_PROMPT_VERSION } from "./prompts/converse";
import { PARSE_PROMPT_VERSION } from "./prompts/parse-request";

// One row per AI call, for the console (/admin/quality and the cost numbers). Written after the
// response wherever the calls are made; a failure here goes to the log and never to the person.
// For a job (a draft written from his words, or a change to one) the row also keeps what he said and
// what Loro wrote, so it can be compared with what he finally saved. Only platform admins read that.

export type AiResult = "ok" | "questions" | "failed" | "not_a_job" | "cannot" | "unused" | "error";

/** The line of a draft as Loro wrote it: enough to compare with the saved document, nothing more. */
export interface DraftLine {
  description: string;
  detail?: string;
  quantity: number;
  unitPriceCents: number;
  /** "said" | "catalog" | "suggested" | "typed": where the price came from. */
  source: string;
}

export interface DraftOutput {
  kind?: string;
  customerName?: string;
  items: DraftLine[];
  notes?: string;
  /** Where the work is done, when he said it. */
  jobAddress?: string;
  /** Follow-up questions Loro asked before writing (their count is enough for the console). */
  questions?: number;
  /** What Loro said out loud about the draft, when the line was kept. */
  say?: string;
}

export interface AiEvent {
  accountId: string;
  userId: string | null;
  /** parse · revise · voice_turn_reading · whatsapp_reading · chat · read_photo · … */
  task: string;
  surface: Surface;
  model: string;
  promptVersion?: string;
  ms: number;
  usage: TokenUsage;
  attempts?: number;
  result: AiResult;
  sayOk?: boolean | null;
  transcript?: string;
  output?: DraftOutput;
  documentId?: string;
}

/** His words the way a document stores them, so the two can be matched later. */
export const normalTranscript = (t: string): string => t.trim().slice(0, 5000);

const lines = (items: DraftLine[]): DraftLine[] =>
  items.slice(0, 50).map((i) => ({
    description: i.description, ...(i.detail ? { detail: i.detail } : {}), quantity: i.quantity, unitPriceCents: i.unitPriceCents, source: i.source,
  }));

export async function recordAiEvent(e: AiEvent): Promise<void> {
  const output = e.output ? { ...e.output, items: lines(e.output.items) } : null;
  await sql()`insert into ai_events (account_id, user_id, task, surface, model, prompt_version, ms, input_tokens, output_tokens,
      attempts, result, say_ok, transcript, output, document_id)
    values (${e.accountId}, ${e.userId}, ${e.task.slice(0, 40)}, ${e.surface}, ${e.model.slice(0, 100)}, ${(e.promptVersion ?? "").slice(0, 100)},
      ${Math.max(0, Math.round(e.ms))}, ${Math.max(0, Math.round(e.usage.input))}, ${Math.max(0, Math.round(e.usage.output))},
      ${Math.min(10, Math.max(0, e.attempts ?? 1))}, ${e.result}, ${e.sayOk ?? null},
      ${e.transcript === undefined ? null : normalTranscript(e.transcript)}, ${output ? sql().json(output as never) : null}, ${e.documentId ?? null})`;
}

/** Records it after the response, and never lets a failure reach the person. */
export const noteAi = (e: AiEvent): Promise<void> => later("ai event", () => recordAiEvent(e));

/**
 * Records it right now, still without ever throwing. For work that already runs after the response
 * (the WhatsApp conversation), where the draft may be saved a moment later in the same run: the
 * record has to be there before the document is linked to it.
 */
export const saveAi = (e: AiEvent): Promise<void> => recordAiEvent(e).catch((err) => console.error("[ai event]", err));

/** The surface of an app request, from its User-Agent. */
export const surfaceOf = (req: Request): Surface => platformOf(req.headers.get("user-agent"));

/**
 * A plain AI call (reading a photo, pricing, a plan…): how long it took, what it used and whether it
 * worked. `started` is `Date.now()` from before the call.
 */
export function noteAiCall(
  req: Request, who: { accountId: string; userId: string },
  call: { task: string; model: string; started: number; usage: TokenUsage; ok: boolean; promptVersion?: string },
): Promise<void> {
  return noteAi({
    accountId: who.accountId, userId: who.userId, task: call.task, surface: surfaceOf(req), model: call.model, promptVersion: call.promptVersion,
    ms: Date.now() - call.started, usage: call.usage, result: call.ok ? "ok" : "failed",
  });
}

/**
 * A document was just saved: the draft Loro wrote for it is the latest one this business got from
 * the same words. Linking them is what lets the console compare what Loro wrote with what was kept.
 * A document typed by hand (no words) has no draft to link.
 */
export async function linkDraft(accountId: string, documentId: string, transcript: string): Promise<void> {
  const words = normalTranscript(transcript);
  if (!words) return;
  await sql()`update ai_events set document_id = ${documentId}
    where id = (select id from ai_events where account_id = ${accountId} and task = 'parse' and result = 'ok'
      and transcript = ${words} and document_id is null and created_at > now() - interval '7 days'
      order by created_at desc limit 1)`;
}

export const noteDraftSaved = (accountId: string, documentId: string, transcript: string): Promise<void> =>
  later("ai link", () => linkDraft(accountId, documentId, transcript));

/** The same, right now and without throwing (see saveAi). */
export const saveDraftLink = (accountId: string, documentId: string, transcript: string): Promise<void> =>
  linkDraft(accountId, documentId, transcript).catch((err) => console.error("[ai link]", err));

type Who = { accountId: string; userId: string | null; surface: Surface };

/**
 * The writer's answer (lib/ai/parse.ts) as a row: a draft ("ok"), questions first, "no te entendí"
 * ("failed"), or words that weren't a job. `unused` marks writing that was started early and let go.
 * Null when the model was never asked (there were no words).
 */
export function parseEvent(who: Who, r: ParseResult, call: { ms: number; transcript: string; unused?: boolean }): AiEvent | null {
  if (!r.ok && r.error === "empty") return null;
  const base = { ...who, task: "parse", model: MODEL, promptVersion: PARSE_PROMPT_VERSION, ms: call.ms, usage: r.usage, attempts: r.attempts ?? 1, transcript: call.transcript };
  if (call.unused) return { ...base, result: "unused" };
  if (!r.ok) return { ...base, result: r.error === "not_a_job" ? "not_a_job" : "failed" };
  const v = r.value;
  return {
    ...base, result: v.questions.length ? "questions" : "ok", sayOk: r.sayOk ?? null,
    output: { kind: v.kind, customerName: v.customerName, items: v.items, notes: v.notes, ...(v.jobAddress ? { jobAddress: v.jobAddress } : {}), questions: v.questions.length, ...(v.say ? { say: v.say } : {}) },
  };
}

/** The quick reading of what a message or a spoken turn means (lib/ai/converse.ts). His words aren't kept. */
export function readingEvent(who: Who, task: "voice_turn_reading" | "whatsapp_reading", r: { ms: number; ok: boolean; attempts: number; usage: TokenUsage }): AiEvent {
  return { ...who, task, model: CHAT_MODEL, promptVersion: CONVERSE_PROMPT_VERSION, ms: r.ms, usage: r.usage, attempts: r.attempts, result: r.ok ? "ok" : "failed" };
}
