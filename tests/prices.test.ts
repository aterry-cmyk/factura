import { describe, expect, it } from "vitest";
import { CHAT_MODEL, MODEL } from "@/lib/ai/config";
import {
  aiCost, EMAIL_USD_PER_MESSAGE_ESTIMATE, formatMicros, MODEL_PRICES, NO_OTHER_USE, otherCostMicros, priceFor, SMS_USD_PER_MESSAGE_ESTIMATE,
  tokenCostMicros, TRANSCRIBE_USD_PER_MINUTE_ESTIMATE, VOICE_USD_PER_MILLION_CHARS_ESTIMATE, WHATSAPP_USD_PER_MESSAGE_ESTIMATE,
} from "@/lib/ai/prices";

describe("what the AI costs", () => {
  it("has a list price for every model the app uses", () => {
    // If a model id changes in lib/ai/config.ts, its price has to be added here too.
    expect(priceFor(MODEL)).toEqual({ input: 2, output: 10 });
    expect(priceFor(CHAT_MODEL)).toEqual({ input: 0.1, output: 0.5 });
    expect(Object.keys(MODEL_PRICES).sort()).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5"]);
  });

  it("multiplies tokens by the price per million, in micro-dollars", () => {
    // 3,000 in at $2/M = $0.006; 500 out at $10/M = $0.005 → $0.011.
    expect(tokenCostMicros("claude-sonnet-5-5", 3000, 500)).toBe(11_000);
    // 1,000,000 in and 1,000,000 out on the small model: $0.10 + $0.50.
    expect(tokenCostMicros("claude-haiku-5-5", 1_000_000, 1_000_000)).toBe(600_000);
    // 700 in at $0.10/M = $0.00007; 60 out at $0.50/M = $0.00003 → $0.0001.
    expect(tokenCostMicros("claude-haiku-5-5", 700, 60)).toBe(100);
    expect(tokenCostMicros("claude-sonnet-5-5", 0, 0)).toBe(0);
  });

  it("never guesses a price for a model it doesn't know", () => {
    expect(tokenCostMicros("some-other-model", 1000, 1000)).toBeNull();
    const c = aiCost([
      { model: "claude-sonnet-5-5", inputTokens: 1000, outputTokens: 100 },
      { model: "some-other-model", inputTokens: 400, outputTokens: 50 },
      { model: "some-other-model", inputTokens: 1, outputTokens: 1 },
    ]);
    expect(c).toEqual({ micros: 3000, inputTokens: 1401, outputTokens: 151, unpricedTokens: 452, unpricedModels: ["some-other-model"] });
  });

  it("adds up the same whether the calls are grouped or one by one", () => {
    const calls = [
      { model: "claude-haiku-5-5", inputTokens: 333, outputTokens: 7 },
      { model: "claude-haiku-5-5", inputTokens: 334, outputTokens: 8 },
      { model: "claude-sonnet-5-5", inputTokens: 2100, outputTokens: 640 },
    ];
    const grouped = [
      { model: "claude-haiku-5-5", inputTokens: 667, outputTokens: 15 },
      { model: "claude-sonnet-5-5", inputTokens: 2100, outputTokens: 640 },
    ];
    // 667 × 0.1 + 15 × 0.5 = 74.2; 2100 × 2 + 640 × 10 = 10,600 → 10,674 (rounded once, at the end).
    expect(aiCost(calls).micros).toBe(10_674);
    expect(aiCost(grouped).micros).toBe(10_674);
    expect(aiCost([]).micros).toBe(0);
  });

  it("estimates voice and messages from named constants", () => {
    expect(otherCostMicros(NO_OTHER_USE)).toEqual({ voice: 0, transcribe: 0, sms: 0, whatsapp: 0, email: 0, total: 0 });
    const c = otherCostMicros({ voiceChars: 10_000, transcribeSeconds: 600, sms: 10, whatsapp: 5, email: 100 });
    expect(c.voice).toBe(Math.round(10_000 * VOICE_USD_PER_MILLION_CHARS_ESTIMATE));
    expect(c.transcribe).toBe(Math.round(10 * TRANSCRIBE_USD_PER_MINUTE_ESTIMATE * 1e6));
    expect(c.sms).toBe(Math.round(10 * SMS_USD_PER_MESSAGE_ESTIMATE * 1e6));
    expect(c.whatsapp).toBe(Math.round(5 * WHATSAPP_USD_PER_MESSAGE_ESTIMATE * 1e6));
    expect(c.email).toBe(Math.round(100 * EMAIL_USD_PER_MESSAGE_ESTIMATE * 1e6));
    expect(c.total).toBe(c.voice + c.transcribe + c.sms + c.whatsapp + c.email);
    // With the estimates as written: $0.15 + $0.06 + $0.10 + $0.10 + $0.04.
    expect(c.total).toBe(450_000);
  });

  it("shows small amounts with four decimals and totals with two", () => {
    expect(formatMicros(11_000)).toBe("$0.0110");
    expect(formatMicros(12_400_000)).toBe("$12.40");
    expect(formatMicros(0)).toBe("$0.00");
  });
});
