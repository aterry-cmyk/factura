import type Anthropic from "@anthropic-ai/sdk";
import { isPriceUnit, MAX_PRICE_CENTS, priceKey, type PriceUnit } from "@/lib/my-prices";
import type { Lang } from "@/lib/types";
import { MODEL } from "./config";
import { withTool } from "./costs";
import { amountsHeard, anthropicClient, inventedNumbers, type AiClient, type TokenUsage } from "./parse";
import { MY_PRICES_PROMPT_VERSION, MY_PRICES_TOOL, myPricesSystemPrompt } from "./prompts/my-prices";

// "Dile a Loro tus precios": what he says he charges, read into lines for his price list. Nothing
// is saved here; he sees the lines and saves the ones that are right.

export interface HeardPrice {
  description: string;
  unit: PriceUnit;
  unitPriceCents: number;
}

export type PriceListResult =
  | { ok: true; items: HeardPrice[]; usage: TokenUsage; promptVersion: string }
  | { ok: false; error: "empty" | "no_answer" | "nothing_found"; usage: TokenUsage };

export const MAX_PRICE_TEXT = 2000;

const clip = (v: unknown, n: number): string =>
  typeof v === "string" ? v.replace(/<[^>]*>/g, "").replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "";

/**
 * Checks the model's lines against his words. A line stays only when its price is an amount he
 * actually said; a price that isn't in the text is dropped, never kept as a guess. A description
 * with a number he didn't say is dropped too (an invented size or count). A unit that isn't on the
 * list becomes "per job". The same job and unit twice keeps the first.
 */
export function checkPriceList(raw: unknown, text: string): HeardPrice[] {
  const heard = amountsHeard(text);
  const list = Array.isArray((raw as { items?: unknown })?.items) ? (raw as { items: unknown[] }).items : [];
  const seen = new Set<string>();
  return list.slice(0, 50).flatMap((v) => {
    const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const description = clip(r.description, 120);
    const cents = typeof r.unit_price === "number" && Number.isFinite(r.unit_price) ? Math.round(r.unit_price * 100) : 0;
    if (!description || cents < 1 || cents > MAX_PRICE_CENTS || !heard.has(cents)) return [];
    if (inventedNumbers(description, text, []).length) return [];
    const unit: PriceUnit = isPriceUnit(r.unit) ? r.unit : "job";
    const key = priceKey({ description, unit });
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ description, unit, unitPriceCents: cents }];
  });
}

/** One small call with the record_price_list tool (one nudge if the model answers in prose). */
export async function readPriceList(opts: { text: string; lang: Lang; client?: AiClient }): Promise<PriceListResult> {
  const usage: TokenUsage = { input: 0, output: 0 };
  const text = opts.text.trim().slice(0, MAX_PRICE_TEXT);
  if (text.length < 3) return { ok: false, error: "empty", usage };
  const client = opts.client ?? anthropicClient();
  const { input } = await withTool(client, {
    model: MODEL, max_tokens: 2000,
    system: myPricesSystemPrompt(opts.lang),
    messages: [{ role: "user", content: `<prices>\n${text.replace(/[<>]/g, "")}\n</prices>` }],
    tools: [MY_PRICES_TOOL as Anthropic.Tool], tool_choice: { type: "auto" },
  }, MY_PRICES_TOOL.name, usage);
  if (!input) return { ok: false, error: "no_answer", usage };
  const items = checkPriceList(input, text);
  if (!items.length) return { ok: false, error: "nothing_found", usage };
  return { ok: true, items, usage, promptVersion: MY_PRICES_PROMPT_VERSION };
}
