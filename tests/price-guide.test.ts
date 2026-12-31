import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import type { AiClient } from "@/lib/ai/parse";
import { checkGuides, guidePrices, readGuideAsks } from "@/lib/ai/price-guide";
import { againstGuide, guideMid, guideRange, guideWarning, ownPriceText } from "@/lib/price-guide";

// Loro's price guide: a range to decide with. These check what may be asked, what of the model's
// answer is kept (a plain range or nothing), and what the model is told. The model is scripted.

const tool = (input: unknown) =>
  ({ usage: { input_tokens: 300, output_tokens: 60 }, content: [{ type: "tool_use", id: "t1", name: "record_guides", input }] }) as unknown as Anthropic.Message;
const prose = { usage: { input_tokens: 40, output_tokens: 5 }, content: [{ type: "text", text: "It depends!" }] } as unknown as Anthropic.Message;
const script = (...answers: Anthropic.Message[]) => {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client: AiClient = { create: async (p) => { calls.push(p); return answers.shift()!; } };
  return { client, calls };
};

describe("what can be asked", () => {
  it("takes 1 to 12 jobs, each with a real description, and falls back to 'per job' for an unknown unit", () => {
    expect(readGuideAsks([{ description: "  Pintura   interior ", unit: "sqft" }, { description: "Cambio de inodoro", unit: "furlong", quantity: 2 }]))
      .toEqual([{ description: "Pintura interior", unit: "sqft" }, { description: "Cambio de inodoro", unit: "job", quantity: 2 }]);
    expect(readGuideAsks([{ description: "<b>Pintura</b> exterior", unit: "job", quantity: 1 }])).toEqual([{ description: "Pintura exterior", unit: "job" }]);
    expect(readGuideAsks([])).toBeNull();
    expect(readGuideAsks("x")).toBeNull();
    expect(readGuideAsks([{ description: "ab", unit: "job" }])).toBeNull();
    expect(readGuideAsks(Array.from({ length: 13 }, () => ({ description: "Pintura", unit: "job" })))).toBeNull();
  });
});

describe("what is kept of the model's answer", () => {
  it("keeps a plain range for the job it belongs to, and nothing for a job it doesn't know", () => {
    const g = checkGuides({ guides: [
      { n: 2, known: true, low: 2.5, high: 4.5, note: "Sube con techos altos y mucha preparación." },
      { n: 1, known: false, low: 0, high: 0, note: "" },
      { n: 3, known: true, low: 450, high: 900, note: "Normalmente $500 con retiro del viejo." },
    ] }, 3);
    expect(g).toEqual([null, { lowCents: 250, highCents: 450, note: "Sube con techos altos y mucha preparación." }, { lowCents: 45000, highCents: 90000, note: "" }]);
  });

  it("drops anything that isn't a range: upside down, zero, absurdly wide, out of bounds, a second answer, a wrong number", () => {
    const g = checkGuides({ guides: [
      { n: 1, known: true, low: 900, high: 450, note: "" },
      { n: 2, known: true, low: 0, high: 50, note: "" },
      { n: 3, known: true, low: 10, high: 500, note: "" },
      { n: 4, known: true, low: 100, high: 99_999_999, note: "" },
      { n: 5, known: true, low: 60, high: 95, note: "ok" },
      { n: 5, known: true, low: 1, high: 2, note: "again" },
      { n: 9, known: true, low: 1, high: 2, note: "" },
      { n: 6, known: "yes", low: 1, high: 2, note: "" },
      "junk",
    ] }, 6);
    expect(g).toEqual([null, null, null, null, { lowCents: 6000, highCents: 9500, note: "ok" }, null]);
    expect(checkGuides(null, 2)).toEqual([null, null]);
  });
});

describe("the call", () => {
  it("asks once for all the jobs, by number, with the unit in words and his state", async () => {
    const { client, calls } = script(tool({ guides: [{ n: 1, known: true, low: 2.5, high: 4.5, note: "Depende de la preparación." }, { n: 2, known: true, low: 60, high: 95, note: "" }] }));
    const r = await guidePrices({ items: [{ description: "Pintura interior <script>", unit: "sqft", quantity: 400 }, { description: "Mano de obra", unit: "hour" }], state: "md", trades: "painting,drywall", lang: "es", client });
    expect(r.ok && r.guides).toEqual([{ lowCents: 250, highCents: 450, note: "Depende de la preparación." }, { lowCents: 6000, highCents: 9500, note: "" }]);
    expect(calls).toHaveLength(1);
    expect(calls[0].messages[0].content).toBe("<jobs>\n1. Pintura interior script | priced per: one square foot | quantity on this job: 400\n2. Mano de obra | priced per: one hour of labor\n</jobs>");
    const system = String(calls[0].system);
    expect(system).toMatch(/He works in MD/);
    expect(system).toMatch(/His trades: painting,drywall/);
    expect(system).toMatch(/Never guess/);
    expect(system).toMatch(/in Spanish/);
    expect(r.usage).toEqual({ input: 300, output: 60 });
  });

  it("nudges once when the model answers in prose, and fails clearly after that", async () => {
    const twice = script(prose, tool({ guides: [{ n: 1, known: true, low: 100, high: 200, note: "" }] }));
    const r = await guidePrices({ items: [{ description: "Cambio de inodoro", unit: "job" }], state: "", trades: "", lang: "en", client: twice.client });
    expect(r.ok && r.guides[0]?.lowCents).toBe(10000);
    expect(String(twice.calls[0].system)).toMatch(/typical US range/);
    expect((await guidePrices({ items: [{ description: "Cambio de inodoro", unit: "job" }], state: "", trades: "", lang: "en", client: script(prose, prose).client })).ok).toBe(false);
    expect((await guidePrices({ items: [], state: "", trades: "", lang: "en", client: script().client })).ok).toBe(false);
  });
});

describe("his price against the guide", () => {
  it("only speaks up when he is far outside it", () => {
    const g = { lowCents: 25000, highCents: 45000, note: "" };
    expect(againstGuide(30000, g)).toBe("ok");
    expect(againstGuide(15000, g)).toBe("ok"); // exactly 60% of the low end
    expect(againstGuide(14999, g)).toBe("low");
    expect(againstGuide(72000, g)).toBe("ok");
    expect(againstGuide(72001, g)).toBe("high");
    expect(guideWarning(30000, g, "es")).toBe("");
    expect(guideWarning(9000, g, "es")).toMatch(/muy por debajo de lo típico/);
    expect(guideWarning(90000, g, "en")).toMatch(/well over what's typical/);
  });

  it("reads the range plainly and offers a middle someone would actually quote", () => {
    expect(guideRange({ lowCents: 250, highCents: 450, note: "" }, "sqft", "MD", "es")).toBe("$2.50–$4.50 por pie² en MD");
    expect(guideRange({ lowCents: 45000, highCents: 90000, note: "" }, "job", "", "en")).toBe("$450–$900 per job");
    expect(guideMid({ lowCents: 250, highCents: 450, note: "" })).toBe(350);
    expect(guideMid({ lowCents: 6000, highCents: 9500, note: "" })).toBe(7800); // $77.50 → $78
    expect(guideMid({ lowCents: 45000, highCents: 90000, note: "" })).toBe(67500);
    expect(guideMid({ lowCents: 380000, highCents: 700000, note: "" })).toBe(540000);
    expect(guideMid({ lowCents: 110, highCents: 120, note: "" })).toBe(120); // never outside the range
    expect(ownPriceText({ cents: 300, unit: "sqft", from: "list" }, "es")).toBe("En tu lista: $3 por pie².");
    expect(ownPriceText({ cents: 220000, unit: "job", from: "past" }, "en")).toBe("You charged $2,200 for this before.");
  });
});
