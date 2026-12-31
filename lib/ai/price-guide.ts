import type Anthropic from "@anthropic-ai/sdk";
import { isPriceUnit, MAX_PRICE_CENTS, type PriceUnit } from "@/lib/my-prices";
import type { Guide } from "@/lib/price-guide";
import type { Lang } from "@/lib/types";
import { MODEL } from "./config";
import { withTool } from "./costs";
import { anthropicClient, type AiClient, type TokenUsage } from "./parse";
import { PRICE_GUIDE_PROMPT_VERSION, PRICE_GUIDE_TOOL, priceGuideSystemPrompt, unitWords } from "./prompts/price-guide";

// Loro's price guide: for a job and its unit, the range contractors in his state typically charge.
// It guides, it never decides: the range is shown beside the price box, he types or taps his own
// price, and only what he saves is his price. A job the model doesn't know gets no guide at all.

export interface GuideAsk { description: string; unit: PriceUnit; quantity?: number }
export type { Guide };

export const MAX_GUIDES = 12;
/** A "range" wider than this is not guidance. */
const MAX_SPREAD = 6;

const clip = (v: unknown, n: number): string =>
  typeof v === "string" ? v.replace(/<[^>]*>/g, "").replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "";

/** What the screens may ask about: 1 to 12 jobs, each with a real description and a unit from the list. */
export function readGuideAsks(raw: unknown): GuideAsk[] | null {
  const list = Array.isArray(raw) ? raw : null;
  if (!list || !list.length || list.length > MAX_GUIDES) return null;
  const out: GuideAsk[] = [];
  for (const v of list) {
    const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const description = clip(r.description, 200);
    if (description.length < 3) return null;
    const quantity = typeof r.quantity === "number" && Number.isFinite(r.quantity) && r.quantity > 0 && r.quantity <= 1_000_000 ? r.quantity : undefined;
    out.push({ description, unit: isPriceUnit(r.unit) ? r.unit : "job", ...(quantity && quantity !== 1 ? { quantity } : {}) });
  }
  return out;
}

/**
 * The model's ranges, one per job asked (null = no guide). Kept only when it is a plain range: both
 * ends above zero, low ≤ high, not absurdly wide, inside what a price can be. The note loses any
 * dollar amount (a second price hiding in a sentence) by being dropped whole.
 */
export function checkGuides(raw: unknown, count: number): (Guide | null)[] {
  const out: (Guide | null)[] = Array.from({ length: count }, () => null);
  const list = Array.isArray((raw as { guides?: unknown })?.guides) ? (raw as { guides: unknown[] }).guides : [];
  const seen = new Set<number>();
  for (const v of list.slice(0, MAX_GUIDES * 2)) {
    const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const n = typeof r.n === "number" && Number.isInteger(r.n) ? r.n : 0;
    if (n < 1 || n > count || seen.has(n)) continue;
    seen.add(n);
    if (r.known !== true) continue;
    const cents = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.round(x * 100) : 0);
    const low = cents(r.low), high = cents(r.high);
    if (low < 1 || high < low || high > MAX_PRICE_CENTS || high > low * MAX_SPREAD) continue;
    const note = clip(r.note, 160);
    out[n - 1] = { lowCents: low, highCents: high, note: /\$|\b(dólares|dolares|dollars|usd)\b/i.test(note) ? "" : note };
  }
  return out;
}

export type GuideResult =
  | { ok: true; guides: (Guide | null)[]; usage: TokenUsage; promptVersion: string }
  | { ok: false; usage: TokenUsage };

/** One call for all the jobs asked about (one nudge if the model answers in prose). */
export async function guidePrices(opts: { items: GuideAsk[]; state: string; trades: string; lang: Lang; client?: AiClient }): Promise<GuideResult> {
  const usage: TokenUsage = { input: 0, output: 0 };
  const items = opts.items.slice(0, MAX_GUIDES);
  if (!items.length) return { ok: false, usage };
  // A document line with a quantity and no unit of its own: the price asked for is for one of them.
  const per = (i: GuideAsk) => (i.quantity && i.unit === "job" ? "one unit of this line (the line's total is the quantity times this price)" : unitWords(i.unit));
  const jobs = items.map((i, n) => `${n + 1}. ${i.description.replace(/[<>]/g, "")} | priced per: ${per(i)}${i.quantity ? ` | quantity on this job: ${i.quantity}` : ""}`).join("\n");
  const { input } = await withTool(opts.client ?? anthropicClient(), {
    model: MODEL, max_tokens: 3000,
    system: priceGuideSystemPrompt(opts.lang, opts.state.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase(), opts.trades.replace(/[^a-z_, -]/gi, "").slice(0, 120)),
    messages: [{ role: "user", content: `<jobs>\n${jobs}\n</jobs>` }],
    tools: [PRICE_GUIDE_TOOL as Anthropic.Tool], tool_choice: { type: "auto" },
  }, PRICE_GUIDE_TOOL.name, usage);
  if (!input) return { ok: false, usage };
  return { ok: true, guides: checkGuides(input, items.length), usage, promptVersion: PRICE_GUIDE_PROMPT_VERSION };
}
