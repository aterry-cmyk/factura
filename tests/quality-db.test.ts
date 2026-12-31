import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

// The console's quality and cost numbers against a real Postgres (TEST_DATABASE_URL; wiped), on
// rows whose answers are worked out by hand in the comments.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const SONNET = "claude-sonnet-5-5";
const HAIKU = "claude-haiku-5-5";

suite("AI quality and cost", () => {
  let store: typeof import("@/lib/store");
  let events: typeof import("@/lib/ai/events");
  let quality: typeof import("@/lib/quality");
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    store = await import("@/lib/store");
    events = await import("@/lib/ai/events");
    quality = await import("@/lib/quality");
  });
  beforeEach(async () => {
    await db`truncate events, documents, customers, usage_events, sessions, auth_tokens, auth_attempts, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
  });
  afterAll(async () => {
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  async function business(name: string, person: string) {
    const [a] = await db`insert into accounts (name) values (${name}) returning id`;
    await db`insert into settings (account_id, business_name) values (${a.id}, ${name})`;
    const [u] = await db`insert into users (email, name, password_hash) values (${`${person.toLowerCase()}@example.com`}, ${person}, 'x') returning id`;
    await db`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
    return { accountId: String(a.id), userId: String(u.id) };
  }
  type Item = { description: string; quantity: number; unitPriceCents: number; source: "said" | "suggested" | "typed" | "catalog" };
  const item = (description: string, cents: number, source: Item["source"] = "said"): Item => ({ description, quantity: 1, unitPriceCents: cents, source });
  const draft = (customer: string, items: Item[], transcript: string) => ({
    kind: "invoice" as const, lang: "es" as const,
    customer: { name: customer, company: "", email: "", phone: "" },
    business: { name: "B", ownerName: "", address: "", phone: "", email: "", website: "" },
    items, state: "MD", taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" as const },
    paymentMethods: {}, notes: "", transcript,
  });
  /** One AI call, `daysAgo` days back. Returns its id. */
  async function call(who: { accountId: string; userId: string | null }, e: {
    task?: string; result: string; attempts?: number; sayOk?: boolean | null; ms?: number; model?: string; tin?: number; tout?: number;
    transcript?: string; items?: Item[]; daysAgo?: number; surface?: string; documentId?: string;
  }): Promise<string> {
    const [r] = await db`insert into ai_events (account_id, user_id, task, surface, model, ms, input_tokens, output_tokens, attempts, result, say_ok, transcript, output, document_id, created_at)
      values (${who.accountId}, ${who.userId}, ${e.task ?? "parse"}, ${e.surface ?? "ios"}, ${e.model ?? SONNET}, ${e.ms ?? 0}, ${e.tin ?? 0}, ${e.tout ?? 0},
        ${e.attempts ?? 1}, ${e.result}, ${e.sayOk ?? null}, ${e.transcript ?? null}, ${e.items ? db.json({ kind: "invoice", customerName: "Ana", items: e.items } as never) : null},
        ${e.documentId ?? null}, now() - ${`${e.daysAgo ?? 1} days`}::interval) returning id`;
    return String(r.id);
  }

  /** The week of rows every test below reads. */
  async function week() {
    const A = await business("Pintura Hernández", "Jose");
    const B = await business("Techos López", "Ana");
    const id: Record<string, string> = {};
    // 1 · a draft on the first try, his spoken line kept → saved exactly as written.
    id.e1 = await call(A, { result: "ok", sayOk: true, ms: 2000, tin: 3000, tout: 500, transcript: "factura para ana, pintar la cocina 2200", items: [item("Pintar la cocina", 220000)] });
    // 2 · a draft on the second try, his spoken line thrown away → saved with the suggested price changed and a line added.
    id.e2 = await call(A, { result: "ok", attempts: 2, sayOk: false, ms: 4000, tin: 5000, tout: 900, transcript: "ventanas y materiales 350", items: [item("Cambio de ventanas", 145000, "suggested"), item("Materiales", 35000)] });
    // 3 · questions first.  4 · the checks never passed.  5 · not a job.
    await call(A, { result: "questions", ms: 1000, tin: 2000, tout: 200, transcript: "una puerta" });
    await call(A, { result: "failed", attempts: 2, ms: 6000, tin: 4000, tout: 600, transcript: "mmm" });
    await call(A, { result: "not_a_job", ms: 800, tin: 1000, tout: 50, transcript: "gracias loro" });
    // 6 · a draft he never saved.
    id.e6 = await call(A, { result: "ok", ms: 3000, tin: 3000, tout: 400, transcript: "cambio de puerta 900", items: [item("Cambio de puerta", 90000)], surface: "web" });
    // 7 · writing started early and not needed.  8 · the provider failed.
    await call(A, { result: "unused", ms: 2500, tin: 2500, tout: 300, transcript: "hola" });
    await call(A, { result: "error", attempts: 0, ms: 100 });
    // 9 · another business: a draft he saved and then cancelled.
    id.e9 = await call(B, { result: "ok", sayOk: true, ms: 2000, tin: 3000, tout: 500, transcript: "techo nuevo 5000", items: [item("Techo nuevo", 500000)], surface: "whatsapp" });
    // 10 · ten days ago: outside the week, inside the month.
    await call(A, { result: "ok", attempts: 2, ms: 9000, tin: 1000, tout: 100, transcript: "de antes", items: [item("De antes", 100)], daysAgo: 10 });
    // Two quick readings of spoken turns on the small model.
    await call(A, { task: "voice_turn_reading", result: "ok", model: HAIKU, ms: 300, tin: 700, tout: 60 });
    await call(A, { task: "voice_turn_reading", result: "ok", model: HAIKU, ms: 500, tin: 700, tout: 60 });

    const d1 = await store.createDocument(A.accountId, draft("Ana", [item("Pintar la cocina", 220000)], "factura para ana, pintar la cocina 2200"), { today: "2026-12-20" });
    const d2 = await store.createDocument(A.accountId, draft("Ana", [item("Cambio de ventanas", 160000, "typed"), item("Materiales", 35000), item("Limpieza", 20000, "typed")], "  ventanas y materiales 350 \n"), { today: "2026-12-20" });
    const d3 = await store.createDocument(B.accountId, draft("Luis", [item("Techo nuevo", 500000)], "techo nuevo 5000"), { today: "2026-12-20" });
    await events.linkDraft(A.accountId, d1.id, "factura para ana, pintar la cocina 2200");
    await events.linkDraft(A.accountId, d2.id, "  ventanas y materiales 350 \n");
    await events.linkDraft(B.accountId, d3.id, "techo nuevo 5000");
    await store.setStatus(B.accountId, d3.id, "void");
    // A change to the second draft, asked for in a chat: the lines as they now stand.
    id.rev = await call(A, { task: "revise", result: "ok", ms: 3500, tin: 2000, tout: 300, transcript: "agrega limpieza por 200", surface: "whatsapp", documentId: d2.id,
      items: [item("Cambio de ventanas", 160000, "typed"), item("Materiales", 35000), item("Limpieza", 20000, "typed")] });
    return { A, B, id, d1, d2, d3 };
  }

  it("links a saved document to the draft Loro wrote from the same words, and only that one", async () => {
    const { A, B, id, d1, d2, d3 } = await week();
    const linked = await db`select id::text, document_id from ai_events where document_id is not null and task = 'parse' order by id`;
    expect(linked.map((r) => [r.id, r.document_id])).toEqual([[id.e1, d1.id], [id.e2, d2.id], [id.e9, d3.id]]);
    // The same words in another business link nothing; neither does a document typed by hand.
    await events.linkDraft(B.accountId, d1.id, "cambio de puerta 900");
    await events.linkDraft(A.accountId, d1.id, "   ");
    expect((await db`select document_id from ai_events where id = ${id.e6}`)[0].document_id).toBeNull();
  });

  it("counts the week: jobs, first tries, failures, the spoken line, speed and cost", async () => {
    await week();
    const s = await quality.qualitySummary(7);
    const writer = s.tasks.find((t) => t.task === "parse")!;
    // Nine writer calls; five answers passed the checks (1, 2, 3, 6, 9), four of them on the first try (not 2); one never passed (4).
    expect(writer).toMatchObject({ calls: 9, answered: 5, firstTry: 4, failed: 1, notAJob: 1, errors: 1, unused: 1 });
    expect(s.jobsWritten).toBe(4); // 1, 2, 6, 9
    expect(s.firstTryRate).toBe(67); // 4 of 6 checked answers
    expect(s.failureRate).toBe(17); // 1 of 6
    expect(s.say).toEqual({ written: 3, dropped: 1 });
    expect(s.saved).toEqual({ written: 4, saved: 3 });
    // Milliseconds of the seven calls that really answered: 800, 1000, 2000, 2000, 3000, 4000, 6000.
    expect(writer.medianMs).toBe(2000);
    expect(writer.p90Ms).toBe(4800);
    // Writer tokens: 23,500 in × $2/M + 3,450 out × $10/M = $0.0815 → $0.020375 a job.
    expect(s.writerCost).toMatchObject({ micros: 81_500, inputTokens: 23_500, outputTokens: 3_450, unpricedTokens: 0 });
    expect(s.costPerJobMicros).toBe(20_375);
    // Plus two readings (700 × 0.1 + 60 × 0.5 = 100 each) and the change (2,000 × 2 + 300 × 10 = 7,000).
    expect(s.cost.micros).toBe(88_700);
    expect(s.tasks.find((t) => t.task === "voice_turn_reading")).toMatchObject({ calls: 2, answered: 2, firstTry: 2, medianMs: 400, cost: { micros: 200 } });
    expect(s.tasks.find((t) => t.task === "revise")).toMatchObject({ calls: 1, answered: 1, cost: { micros: 7000 } });
    // The month also has the old draft: five written, and its second try lowers the first-try rate to 4 of 7.
    const month = await quality.qualitySummary(30);
    expect([month.jobsWritten, month.firstTryRate, month.saved.saved]).toEqual([5, 57, 3]);
  });

  it("measures the edits: lines kept as written, changed, added, and suggested prices", async () => {
    await week();
    const { edits } = await quality.qualitySummary(7);
    // Draft 1 saved as written. Draft 2: the suggested window price changed, materials kept, a line added. Draft 9 cancelled.
    expect(edits).toEqual({
      drafts: 2, unchanged: 1, cancelled: 1, lines: 3, exact: 2, wording: 0, price: 1, quantity: 0, removed: 0, added: 1,
      suggested: { accepted: 0, changed: 1, removed: 0 },
    });
  });

  it("follows a later edit of the saved draft: the comparison is with what he ended up with", async () => {
    const { A, d1 } = await week();
    // He reworded the first invoice's line and kept its price.
    await store.updateDraft(A.accountId, d1.id, draft("Ana", [item("Pintura de cocina, paredes y techo", 220000, "typed")], "factura para ana, pintar la cocina 2200"), "2026-12-20");
    const { edits } = await quality.qualitySummary(7);
    expect(edits).toMatchObject({ drafts: 2, unchanged: 0, lines: 3, exact: 1, wording: 1, price: 1, added: 1 });
  });

  it("gives an empty period zeros and no rates", async () => {
    const s = await quality.qualitySummary(7);
    expect(s).toMatchObject({
      tasks: [], jobsWritten: 0, firstTryRate: null, failureRate: null, say: { written: 0, dropped: 0 }, saved: { written: 0, saved: 0 },
      edits: { drafts: 0, lines: 0 }, reviews: { good: 0, bad: 0 }, cost: { micros: 0 }, costPerJobMicros: null,
    });
    expect(await quality.reviewList({ days: 7 })).toEqual([]);
    const days = await quality.costPerDay(7);
    expect(days).toHaveLength(8);
    expect(days.every((d) => d.calls === 0 && d.cost.micros === 0)).toBe(true);
  });

  it("lists the jobs to review with what was kept, and keeps an admin's verdicts", async () => {
    const { A, id, d2 } = await week();
    const list = await quality.reviewList({ days: 7 });
    // Newest first: the change, then the drafts (all one day old, in the order they were made).
    expect(list.map((i) => i.id).sort()).toEqual([id.e1, id.e2, id.e6, id.e9, id.rev].sort());
    const two = list.find((i) => i.id === id.e2)!;
    expect(two).toMatchObject({
      business: "Pintura Hernández", person: "Jose", surface: "ios", attempts: 2, transcript: "ventanas y materiales 350", kind: "invoice",
      document: { id: d2.id, status: "draft" }, diff: { exact: 1, price: 1, added: 1, unchanged: false }, review: null,
      costMicros: 19_000, // 5,000 × 2 + 900 × 10
    });
    expect(two.drafted.map((l) => [l.description, l.unitPriceCents, l.source])).toEqual([["Cambio de ventanas", 145000, "suggested"], ["Materiales", 35000, "said"]]);
    expect(list.find((i) => i.id === id.e6)).toMatchObject({ document: null, diff: null });
    expect(list.find((i) => i.id === id.e9)).toMatchObject({ business: "Techos López", document: { status: "void" }, diff: null });
    expect(list.find((i) => i.id === id.rev)).toMatchObject({ task: "revise", transcript: "agrega limpieza por 200", diff: { unchanged: true } });

    expect(await quality.saveReview(id.e1, "good", "", A.userId)).toBe(true);
    expect(await quality.saveReview(id.e2, "good", "", A.userId)).toBe(true);
    expect(await quality.saveReview(id.e2, "bad", "Puso un precio de ventanas muy bajo.", A.userId)).toBe(true); // changed his mind: one verdict per job
    expect(await quality.saveReview(id.e9, "good", "x".repeat(900), A.userId)).toBe(true);
    expect(await quality.saveReview("999999", "good", "", A.userId)).toBe(false);
    expect(await quality.saveReview("abc", "good", "", A.userId)).toBe(false);
    expect((await quality.qualitySummary(7)).reviews).toEqual({ good: 2, bad: 1 });
    expect((await db`select char_length(note) as n from ai_reviews where ai_event_id = ${id.e9}`)[0].n).toBe(500);

    expect((await quality.reviewList({ days: 7, filter: "bad" })).map((i) => [i.id, i.review?.verdict, i.review?.note, i.review?.by])).toEqual([[id.e2, "bad", "Puso un precio de ventanas muy bajo.", "Jose"]]);
    expect((await quality.reviewList({ days: 7, filter: "unreviewed" })).map((i) => i.id).sort()).toEqual([id.e6, id.rev].sort());
    expect((await quality.reviewList({ days: 7, filter: "edited" })).map((i) => i.id)).toEqual([id.e2]);
    expect((await quality.reviewList({ days: 7, accountId: A.accountId })).some((i) => i.id === id.e9)).toBe(false);
    // Taking a verdict back.
    expect(await quality.saveReview(id.e1, null, "", A.userId)).toBe(true);
    expect((await quality.qualitySummary(7)).reviews).toEqual({ good: 1, bad: 1 });
  });

  it("adds up one business's calls and cost, per person, with voice and texts as estimates", async () => {
    const { A, B } = await week();
    await db`insert into usage_events (account_id, kind, quantity) values (${A.accountId}, 'voice_chars', 10000), (${A.accountId}, 'sms', 10), (${B.accountId}, 'sms', 99)`;
    const since = new Date(Date.now() - 5 * 86_400_000).toISOString();
    const a = await quality.accountAi(A.accountId, since);
    expect(a.tasks).toEqual([{ task: "parse", calls: 8, failed: 2 }, { task: "voice_turn_reading", calls: 2, failed: 0 }, { task: "revise", calls: 1, failed: 0 }]);
    expect(a.calls).toBe(11);
    // Everything of the week except the other business's draft: 81,500 − 11,000 + 200 + 7,000.
    expect(a.cost.micros).toBe(77_700);
    expect(a.people).toEqual([{ userId: A.userId, name: "Jose", calls: 11, cost: expect.objectContaining({ micros: 77_700 }) }]);
    expect(a.other).toEqual({ voiceChars: 10000, transcribeSeconds: 0, sms: 10, whatsapp: 0, email: 0 });
    expect(a.otherCost).toMatchObject({ voice: 150_000, sms: 100_000, total: 250_000 });
    expect(a.recent).toHaveLength(12); // the latest calls whatever their date, the old one included
    expect((await quality.accountAi(B.accountId, since)).cost.micros).toBe(11_000);

    const top = await quality.costPerAccount(7);
    expect(top.map((t) => [t.business, t.calls, t.cost.micros])).toEqual([["Pintura Hernández", 11, 77_700], ["Techos López", 1, 11_000]]);
    const days = await quality.costPerDay(7);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    expect(days.find((d) => d.day === yesterday)).toMatchObject({ calls: 12, cost: { micros: 88_700 } });
    expect(days.reduce((n, d) => n + d.cost.micros, 0)).toBe(88_700);
  });

  it("records a call from the writer's own answer, and never lets a bad record throw", async () => {
    const A = await business("Pintura Hernández", "Jose");
    const who = { accountId: A.accountId, userId: A.userId, surface: "android" as const };
    const ok = events.parseEvent(who, {
      ok: true, usage: { input: 2100, output: 640 }, attempts: 2, sayOk: false,
      value: { kind: "estimate", customerName: "Juan", notes: "", jobAddress: "", questions: [], model: SONNET, promptVersion: "p", items: [{ description: "Pintar la sala", detail: "Dos manos.", quantity: 1, unitPriceCents: 90000, source: "suggested", needsConfirm: true, basis: "Típico." }] },
    }, { ms: 5123.4, transcript: "  estimado para juan, pintar la sala  " });
    await events.recordAiEvent(ok!);
    const [row] = await db`select task, surface, model, ms, input_tokens, output_tokens, attempts, result, say_ok, transcript, output from ai_events`;
    expect(row).toMatchObject({
      task: "parse", surface: "android", model: SONNET, ms: 5123, input_tokens: 2100, output_tokens: 640, attempts: 2, result: "ok", say_ok: false,
      transcript: "estimado para juan, pintar la sala",
      output: { kind: "estimate", customerName: "Juan", questions: 0, items: [{ description: "Pintar la sala", detail: "Dos manos.", quantity: 1, unitPriceCents: 90000, source: "suggested" }] },
    });
    // What each kind of answer is recorded as.
    const failed = { ok: false as const, error: "items[0].description is empty.", usage: { input: 1, output: 1 }, attempts: 2 };
    expect(events.parseEvent(who, failed, { ms: 1, transcript: "x" })).toMatchObject({ result: "failed", attempts: 2 });
    expect(events.parseEvent(who, { ...failed, error: "not_a_job" }, { ms: 1, transcript: "x" })).toMatchObject({ result: "not_a_job" });
    expect(events.parseEvent(who, { ...failed, error: "empty" }, { ms: 1, transcript: "" })).toBeNull();
    expect(events.parseEvent(who, failed, { ms: 1, transcript: "x", unused: true })).toMatchObject({ result: "unused" });
    expect(events.readingEvent(who, "voice_turn_reading", { ms: 300, ok: true, attempts: 1, usage: { input: 700, output: 60 } })).toMatchObject({ task: "voice_turn_reading", model: HAIKU, result: "ok" });

    // A record that can't be written (no such business) is logged, not thrown: the person's request goes on.
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(events.noteAi({ ...ok!, accountId: "00000000-0000-0000-0000-000000000000" })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
    expect((await db`select count(*)::int as n from ai_events`)[0].n).toBe(1);
  });

  it("deletes a business's AI records and reviews with the business", async () => {
    const { A, id } = await week();
    await quality.saveReview(id.e1, "good", "", A.userId);
    await db`delete from accounts where id = ${A.accountId}`;
    expect((await db`select count(*)::int as n from ai_events`)[0].n).toBe(1); // the other business's
    expect((await db`select count(*)::int as n from ai_reviews`)[0].n).toBe(0);
  });
});
