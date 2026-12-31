import type Anthropic from "@anthropic-ai/sdk";
import type { DocKind, Lang, LineItem } from "@/lib/types";
import { cleanAddress } from "@/lib/validate";
import { MODEL } from "./config";
import { amountsHeard, anthropicClient, asString, inventedNumbers, parseEffort, quantityHeard, saidAddress, type AiClient, type TokenUsage } from "./parse";
import { CANNOT_REVISE_TOOL, REVISE_PROMPT_VERSION, REVISION_TOOL, reviseSystemPrompt, reviseUserMessage, type CurrentLine } from "./prompts/revise";

// A change to a draft, asked for in a chat. The model rewrites; this file is the line it can't
// cross: a price only moves to an amount he said in this request, a quantity only to one he said,
// and the wording never gains a number that wasn't already his.

export interface Revision {
  customerName: string;
  items: LineItem[];
  notes: string;
  /** Where the work is done: the draft's own, unless he said a new one in this request. */
  jobAddress: string;
  /** What Loro tells him changed. */
  summary: string;
  /** Titles of lines he added without a price: Loro asks for it instead of inventing one. */
  missingPrice: string[];
}

/** `attempts`: how many times the model was asked (1 = the checks accepted its first answer), for the console. */
export type ReviseResult =
  | { ok: true; value: Revision; model: string; promptVersion: string; usage: TokenUsage; attempts?: number }
  /** `reply` is set when the model said the change can't be made on a draft. */
  | { ok: false; error: string; reply?: string; usage: TokenUsage; attempts?: number };

export interface ReviseInput {
  kind: DocKind;
  lang: Lang;
  customerName: string;
  items: LineItem[];
  notes: string;
  /** The draft's job address as it stands ("" or left out when it has none). */
  jobAddress?: string;
  /** His original words for this document (the transcript), so wording can lean on what he said. */
  saidBefore: string;
  /** The change he asked for now. */
  change: string;
}

/**
 * The model's revision against the draft and his words. Returns problems when it invented
 * something; otherwise the new lines, each keeping where its price came from.
 */
export function checkRevision(input: unknown, cur: ReviseInput): { problems: string[]; value?: Revision } {
  const problems: string[] = [];
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const raw = Array.isArray(r.items) ? r.items : [];
  if (raw.length === 0) problems.push("items: the draft keeps at least one line.");
  // Numbers the wording may use: his, old and new, and what the draft already says.
  const known = [cur.saidBefore, cur.change, cur.notes, ...cur.items.flatMap((i) => [i.description, i.detail ?? ""])].join(" \n ");
  const saidNow = amountsHeard(cur.change);
  const missingPrice: string[] = [];
  const used = new Set<number>();
  /** The old line a returned line continues: same place if the price matches, else any unused one with that price. */
  const oldFor = (i: number, cents: number): LineItem | null => {
    if (cur.items[i] && cur.items[i].unitPriceCents === cents && !used.has(i)) return used.add(i), cur.items[i];
    const j = cur.items.findIndex((o, k) => o.unitPriceCents === cents && !used.has(k));
    return j >= 0 ? (used.add(j), cur.items[j]) : null;
  };
  const items: LineItem[] = raw.slice(0, 50).flatMap((v, i) => {
    const it = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const description = asString(it.description, 200);
    const detail = asString(it.detail, 400);
    const quantity = typeof it.quantity === "number" && it.quantity > 0 ? it.quantity : NaN;
    const price = typeof it.unit_price === "number" && it.unit_price >= 0 ? it.unit_price : NaN;
    if (!description) problems.push(`items[${i}].description is empty.`);
    for (const [name, text] of [["description", description], ["detail", detail]] as const) {
      const invented = text ? inventedNumbers(text, known, []) : [];
      if (invented.length) problems.push(`items[${i}].${name} has ${invented.join(", ")}, which he didn't say. Use only details he said.`);
    }
    if (!Number.isFinite(quantity)) problems.push(`items[${i}].quantity must be a positive number.`);
    if (!Number.isFinite(price)) problems.push(`items[${i}].unit_price must be a number of dollars.`);
    if (!description || !Number.isFinite(quantity) || !Number.isFinite(price)) return [];
    const cents = Math.round(price * 100);
    if (it.price_source === "missing") {
      missingPrice.push(description);
      return [];
    }
    const old = oldFor(i, cents);
    let item: LineItem;
    if (old) {
      // Same price as before: it keeps where that price came from (said, his list, a suggestion he accepted).
      item = { description, quantity, unitPriceCents: cents, source: old.source };
      if (old.basis) item.basis = old.basis;
      if (quantity !== old.quantity && !quantityHeard(quantity, cur.change))
        problems.push(`items[${i}].quantity ${quantity}: he didn't say that number now. Keep ${old.quantity}.`);
    } else if (saidNow.has(cents)) {
      item = { description, quantity, unitPriceCents: cents, source: "said" };
      if (!quantityHeard(quantity, cur.change)) problems.push(`items[${i}].quantity ${quantity}: he didn't say that number.`);
    } else {
      problems.push(`items[${i}].unit_price ${price}: he didn't say that amount in his request, and no line had it. Keep the line's price, or use "missing" for a new line without a price.`);
      return [];
    }
    if (detail) item.detail = detail;
    return [item];
  });
  // The address moves only to one he gave in this request, word for word and number for number, and
  // comes off only when he talks about the address. Anything else is the model changing a fact on
  // its own: it is told so and asked again, so Loro never says "changed" about an address it kept.
  const had = cur.jobAddress ?? "";
  const given = typeof r.job_address === "string" ? cleanAddress(r.job_address) : had;
  let jobAddress = had;
  if (given !== had) {
    const asIs = `return it exactly as it is: ${JSON.stringify(had)}.`;
    if (!given) {
      if (/direcci[oó]n|address/i.test(cur.change)) jobAddress = "";
      else problems.push(`job_address: he didn't ask to take the address off; ${asIs}`);
    } else if (saidAddress(given, cur.change)) jobAddress = given;
    else problems.push(`job_address ${JSON.stringify(given)} has a number or a name he didn't say in this request. Use only the address he gave now, with his words and numbers, or ${asIs}`);
  }
  if (problems.length) return { problems };
  if (!items.length && !missingPrice.length) return { problems: ["items: the draft keeps at least one line."] };
  return {
    problems,
    value: {
      customerName: asString(r.customer_name, 120) || cur.customerName,
      // A new line without a price isn't added: the draft stays as it was and Loro asks.
      items: missingPrice.length ? cur.items : items,
      notes: missingPrice.length ? cur.notes : asString(r.notes, 1000),
      jobAddress: missingPrice.length ? had : jobAddress,
      summary: asString(r.summary, 300),
      missingPrice,
    },
  };
}

export const REVISE_ATTEMPTS = 2;

export async function reviseDraft(cur: ReviseInput, client: AiClient = anthropicClient()): Promise<ReviseResult> {
  const usage: TokenUsage = { input: 0, output: 0 };
  const lines: CurrentLine[] = cur.items.map((i) => ({ description: i.description, detail: i.detail ?? "", quantity: i.quantity, unitPrice: i.unitPriceCents / 100 }));
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: reviseUserMessage({ customerName: cur.customerName, lines, notes: cur.notes, jobAddress: cur.jobAddress, saidBefore: cur.saidBefore, change: cur.change }) },
  ];
  let problems: string[] = [];
  const effort = parseEffort();
  for (let attempt = 1; attempt <= REVISE_ATTEMPTS; attempt++) {
    const res = await client.create({
      model: MODEL,
      max_tokens: 8000,
      system: reviseSystemPrompt(cur.lang, cur.kind),
      messages,
      tools: [REVISION_TOOL as Anthropic.Tool, CANNOT_REVISE_TOOL as Anthropic.Tool],
      tool_choice: { type: "auto" },
      ...(effort ? { output_config: { effort } } : {}),
    });
    usage.input += res.usage?.input_tokens ?? 0;
    usage.output += res.usage?.output_tokens ?? 0;
    const cannot = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === CANNOT_REVISE_TOOL.name);
    if (cannot) return { ok: false, error: "cannot", reply: asString((cannot.input as { reply?: unknown })?.reply, 500), usage, attempts: attempt };
    const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === REVISION_TOOL.name);
    const checked = call ? checkRevision(call.input, cur) : { problems: ["You didn't call record_revision."] };
    if (checked.value) return { ok: true, value: checked.value, model: MODEL, promptVersion: REVISE_PROMPT_VERSION, usage, attempts: attempt };
    problems = checked.problems;
    if (call) {
      messages.push({ role: "assistant", content: res.content });
      messages.push({
        role: "user",
        content: [{ type: "tool_result", tool_use_id: call.id, is_error: true, content: `Fix these and call record_revision again:\n- ${problems.join("\n- ")}` }],
      });
    } else {
      messages.push({ role: "assistant", content: res.content.length ? res.content : "(no answer)" });
      messages.push({ role: "user", content: "Answer with the record_revision tool." });
    }
  }
  return { ok: false, error: problems.join(" "), usage, attempts: REVISE_ATTEMPTS };
}
