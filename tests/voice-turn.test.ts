import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { checkTurn, spokenText } from "@/lib/ai/converse";
import { checkSay, parseRequest, type AiClient } from "@/lib/ai/parse";
import { converseSystemPrompt } from "@/lib/ai/prompts/converse";
import { parseSystemPrompt } from "@/lib/ai/prompts/parse-request";
import { openaiInstructions } from "@/lib/voice";
import { cleanLog, likelyJob, toneFor, voiceTurn, type VoiceTurnInput } from "@/lib/voice-turn";

// Talking to Loro out loud. What he says is the model's own wording, never a template, so these
// check the lines it can't cross (amounts), what the model is told, and what a turn does with a
// thank-you, a job, and a model that is down. The model is scripted.

const msg = (name: string, input: unknown): Anthropic.Message =>
  ({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 9, output_tokens: 4 }, content: [{ type: "tool_use", id: "t", name, input }] }) as unknown as Anthropic.Message;
type Calls = Anthropic.MessageCreateParamsNonStreaming[];
/** Answers by what is asked: the reading (read_turn) or the writing (record_request). Nothing left for a kind = that model is down. */
function model(script: { turn?: unknown[]; job?: unknown[] }): AiClient & { turns: Calls; jobs: Calls } {
  const turns: Calls = [], jobs: Calls = [];
  return {
    turns, jobs,
    async create(p) {
      const asked = (p.tools?.[0] as { name?: string } | undefined)?.name ?? "";
      const [queue, log] = asked === "read_turn" ? [script.turn, turns] : [script.job, jobs];
      log.push(structuredClone(p));
      const a = queue?.shift() as ({ tool?: string } & Record<string, unknown>) | undefined;
      if (!a) throw new Error(`no scripted answer for ${asked}`);
      const { tool, ...input } = a;
      return msg(tool ?? asked, input);
    },
  };
}
const job = (say: string, o: Record<string, unknown> = {}) => ({
  kind: "invoice", customer_name: "Ana", notes: "", questions: [], say,
  items: [{ description: "Pintura interior de sala", detail: "Se realizó la pintura interior de la sala.", quantity: 1, unit_price: 1200, price_source: "said" }], ...o,
});
const base = (o: Partial<VoiceTurnInput>): VoiceTurnInput => ({
  said: "", transcript: "", log: [], lang: "es", business: "Pintura Hernández", tone: { owner: "José", friend: "causa" }, catalog: [], prices: [], today: "2026-12-24", ...o,
});

describe("what Loro says about a draft", () => {
  const items = [{ quantity: 1, unitPriceCents: 120000 }, { quantity: 3, unitPriceCents: 40000 }];
  it("keeps his own words when every amount is the draft's", () => {
    expect(checkSay("Ya quedó la de Ana: la sala en $1,200 y las 3 ventanas a $400, son $2,400 en total.", items, "pinté la sala 1200 y 3 ventanas a 400")).toContain("$2,400");
    // The sum of the lines, a line's amount and a unit price are all his to say.
    expect(checkSay("Las ventanas salen en $1,200.", items, "")).toBe("Las ventanas salen en $1,200.");
  });
  it("throws the line away when it says an amount that isn't in the draft", () => {
    expect(checkSay("Ya quedó, son $2,500 en total.", items, "pinté la sala 1200 y 3 ventanas a 400")).toBe("");
    expect(checkSay("Te la dejé en $1,150 con descuento.", items, "pinté la sala 1200")).toBe("");
  });
  it("is only words: no marks, no emoji", () => {
    expect(checkSay("**Listo** 🎉, la de Ana por $1,200.", items, "")).toBe("Listo , la de Ana por $1,200.");
    expect(spokenText("¡De nada! 😄 *Aquí* estoy.")).toBe("¡De nada! Aquí estoy.");
  });
  it("comes back with the draft, and is left out when it breaks the rule", async () => {
    const good = await parseRequest({ transcript: "factura para Ana, pinté la sala 1200", lang: "es", catalog: [], today: "2026-12-24", client: model({ job: [job("Ya quedó la de Ana: la pintura de la sala, $1,200. Échale un ojo.")] }) });
    expect(good.ok && good.value.say).toBe("Ya quedó la de Ana: la pintura de la sala, $1,200. Échale un ojo.");
    const bad = await parseRequest({ transcript: "factura para Ana, pinté la sala 1200", lang: "es", catalog: [], today: "2026-12-24", client: model({ job: [job("Ya quedó, $1,500.")] }) });
    expect(bad.ok).toBe(true);
    expect(bad.ok && "say" in bad.value).toBe(false);
  });
  it("tells the writer to speak like a person, to him, in his country's manner", () => {
    const p = parseSystemPrompt("es", "2026-12-24", { voice: { owner: "José", friend: "causa" } });
    expect(p).toContain("what Loro says OUT LOUD");
    expect(p).toContain("never a list being read");
    expect(p).toContain("His name is José.");
    expect(p).toContain("friends say \"causa\"");
    expect(p).toContain("Never a number that isn't in the items or in his words");
    expect(parseSystemPrompt("es", "2026-12-24")).toContain("no regional slang");
  });
});

describe("reading a spoken turn", () => {
  it("tells the reader it is a call: speech, short, never an error message", () => {
    const p = converseSystemPrompt({ lang: "es", business: "Pintura Hernández", owner: "José", friend: "", channel: "call" });
    expect(p).toContain("TALKING to you out loud");
    expect(p).toContain("It is SPEECH");
    expect(p).toContain("not like an error message");
    expect(p).toContain("Never choose answer, revise, send, cancel or pdf here");
    // The WhatsApp reader is untouched.
    expect(converseSystemPrompt({ lang: "es", business: "B", owner: "", friend: "" })).toContain("on WhatsApp");
  });
  it("in a call his words are work or talk, and what is said has no marks", () => {
    const c = { waiting: "", draft: null, message: "mándala", channel: "call" as const };
    expect(checkTurn({ intent: "send", reply: "", change: "", value: "" }, c).value!.intent).toBe("job");
    expect(checkTurn({ intent: "chat", reply: "**¡De nada!** 😄", change: "", value: "" }, c).value!.reply).toBe("¡De nada!");
  });
  it("keeps a clean, short memory of the conversation the app sends", () => {
    const log = cleanLog([{ who: "owner", text: " hola   Loro " }, { who: "x", text: "no" }, { who: "loro", text: "" }, "junk", { who: "loro", text: "x".repeat(900) }]);
    expect(log).toEqual([{ who: "owner", text: "hola Loro" }, { who: "loro", text: "x".repeat(400) }]);
    expect(cleanLog(Array.from({ length: 30 }, (_, i) => ({ who: "owner", text: `t${i}` }))).length).toBe(10);
    expect(cleanLog("nope")).toEqual([]);
  });
  it("starts the writer early only on words that look like work", () => {
    for (const yes of ["pinté la sala de Ana 1200", "hazme una factura", "le cambié la chapa a la puerta de doña Marta ayer en la tarde"]) expect(likelyJob(yes), yes).toBe(true);
    for (const no of ["gracias Loro", "oye cómo estás", "jaja qué bueno"]) expect(likelyJob(no), no).toBe(false);
  });
  it("words him by his country only when Loro speaks that way", () => {
    expect(toneFor({ lang: "es", country: "PE", voiceName: "" }, "José Hernández")).toEqual({ owner: "José", friend: "causa" });
    expect(toneFor({ lang: "es", country: "US", voiceName: "" }, "José")).toEqual({ owner: "José", friend: "" });
    expect(toneFor({ lang: "en", country: "PE", voiceName: "" }, "")).toEqual({ owner: "", friend: "" });
  });
});

describe("a turn of the conversation", () => {
  it("answers a thank-you at once, without writing anything", async () => {
    const ai = model({ turn: [{ intent: "chat", reply: "¡De nada, causa! Para eso estamos.", change: "", value: "" }] });
    const r = await voiceTurn(base({ said: "gracias Loro", transcript: "gracias Loro", client: ai }));
    expect(r.turn).toEqual({ intent: "chat", say: "¡De nada, causa! Para eso estamos." });
    expect(ai.jobs.length).toBe(0);
    expect(r.usage.writing).toBeNull();
    expect(String(ai.turns[0].system)).toContain("TALKING to you out loud");
  });
  it("writes a job, with Loro's own words about it, in a chat's sparing questions", async () => {
    const ai = model({ turn: [{ intent: "job", reply: "", change: "", value: "" }], job: [job("Ya quedó la de Ana: la pintura de la sala, $1,200. Échale un ojo, causa.")] });
    const r = await voiceTurn(base({ said: "pinté la sala de Ana, mil doscientos", transcript: "pinté la sala de Ana, mil doscientos 1200", client: ai }));
    expect(r.turn.intent).toBe("job");
    expect(r.turn.intent === "job" && r.turn.parsed.say).toBe("Ya quedó la de Ana: la pintura de la sala, $1,200. Échale un ojo, causa.");
    expect(String(ai.jobs[0].system)).toContain("ask ONLY what you can't write the line without");
    expect(String(ai.jobs[0].system)).toContain("friends say \"causa\"");
  });
  it("lets go of writing it started early when the words turn out to be talk", async () => {
    const ai = model({ turn: [{ intent: "chat", reply: "Uy, qué bueno que ya cobraste esos 500.", change: "", value: "" }], job: [job("x")] });
    const r = await voiceTurn(base({ said: "oye ya me pagaron los 500 de ayer", transcript: "oye ya me pagaron los 500 de ayer", client: ai }));
    expect(r.turn).toEqual({ intent: "chat", say: "Uy, qué bueno que ya cobraste esos 500." });
    // The early writing did run; its tokens are handed back to be recorded.
    expect(ai.jobs.length).toBe(1);
    expect(await r.unused).toEqual({ input: 9, output: 4 });
    // For the console: the reading that answered him, and the writing that was let go, once it ends.
    expect(r.calls.reading).toMatchObject({ ok: true, attempts: 1, usage: { input: 9, output: 4 } });
    expect(r.calls.writing).toBeNull();
    expect(await r.calls.early).toMatchObject({ ms: expect.any(Number), result: { ok: true, attempts: 1 } });
  });
  it("hands the console each model call of a turn: the reading and the writing, with their tries", async () => {
    const ai = model({ turn: [{ intent: "job", reply: "", change: "", value: "" }], job: [{}, job("Ya quedó la de Ana: la pintura de la sala, $1,200.")] });
    const r = await voiceTurn(base({ said: "pinté la sala de Ana, mil doscientos", transcript: "pinté la sala de Ana, mil doscientos 1200", client: ai }));
    expect(r.calls.reading).toMatchObject({ ok: true, attempts: 1 });
    // The writer's first answer had no items, so it was asked again: two tries, and the line he says was kept.
    expect(r.calls.writing).toMatchObject({ ms: expect.any(Number), result: { ok: true, attempts: 2, sayOk: true, usage: { input: 18, output: 8 } } });
    expect(r.calls.early).toBeUndefined();
    // Answers to Loro's own questions go straight to the writer: there is no reading to record.
    const answered = await voiceTurn(base({ said: "una", transcript: "puerta para Ana 900", answers: [{ question: "¿Cuántas puertas?", answer: "1" }], client: model({ job: [job("")] }) }));
    expect(answered.calls.reading).toBeNull();
    expect(answered.calls.writing?.result).toMatchObject({ ok: true, attempts: 1, sayOk: null });
  });
  it("when the writer says the words weren't a job, Loro just answers; when it can't read them, he asks again like a person", async () => {
    const notJob = await voiceTurn(base({ said: "oye una pregunta", transcript: "oye una pregunta", client: model({ turn: [{ intent: "job", reply: "", change: "", value: "" }], job: [{ tool: "not_a_job", reply: "Claro, dime." }] }) }));
    expect(notJob.turn).toEqual({ intent: "chat", say: "Claro, dime." });
    const unread = await voiceTurn(base({ said: "eso mismo de ayer", transcript: "eso mismo de ayer", client: model({ turn: [{ intent: "job", reply: "", change: "", value: "" }], job: [{}, {}] }) }));
    expect(unread.turn).toEqual({ intent: "again", say: "Perdón, causa, no te agarré bien. ¿Me lo dices otra vez, con el trabajo y cuánto es?" });
  });
  it("treats his words as work when the reading can't be had, and sends answers straight to the writer", async () => {
    const down = model({ job: [job("La de Ana, $1,200.")] });
    expect((await voiceTurn(base({ said: "pinté la sala de Ana 1200", transcript: "pinté la sala de Ana 1200", client: down }))).turn.intent).toBe("job");
    const ai = model({ job: [job("La de Ana, $1,200.")] });
    const r = await voiceTurn(base({ said: "dos", transcript: "pinté la sala de Ana 1200", answers: [{ question: "¿Cuántas manos?", answer: "dos" }], client: ai }));
    expect(r.turn.intent).toBe("job");
    expect(ai.turns.length).toBe(0);
    expect(String(ai.jobs[0].messages[0].content)).toContain("¿Cuántas manos? → dos");
  });
});

describe("how he sounds", () => {
  it("is told to talk, not read, in Spanish and in English", () => {
    const es = openaiInstructions("openai:cedar:local", "PE", "es");
    expect(es).toContain("No leas");
    expect(es).toContain("alguien de Perú");
    expect(es).toContain("Nunca como locutor");
    expect(openaiInstructions("openai:cedar:us", "US", "en")).toContain("Do not read");
  });
});
