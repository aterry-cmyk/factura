import type Anthropic from "@anthropic-ai/sdk";
import { CHAT_MODEL } from "./config";
import { anthropicClient, type AiClient, type TokenUsage } from "./parse";
import { converseSystemPrompt, converseUserMessage, INTENTS, TURN_TOOL, type Intent, type TurnContext } from "./prompts/converse";

// What one WhatsApp message means. One quick call per message; the answer is checked like every
// other model answer, and when it can't be had the conversation falls back to careful defaults
// (see lib/whatsapp/flow.ts) instead of guessing a job.

export interface TurnReading {
  intent: Intent;
  /** Loro's words back, for chat. */
  reply: string;
  /** The change he asked for, for revise. */
  change: string;
  /** His answer, cleaned, for answer. */
  value: string;
}

/** `attempts`: how many times the model was asked (1 = its first answer was usable), for the console. */
export type TurnResult = { ok: true; turn: TurnReading; usage: TokenUsage; attempts?: number } | { ok: false; error: string; usage: TokenUsage; attempts?: number };

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** WhatsApp shows *bold* and plain text: anything else the model slips in is taken out. */
export function chatText(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 900);
}

/** What can be said out loud: no marks, no emoji, one flowing line. */
export function spokenText(text: string): string {
  return text
    .replace(/[*_#`~]/g, "")
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

/** The model's reading, kept only when it is usable: a known intent, and words when it is chat. */
export function checkTurn(input: unknown, c: Pick<TurnContext, "waiting" | "draft" | "message" | "channel">): { problems: string[]; value?: TurnReading } {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const problems: string[] = [];
  let intent = (INTENTS as readonly string[]).includes(String(r.intent)) ? (r.intent as Intent) : null;
  if (!intent) problems.push(`intent must be one of: ${INTENTS.join(", ")}.`);
  // Out loud there is no bold and no emoji: only words.
  const reply = c.channel === "call" ? spokenText(str(r.reply, 1200)) : chatText(str(r.reply, 1200));
  const change = str(r.change, 400);
  const value = str(r.value, 300);
  if (intent === "chat" && !reply) problems.push("reply is empty: for chat, say something back.");
  if (intent === "revise" && !change) problems.push("change is empty: say what to change in the draft.");
  // Nothing was asked, so nothing can be an answer: it is conversation, or (a real sentence) it is work.
  if (intent === "answer" && !c.waiting) intent = !reply && c.message.trim().split(/\s+/).length >= 4 ? "job" : "chat";
  // There is no draft to change, send or cancel. With words, Loro says so; without, it is a new job.
  if (intent === "revise" && !c.draft) intent = reply ? "chat" : "job";
  // In a call there is no draft to change, send or cancel: his words are work or they are talk.
  if (c.channel === "call" && intent && intent !== "job" && intent !== "chat") intent = reply ? "chat" : "job";
  if (problems.length || !intent) return { problems };
  return { problems, value: { intent, reply, change, value } };
}

export const TURN_ATTEMPTS = 2;

export async function readTurn(c: TurnContext, client: AiClient = anthropicClient()): Promise<TurnResult> {
  const usage: TokenUsage = { input: 0, output: 0 };
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: converseUserMessage(c) }];
  let problems: string[] = [];
  for (let attempt = 1; attempt <= TURN_ATTEMPTS; attempt++) {
    const res = await client.create({
      model: CHAT_MODEL,
      // Thinking counts toward this; the answer itself is a few lines.
      max_tokens: 2000,
      system: converseSystemPrompt(c),
      messages,
      tools: [TURN_TOOL as Anthropic.Tool],
      tool_choice: { type: "auto" },
      output_config: { effort: "low" },
    });
    usage.input += res.usage?.input_tokens ?? 0;
    usage.output += res.usage?.output_tokens ?? 0;
    const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === TURN_TOOL.name);
    if (!call) {
      // He answered in plain words without the tool: those words are a conversational reply.
      const text = chatText(res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n"));
      if (text) return { ok: true, turn: { intent: "chat", reply: c.channel === "call" ? spokenText(text) : text, change: "", value: "" }, usage, attempts: attempt };
      problems = ["You didn't call read_turn."];
      messages.push({ role: "assistant", content: res.content.length ? res.content : "(no answer)" });
      messages.push({ role: "user", content: "Answer with the read_turn tool." });
      continue;
    }
    const checked = checkTurn(call.input, c);
    if (checked.value) return { ok: true, turn: checked.value, usage, attempts: attempt };
    problems = checked.problems;
    messages.push({ role: "assistant", content: res.content });
    messages.push({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: call.id, is_error: true, content: `Fix these and call read_turn again:\n- ${problems.join("\n- ")}` }],
    });
  }
  return { ok: false, error: problems.join(" "), usage, attempts: TURN_ATTEMPTS };
}
