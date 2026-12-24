// What Loro's AI and messaging cost the platform, for the console. Token prices are the providers'
// list prices for the model ids in lib/ai/config.ts; everything marked ESTIMATE is a round number
// to be corrected from the provider's own bill. Nothing here is charged to anyone: it only lets the
// team see the cost per job, per person, per business and per day.
//
// Amounts are in micro-dollars (millionths of a dollar), as whole numbers: one request costs a
// fraction of a cent, so whole cents would round most of them to zero. A price of $2 per million
// tokens is exactly 2 micro-dollars per token.

/** List price in US dollars per million tokens. */
export interface TokenPrice {
  input: number;
  output: number;
}

/**
 * Anthropic's list prices per million tokens. Claude Haiku 5.5's price is for prompts up to 100,000
 * tokens, which every Loro prompt is. Cached input (cheaper) isn't recorded separately, so a call
 * that hit the cache is counted at the full input price: the number can only be a little high.
 */
export const MODEL_PRICES: Record<string, TokenPrice> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

export const priceFor = (model: string): TokenPrice | null => MODEL_PRICES[model] ?? null;

/** Tokens × price, in micro-dollars. Null when the model has no price here (it is never guessed). */
export function tokenCostMicros(model: string, inputTokens: number, outputTokens: number): number | null {
  const p = priceFor(model);
  if (!p) return null;
  return Math.round(inputTokens * p.input + outputTokens * p.output);
}

export interface TokenUse {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface AiCost {
  /** Micro-dollars for the calls whose model has a price. */
  micros: number;
  inputTokens: number;
  outputTokens: number;
  /** Tokens of calls on a model with no price here: shown as "sin precio", never added as zero cost silently. */
  unpricedTokens: number;
  unpricedModels: string[];
}

/** Adds up groups of token use (one per model, or per call): cost is linear, so the grouping doesn't change it. */
export function aiCost(rows: TokenUse[]): AiCost {
  const out: AiCost = { micros: 0, inputTokens: 0, outputTokens: 0, unpricedTokens: 0, unpricedModels: [] };
  let exact = 0;
  for (const r of rows) {
    out.inputTokens += r.inputTokens;
    out.outputTokens += r.outputTokens;
    const p = priceFor(r.model);
    if (!p) {
      out.unpricedTokens += r.inputTokens + r.outputTokens;
      if (r.model && !out.unpricedModels.includes(r.model)) out.unpricedModels.push(r.model);
      continue;
    }
    exact += r.inputTokens * p.input + r.outputTokens * p.output;
  }
  out.micros = Math.round(exact);
  return out;
}

// ---- Estimates: voice and messages. Correct each from the provider's bill. ----

/** ESTIMATE. OpenAI text-to-speech (Loro's voice), US dollars per million characters spoken. Correct from OpenAI's bill. */
export const VOICE_USD_PER_MILLION_CHARS_ESTIMATE = 15;
/** ESTIMATE. OpenAI speech-to-text (his voice turned into words), US dollars per minute of audio. Correct from OpenAI's bill. */
export const TRANSCRIBE_USD_PER_MINUTE_ESTIMATE = 0.006;
/** ESTIMATE. One text message to a US number, carrier fees included, in US dollars. Correct from the Telnyx / Twilio bill. */
export const SMS_USD_PER_MESSAGE_ESTIMATE = 0.01;
/** ESTIMATE. One WhatsApp message sent by Loro's number to a client (a template), in US dollars. Correct from the Telnyx bill. */
export const WHATSAPP_USD_PER_MESSAGE_ESTIMATE = 0.02;
/** ESTIMATE. One email, in US dollars. Correct from the Resend bill. */
export const EMAIL_USD_PER_MESSAGE_ESTIMATE = 0.0004;

/** What `usage_events` counted, by kind. */
export interface OtherUse {
  voiceChars: number;
  transcribeSeconds: number;
  sms: number;
  whatsapp: number;
  email: number;
}
export const NO_OTHER_USE: OtherUse = { voiceChars: 0, transcribeSeconds: 0, sms: 0, whatsapp: 0, email: 0 };

/** The estimated cost of voice and messages, each line in micro-dollars. Every number here is an estimate. */
export function otherCostMicros(u: OtherUse): { voice: number; transcribe: number; sms: number; whatsapp: number; email: number; total: number } {
  const voice = Math.round(u.voiceChars * VOICE_USD_PER_MILLION_CHARS_ESTIMATE);
  const transcribe = Math.round((u.transcribeSeconds / 60) * TRANSCRIBE_USD_PER_MINUTE_ESTIMATE * 1_000_000);
  const sms = Math.round(u.sms * SMS_USD_PER_MESSAGE_ESTIMATE * 1_000_000);
  const whatsapp = Math.round(u.whatsapp * WHATSAPP_USD_PER_MESSAGE_ESTIMATE * 1_000_000);
  const email = Math.round(u.email * EMAIL_USD_PER_MESSAGE_ESTIMATE * 1_000_000);
  return { voice, transcribe, sms, whatsapp, email, total: voice + transcribe + sms + whatsapp + email };
}

/** "$0.0113" for a job, "$12.40" for a total: small amounts keep four decimals so they don't read as zero. */
export function formatMicros(micros: number): string {
  const dollars = micros / 1_000_000;
  if (micros === 0) return "$0.00";
  return `$${dollars.toFixed(Math.abs(dollars) < 1 ? 4 : 2)}`;
}
