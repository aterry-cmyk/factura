import type Anthropic from "@anthropic-ai/sdk";
import { validatePlan, type PlanMilestone } from "@/lib/projects";
import type { Lang } from "@/lib/types";
import { MODEL } from "./config";
import { anthropicClient, type AiClient, type TokenUsage } from "./parse";
import { LORO_PROMPT_VERSION, loroSystemPrompt } from "./prompts/loro";
import { PLAN_TOOL } from "./prompts/plan-project";

// Loro's conversation on a page. One call per message; the answer is plain text, plus a plan when
// the owner asked for one on the new-project page (checked by validatePlan like the planner's).

export interface LoroTurn { role: "user" | "assistant"; text: string }

export type LoroResult =
  | { ok: true; reply: string; plan: PlanMilestone[] | null; model: string; promptVersion: string; usage: TokenUsage }
  | { ok: false; error: string; usage: TokenUsage };

export const MAX_TURNS = 20;
export const MAX_MESSAGE_CHARS = 2000;

/** Reads the browser's conversation: alternating turns, the last one the owner's, each within limits. */
export function readTurns(raw: unknown): LoroTurn[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const turns: LoroTurn[] = [];
  for (const t of raw.slice(-MAX_TURNS)) {
    const o = t as { role?: unknown; text?: unknown };
    if ((o.role !== "user" && o.role !== "assistant") || typeof o.text !== "string") return null;
    const text = o.text.trim().slice(0, MAX_MESSAGE_CHARS);
    if (!text) return null;
    turns.push({ role: o.role, text });
  }
  if (turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user") return null;
  for (let i = 1; i < turns.length; i++) if (turns[i].role === turns[i - 1].role) return null;
  return turns;
}

/** Plain text for the chat box: the model is told no markdown, and what slips through is removed. */
export function plainReply(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|\s)[*_](\S[^*_]*?)[*_](?=\s|$|[.,;:!?])/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*[•*]\s+/gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function askLoro(opts: { lang: Lang; facts: string; canPlan: boolean; turns: LoroTurn[]; client?: AiClient }): Promise<LoroResult> {
  const usage: TokenUsage = { input: 0, output: 0 };
  const client = opts.client ?? anthropicClient();
  const messages: Anthropic.MessageParam[] = opts.turns.map((t, i) => ({
    role: t.role,
    content: i === 0 ? `<page>\n${opts.facts}\n</page>\n\n${t.text}` : t.text,
  }));
  const res = await client.create({
    model: MODEL,
    max_tokens: 1500,
    system: loroSystemPrompt(opts.lang, { canPlan: opts.canPlan }),
    messages,
    ...(opts.canPlan ? { tools: [PLAN_TOOL as Anthropic.Tool], tool_choice: { type: "auto" } } : {}),
  });
  usage.input += res.usage?.input_tokens ?? 0;
  usage.output += res.usage?.output_tokens ?? 0;
  const text = plainReply(res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n"));
  let plan: PlanMilestone[] | null = null;
  const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === PLAN_TOOL.name);
  if (call && opts.canPlan) {
    const checked = validatePlan((call.input as { milestones?: unknown })?.milestones);
    if (checked.ok) plan = checked.value;
    else if (!text) return { ok: false, error: checked.errors.join(" "), usage };
  }
  if (!text && !plan) return { ok: false, error: "no_answer", usage };
  const fallback = opts.lang === "es" ? "Puse el plan en el formulario; revísalo y ajusta lo que quieras." : "I put the plan in the form; review it and adjust what you like.";
  return { ok: true, reply: text || fallback, plan, model: res.model ?? MODEL, promptVersion: LORO_PROMPT_VERSION, usage };
}
