import { readFileSync } from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import type { AiClient } from "@/lib/ai/parse";

// WhatsApp against a real Postgres (TEST_DATABASE_URL; wiped): linking a number with a code, one
// number per person, and whole conversations: request → questions → suggested prices → draft →
// send, with a scripted model. Nothing reaches Twilio: without its keys "send" hands back his own
// WhatsApp link, which is exactly what the pilot does before the templates are approved.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const tool = (name: string, input: unknown): Anthropic.Message =>
  ({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "tool_use", stop_sequence: null,
     usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "tool_use", id: "t", name, input }] }) as unknown as Anthropic.Message;

/**
 * A scripted model that answers by what it is asked: the reading of a message (read_turn), the
 * writing of a job (record_request) or a change to a draft (record_revision). An answer with `tool`
 * is sent under that tool's name instead (not_a_job, cannot_revise). With nothing left for a kind
 * it fails, which is what a model that is down looks like.
 */
type Calls = Anthropic.MessageCreateParamsNonStreaming[];
function model(script: { job?: unknown[]; turn?: unknown[]; revise?: unknown[] }): AiClient & { calls: Calls; jobs: Calls; turns: Calls; revisions: Calls } {
  const calls: Calls = [], jobs: Calls = [], turns: Calls = [], revisions: Calls = [];
  return {
    calls, jobs, turns, revisions,
    async create(p) {
      const asked = (p.tools?.[0] as { name?: string } | undefined)?.name ?? "";
      const [queue, log] = asked === "read_turn" ? [script.turn, turns] : asked === "record_revision" ? [script.revise, revisions] : [script.job, jobs];
      calls.push(structuredClone(p));
      log.push(structuredClone(p));
      const a = queue?.shift() as ({ tool?: string } & Record<string, unknown>) | undefined;
      if (!a) throw new Error(`no scripted answer for ${asked}`);
      const { tool: name, ...input } = a;
      return tool(name ?? asked, input);
    },
  };
}
const scripted = (...answers: unknown[]) => model({ job: answers });
const chat = (reply: string) => ({ intent: "chat", reply, change: "", value: "" });
const means = (intent: string, extra: { change?: string; value?: string } = {}) => ({ intent, reply: "", change: "", value: "", ...extra });

suite("WhatsApp", () => {
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let links: typeof import("@/lib/whatsapp/links");
  let flow: typeof import("@/lib/whatsapp/flow");
  let A = "";
  let owner = "";
  let helper = "";
  const PHONE = "+17035550111";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM", "TWILIO_WHATSAPP_FROM", "RESEND_API_KEY", "EMAIL_FROM"]) delete process.env[k];
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    links = await import("@/lib/whatsapp/links");
    flow = await import("@/lib/whatsapp/flow");
  });
  beforeEach(async () => {
    await db`truncate whatsapp_links, whatsapp_threads, whatsapp_inbound, events, documents, customers, usage_events, auth_attempts, sessions, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    const [a] = await db`insert into accounts (name, plan) values ('Pintura Hernández', 'crm') returning id`;
    const [u] = await db`insert into users (email, name, password_hash) values ('jose@example.com', 'José Hernández', 'x') returning id`;
    const [h] = await db`insert into users (email, name, password_hash) values ('luis@example.com', 'Luis', 'x') returning id`;
    await db`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner'), (${a.id}, ${h.id}, 'member')`;
    await db`insert into settings (account_id, business_name, owner_name, lang, onboarded, payment_methods)
      values (${a.id}, 'Pintura Hernández', 'José', 'es', true, ${db.json({ zelle: { enabled: true, handle: "703-555-0199" } })})`;
    await db`insert into customers (account_id, name, phone) values (${a.id}, 'Ana Ruiz', '+17035550123')`;
    A = String(a.id);
    owner = String(u.id);
    helper = String(h.id);
  });
  afterAll(async () => {
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  const linkOwner = async () => {
    const code = await links.startLink(owner, A);
    const r = await links.finishLink(PHONE, code);
    if (!r.ok) throw new Error(r.reason);
    return r.link;
  };

  describe("linking", () => {
    it("links the number the code came from, once", async () => {
      const code = await links.startLink(owner, A);
      expect(await links.linkForPhone(PHONE)).toBeNull();
      const r = await links.finishLink(PHONE, code);
      expect(r).toMatchObject({ ok: true, link: { userId: owner, accountId: A, phone: PHONE, role: "owner" } });
      expect(await links.linkForPhone(PHONE)).toMatchObject({ userId: owner, name: "José Hernández" });
      // The code is used up.
      expect(await links.finishLink("+17035550999", code)).toEqual({ ok: false, reason: "bad_code" });
      const [row] = await db`select code_hash from whatsapp_links where user_id = ${owner}`;
      expect(row.code_hash).toBeNull();
    });

    it("refuses a number already linked to someone else, and an expired code", async () => {
      await linkOwner();
      const code = await links.startLink(helper, A);
      expect(await links.finishLink(PHONE, code)).toEqual({ ok: false, reason: "taken" });
      await db`update whatsapp_links set code_expires_at = now() - interval '1 second' where user_id = ${helper}`;
      expect(await links.finishLink("+17035550222", code)).toEqual({ ok: false, reason: "bad_code" });
    });

    it("forgets a person removed from the business, and unlinks", async () => {
      await linkOwner();
      const code = await links.startLink(helper, A);
      await links.finishLink("+17035550222", code);
      expect((await links.phonesFor(A)).sort()).toEqual([PHONE, "+17035550222"].sort());
      await db`delete from memberships where user_id = ${helper}`;
      expect(await links.linkForPhone("+17035550222")).toBeNull();
      await links.unlink(owner);
      expect(await links.linkForPhone(PHONE)).toBeNull();
    });
  });

  describe("a conversation", () => {
    const base = "https://loro.test";

    it("turns a message into a draft, and Send hands back his own WhatsApp link when Loro can't send", async () => {
      const link = await linkOwner();
      const ai = scripted({ kind: "invoice", customer_name: "Ana Ruiz", items: [{ description: "Pintar la cocina", quantity: 1, unit_price: 2200, price_source: "said" }], notes: "", questions: [] });
      const [r] = await flow.handleMessage(link, "Factura para Ana Ruiz, pintar la cocina 2200", { ai, base, today: "2026-12-18" });
      expect(r.body).toContain("Factura F-0001 — Ana Ruiz");
      expect(r.body).toContain("1. Enviar al cliente");
      expect(r.mediaUrl).toMatch(/^https:\/\/loro\.test\/api\/whatsapp\/pdf\/[\w-]+\.[\w-]+$/);
      const [doc] = await db`select status, customer, total_cents, transcript from documents`;
      expect(doc).toMatchObject({ status: "draft", total_cents: "220000" });
      expect(doc.customer.phone).toBe("+17035550123"); // found in his clients
      const [ev] = await db`select detail from events where kind = 'whatsapp_created'`;
      expect(ev.detail).toBe("José Hernández");
      const [sent] = await flow.handleMessage(link, "1", { ai, base });
      expect(sent.body).toContain("https://wa.me/17035550123?text=");
      expect(decodeURIComponent(sent.body)).toContain("te mando la factura F-0001 de Pintura Hernández");
      // Nothing was sent by Loro, so it's still a draft until he says he sent it.
      const [after] = await db`select status from documents`;
      expect(after.status).toBe("draft");
    });

    it("carries the job address he said into the draft, and never one the model added to", async () => {
      const link = await linkOwner();
      const job = (job_address: string) => ({ kind: "invoice", customer_name: "Ana Ruiz", items: [{ description: "Pintar la cocina", quantity: 1, unit_price: 2200, price_source: "said" }], job_address, notes: "", questions: [] });
      const ai = scripted(job("4500 Georgia Avenue, Silver Spring"), job("4500 Georgia Avenue, Silver Spring, MD 20910"));
      await flow.handleMessage(link, "Factura para Ana Ruiz, pintar la cocina 2200, en la 4500 Georgia Avenue en Silver Spring", { ai, base, today: "2026-12-30" });
      await flow.handleMessage(link, "3", { ai, base });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pintar la cocina 2200, en la 4500 Georgia Avenue en Silver Spring", { ai, base, today: "2026-12-30" });
      const rows = await db`select job_address from documents order by created_at`;
      expect(rows.map((r) => r.job_address)).toEqual(["4500 Georgia Avenue, Silver Spring", ""]);
    });

    it("asks the questions one at a time, then writes it from his answers", async () => {
      const link = await linkOwner();
      const ai = scripted(
        { kind: "invoice", customer_name: "Ana Ruiz", items: [{ description: "Puerta", quantity: 1, unit_price: 900, price_source: "said" }], notes: "",
          questions: [{ question: "¿Cuántas puertas?", options: ["1", "2"] }, { question: "¿De qué tipo?", options: ["Entrada", "Interior"] }] },
        { kind: "invoice", customer_name: "Ana Ruiz", items: [{ description: "Instalación de puerta de entrada", quantity: 1, unit_price: 900, price_source: "said" }], notes: "", questions: [] },
      );
      const [q1] = await flow.handleMessage(link, "Factura para Ana Ruiz, puerta 900", { ai, base });
      expect(q1.body).toContain("(1/2) ¿Cuántas puertas?");
      const [q2] = await flow.handleMessage(link, "1", { ai, base });
      expect(q2.body).toContain("(2/2) ¿De qué tipo?");
      const [draft] = await flow.handleMessage(link, "1", { ai, base });
      expect(draft.body).toContain("Instalación de puerta de entrada");
      expect(JSON.stringify(ai.calls[1].messages)).toContain("Entrada");
    });

    it("never uses a suggested price until he says yes", async () => {
      const link = await linkOwner();
      const ai = scripted({ kind: "estimate", customer_name: "Ana Ruiz", items: [{ description: "Cambio de ventanas", quantity: 1, unit_price: 1450, price_source: "suggested", basis: "típico" }], notes: "", questions: [] });
      const [ask] = await flow.handleMessage(link, "estimado para Ana Ruiz, cambiar ventanas", { ai, base });
      expect(ask.body).toContain("(sugerido)");
      expect((await db`select count(*)::int as n from documents`)[0].n).toBe(0);
      const [draft] = await flow.handleMessage(link, "sí", { ai, base });
      expect(draft.body).toContain("Estimado P-0001");
      const [doc] = await db`select items from documents`;
      expect(doc.items[0]).toMatchObject({ source: "suggested", unitPriceCents: 145000 });
    });

    it("asks who it's for, and for a new client's phone before sending", async () => {
      const link = await linkOwner();
      const ai = scripted({ kind: "invoice", customer_name: "", items: [{ description: "Pintar la sala", quantity: 1, unit_price: 800, price_source: "said" }], notes: "", questions: [] });
      const [who] = await flow.handleMessage(link, "factura pintar la sala 800", { ai, base });
      expect(who.body).toContain("¿Para qué cliente es?");
      const [draft] = await flow.handleMessage(link, "Pedro Gómez", { ai, base });
      expect(draft.body).toContain("Pedro Gómez");
      const [contact] = await flow.handleMessage(link, "enviar", { ai, base });
      expect(contact.body).toContain("¿Cuál es el celular o el correo de Pedro Gómez?");
      const [share] = await flow.handleMessage(link, "es el 301 555 0177", { ai, base });
      expect(share.body).toContain("https://wa.me/13015550177");
      const [c] = await db`select phone from customers where name = 'Pedro Gómez'`;
      expect(c.phone).toBe("+13015550177");
    });

    it("cancels a draft, and a stray '1' with nothing pending does nothing", async () => {
      const link = await linkOwner();
      const ai = scripted({ kind: "invoice", customer_name: "Ana Ruiz", items: [{ description: "Pintar la cocina", quantity: 1, unit_price: 2200, price_source: "said" }], notes: "", questions: [] });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pintar la cocina 2200", { ai, base });
      const [c] = await flow.handleMessage(link, "3", { ai, base });
      expect(c.body).toContain("Cancelada");
      expect((await db`select status from documents`)[0].status).toBe("void");
      const [none] = await flow.handleMessage(link, "1", { ai, base });
      expect(none.body).toContain("No tengo nada pendiente");
      expect(ai.calls.length).toBe(1);
    });

    it("a team member's draft lands in the same business, and the plan's limits apply", async () => {
      const code = await links.startLink(helper, A);
      const r = await links.finishLink("+17035550222", code);
      if (!r.ok) throw new Error(r.reason);
      const ai = scripted({ kind: "invoice", customer_name: "Ana Ruiz", items: [{ description: "Pintar la cocina", quantity: 1, unit_price: 2200, price_source: "said" }], notes: "", questions: [] });
      await flow.handleMessage(r.link, "Factura para Ana Ruiz, pintar la cocina 2200", { ai, base });
      const [d] = await db`select account_id from documents`;
      expect(String(d.account_id)).toBe(A);
      expect((await db`select detail from events where kind = 'whatsapp_created'`)[0].detail).toBe("Luis");
      await db`update accounts set status = 'suspended'`;
      const [blocked] = await flow.handleMessage(r.link, "Factura para Ana Ruiz, otra cosa 100", { ai, base });
      expect(blocked.body.length).toBeGreaterThan(0);
      expect(ai.jobs.length).toBe(1);
    });
  });

  // Whole conversations the way people actually text: thanks, a change of subject, a voice note
  // about a job, "make it shorter", "perfect", and chatting afterwards. The model is scripted; what
  // is tested is what Loro does with each reading.
  describe("talking like a person", () => {
    const base = "https://loro.test";
    const painted = {
      kind: "invoice", customer_name: "Ana Ruiz", notes: "", questions: [],
      items: [{ description: "Pintura interior de sala y retoque de pared", detail: "Se realizó el servicio de pintura interior en la sala, incluyendo preparación y retoque de las áreas afectadas de la pared, seguido de la aplicación profesional de pintura para un acabado uniforme.", quantity: 1, unit_price: 1200, price_source: "said" }],
    };
    const shorter = {
      customer_name: "Ana Ruiz", notes: "", summary: "Listo, la dejé más corta.",
      items: [{ description: "Pintura interior de sala y retoque de pared", detail: "Pintura interior de la sala con retoque de las áreas afectadas de la pared.", quantity: 1, unit_price: 1200, price_source: "kept" }],
    };
    const docs = () => db`select id, status, items, total_cents, customer from documents order by created_at`;

    it("answers a thank-you like a person: no new job, and the draft is still there to send", async () => {
      const link = await linkOwner();
      const ai = model({ job: [painted], turn: [chat("¡De nada, José!")] });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200", { ai, base });
      const [thanks] = await flow.handleMessage(link, "Muchas gracias!", { ai, base });
      expect(thanks.body).toBe("¡De nada, José!");
      expect(thanks.mediaUrl).toBeUndefined();
      // Nothing was read as a job, and nothing was made.
      expect(ai.jobs.length).toBe(1);
      expect((await docs()).length).toBe(1);
      // The reading saw the conversation and the draft on the table.
      const seen = String(ai.turns[0].messages[0].content);
      expect(seen).toContain("Owner: Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200");
      expect(seen).toContain("invoice F-0001 for Ana Ruiz — draft, not sent");
      expect(seen).toContain("<message>\nMuchas gracias!\n</message>");
      // And "1" still sends that draft.
      const [sent] = await flow.handleMessage(link, "1", { ai, base });
      expect(sent.body).toContain("https://wa.me/17035550123?text=");
    });

    it("chats when he changes the subject, without steering him into a job", async () => {
      const link = await linkOwner();
      const ai = model({ turn: [chat("Jaja, aquí el que no trabaja no come. ¿Mucho calor por allá?"), chat("Uy, cuídate ese sol.")] });
      const [a] = await flow.handleMessage(link, "Loro, tú no descansas nunca verdad jaja", { ai, base });
      expect(a.body).toContain("Jaja");
      const [b] = await flow.handleMessage(link, "Sí hermano, un calorón", { ai, base });
      expect(b.body).toBe("Uy, cuídate ese sol.");
      expect(ai.jobs.length).toBe(0);
      expect((await docs()).length).toBe(0);
      // The second reading had the first exchange in view.
      expect(String(ai.turns[1].messages[0].content)).toContain("Loro: Jaja, aquí el que no trabaja no come. ¿Mucho calor por allá?");
    });

    it("turns a voice note about painting into professional wording, then asks only who and how much", async () => {
      const link = await linkOwner();
      const noPrice = { ...painted, customer_name: "", items: [{ ...painted.items[0], unit_price: 900, price_source: "suggested", basis: "típico" }] };
      const ai = model({ job: [noPrice, painted], turn: [means("job"), means("answer", { value: "Ana Ruiz, 1200" })] });
      const [wording] = await flow.handleMessage(link, "pinté la sala y arreglé unos huecos en la pared", { ai, base, voice: true });
      // He sees how it reads at once: the title, the professional sentences, and no made-up price.
      expect(wording.body).toContain("*Pintura interior de sala y retoque de pared*");
      expect(wording.body).toContain("seguido de la aplicación profesional de pintura");
      expect(wording.body).not.toContain("$900");
      expect(wording.body).toContain("¿Para qué cliente es? ¿Y cuánto le cobras?");
      expect(String(ai.turns[0].messages[0].content)).toContain('<message by="voice note">');
      // In a chat the job is read asking only what it can't go without.
      expect(String(ai.jobs[0].system)).toContain("ask ONLY what you can't write the line without");
      expect((await docs()).length).toBe(0);
      const [draft] = await flow.handleMessage(link, "es para Ana Ruiz, 1200", { ai, base });
      expect(draft.body).toContain("Factura F-0001 — Ana Ruiz");
      expect(draft.body).toContain("*Pintura interior de sala y retoque de pared*");
      expect(draft.body).toContain("*Total: $1,200.00*");
      expect(draft.mediaUrl).toMatch(/\/api\/whatsapp\/pdf\//);
      // His answer went to the second reading as something he said.
      expect(String(ai.jobs[1].messages[0].content)).toContain("es para Ana Ruiz, 1200");
      const [doc] = await docs();
      expect(doc.items[0]).toMatchObject({ description: "Pintura interior de sala y retoque de pared", unitPriceCents: 120000, source: "said" });
      expect(doc.items[0].detail).toContain("preparación y retoque");
    });

    it("makes it shorter when he asks, keeps the price, and doesn't start over", async () => {
      const link = await linkOwner();
      const ai = model({ job: [painted], turn: [means("revise", { change: "Hacer la descripción más corta" })], revise: [shorter] });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200", { ai, base });
      const [r] = await flow.handleMessage(link, "hazla más corta", { ai, base });
      expect(r.body).toContain("Listo, la dejé más corta.");
      expect(r.body).toContain("Pintura interior de la sala con retoque de las áreas afectadas de la pared.");
      expect(r.body).toContain("*Total: $1,200.00*");
      // No menu again, no second document, no new reading of a job.
      expect(r.body).not.toContain("1. Enviar al cliente");
      expect(ai.jobs.length).toBe(1);
      const all = await docs();
      expect(all.length).toBe(1);
      expect(all[0]).toMatchObject({ status: "draft", total_cents: "120000" });
      expect(all[0].items[0]).toMatchObject({ detail: "Pintura interior de la sala con retoque de las áreas afectadas de la pared.", unitPriceCents: 120000, source: "said" });
      // The reviser saw the draft, his own words for it and the change.
      const asked = String(ai.revisions[0].messages[0].content);
      expect(asked).toContain("<request>\nHacer la descripción más corta\n</request>");
      expect(asked).toContain("Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200");
      // The draft is still the one on the table: "1" sends it.
      const [sent] = await flow.handleMessage(link, "1", { ai, base });
      expect(sent.body).toContain("https://wa.me/17035550123");
    });

    it("leaves the console a record of each model call, the draft it became and that he wrote", async () => {
      const link = await linkOwner();
      const ai = model({ job: [painted], turn: [means("revise", { change: "Hacer la descripción más corta" })], revise: [shorter] });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200", { ai, base });
      await flow.handleMessage(link, "hazla más corta", { ai, base, voice: true });
      const [doc] = await docs();
      const calls = await db`select task, surface, model, user_id, result, attempts, input_tokens, output_tokens, transcript, document_id, output from ai_events order by id`;
      expect(calls.map((c) => [c.task, c.surface, c.model, c.result, c.attempts, c.input_tokens, c.output_tokens, c.user_id, c.document_id])).toEqual([
        // The draft, linked to the document it was saved as; the quick reading of "hazla más corta"; the change itself.
        ["parse", "whatsapp", "claude-sonnet-5-5", "ok", 1, 10, 5, owner, doc.id],
        ["whatsapp_reading", "whatsapp", "claude-haiku-5-5", "ok", 1, 10, 5, owner, null],
        ["revise", "whatsapp", "claude-sonnet-5-5", "ok", 1, 10, 5, owner, doc.id],
      ]);
      expect(calls[0].transcript).toBe("Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200");
      expect(calls[0].output).toMatchObject({ kind: "invoice", customerName: "Ana Ruiz", questions: 0, items: [{ description: "Pintura interior de sala y retoque de pared", unitPriceCents: 120000, source: "said" }] });
      // A reading keeps no words of his; a change keeps what he asked for and the lines as rewritten.
      expect(calls[1].transcript).toBeNull();
      expect(calls[2].transcript).toBe("Hacer la descripción más corta");
      expect(calls[2].output.items[0].detail).toBe("Pintura interior de la sala con retoque de las áreas afectadas de la pared.");
      // He wrote twice (once by voice note), and the document's history says it was made on WhatsApp, by him.
      const acts = await db`select kind, platform, detail, user_id from activity_events order by id`;
      expect(acts.map((a) => [a.kind, a.platform, a.detail, a.user_id])).toEqual([["whatsapp_message", "whatsapp", "text", owner], ["whatsapp_message", "whatsapp", "voice", owner]]);
      const [made] = await db`select platform, user_id from events where document_id = ${doc.id} and kind = 'created'`;
      expect(made).toMatchObject({ platform: "whatsapp", user_id: owner });
    });

    it("changes the job address only when he gives one, and leaves it alone when he asks for something else", async () => {
      const link = await linkOwner();
      const at = "4500 Georgia Avenue";
      const ai = model({
        job: [{ ...painted, job_address: at }],
        turn: [means("revise", { change: "Hacer la descripción más corta" }), means("revise", { change: "cambia la dirección a 12 Oak Street, Rockville" })],
        // "Shorter" comes back with the address untouched. The address change is first completed with
        // a state and zip code he never said, which is sent back, and then written as he gave it.
        revise: [{ ...shorter, job_address: at }, { ...shorter, job_address: "12 Oak Street, Rockville, MD 20850", summary: "Listo, cambié la dirección." }, { ...shorter, job_address: "12 Oak Street, Rockville", summary: "Listo, cambié la dirección." }],
      });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200, en la 4500 Georgia Avenue", { ai, base });
      const address = async () => (await db`select job_address from documents`)[0].job_address;
      expect(await address()).toBe(at);
      await flow.handleMessage(link, "hazla más corta", { ai, base });
      expect(await address()).toBe(at);
      // The reviser was shown the address the draft has.
      expect(String(ai.revisions[0].messages[0].content)).toContain(`job_address: "${at}"`);
      const [r] = await flow.handleMessage(link, "cambia la dirección a 12 Oak Street, Rockville", { ai, base });
      expect(r.body).toContain("Listo, cambié la dirección.");
      expect(await address()).toBe("12 Oak Street, Rockville");
      expect(ai.revisions).toHaveLength(3);
      // Everything else on the draft is as it was.
      const [doc] = await docs();
      expect(doc).toMatchObject({ status: "draft", total_cents: "120000" });
    });

    it("changes a price only to what he said, and asks when a new line has no price", async () => {
      const link = await linkOwner();
      const cheaper = { ...shorter, summary: "Listo, quedó en $1,000.", items: [{ ...shorter.items[0], unit_price: 1000, price_source: "said" }] };
      const invented = { ...shorter, items: [{ ...shorter.items[0], unit_price: 1500, price_source: "said" }] };
      const cleanup = { ...shorter, items: [{ ...shorter.items[0], unit_price: 1000 }, { description: "Limpieza final", detail: "", quantity: 1, unit_price: 0, price_source: "missing" }] };
      const ai = model({
        job: [painted],
        turn: [means("revise", { change: "Cambiar el precio a 1000" }), means("revise", { change: "Hacerla más profesional" }), means("revise", { change: "Agregar la limpieza" })],
        revise: [cheaper, invented, structuredClone(invented), cleanup],
      });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200", { ai, base });
      const [ok] = await flow.handleMessage(link, "mejor ponle 1000", { ai, base });
      expect(ok.body).toContain("*Total: $1,000.00*");
      // A model that moves the price on its own is refused twice, and the draft is left alone.
      const [no] = await flow.handleMessage(link, "hazla más profesional", { ai, base });
      expect(no.body).toContain("Ese cambio no lo pude hacer desde aquí");
      expect(no.body).toContain("https://loro.test/documents/");
      expect((await docs())[0]).toMatchObject({ total_cents: "100000" });
      const [ask] = await flow.handleMessage(link, "agrégale la limpieza", { ai, base });
      expect(ask.body).toBe("Para agregar «Limpieza final» me falta el precio. ¿Cuánto le pongo?");
      expect((await docs())[0].items.length).toBe(1);
    });

    it("takes 'perfecto, gracias' as approval, not as Send, and sends only on his word", async () => {
      const link = await linkOwner();
      const ai = model({
        job: [painted],
        turn: [chat("¡Qué bueno! Queda guardada como borrador; cuando quieras se la mando a Ana."), means("send"), means("send")],
      });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200", { ai, base });
      const [ack] = await flow.handleMessage(link, "perfecto, gracias", { ai, base });
      expect(ack.body).toContain("Queda guardada como borrador");
      expect((await docs())[0].status).toBe("draft");
      expect((await db`select count(*)::int as n from events where kind = 'sent'`)[0].n).toBe(0);
      // The reading says "send" but he never said so: Loro asks before anything reaches his client.
      const [sure] = await flow.handleMessage(link, "dale pues, ya está", { ai, base });
      expect(sure.body).toBe("¿Se la envío a Ana Ruiz ahora? Responde *sí* y la mando.");
      const [sent] = await flow.handleMessage(link, "sí", { ai, base });
      expect(sent.body).toContain("https://wa.me/17035550123");
      // With his own word for it, no question.
      await db`update whatsapp_threads set state = state || '{"step":"decide"}'::jsonb || jsonb_build_object('docId', (select id from documents limit 1))`;
      const [direct] = await flow.handleMessage(link, "mándasela a Ana", { ai, base });
      expect(direct.body).toContain("https://wa.me/17035550123");
    });

    it("keeps talking after the job is done, and a comment doesn't lose a question that is open", async () => {
      const link = await linkOwner();
      const noClient = { ...painted, customer_name: "" };
      const ai = model({
        job: [noClient],
        turn: [chat("Jaja, de nada. ¿Y para qué cliente es?"), means("answer", { value: "Ana Ruiz" }), chat("¡Bien! Cansado pero contento, como tú después de pintar."), chat("Ahí te miro la próxima.")],
      });
      await flow.handleMessage(link, "factura pinté la sala y arreglé la pared 1200", { ai, base });
      // He was asked who it's for and says something else: Loro answers, and the question stays open.
      const [aside] = await flow.handleMessage(link, "jaja qué rápido eres", { ai, base });
      expect(aside.body).toContain("¿Y para qué cliente es?");
      expect((await docs()).length).toBe(0);
      const [draft] = await flow.handleMessage(link, "para Ana Ruiz", { ai, base });
      expect(draft.body).toContain("Factura F-0001 — Ana Ruiz");
      await flow.handleMessage(link, "1", { ai, base });
      // The work is done; the conversation goes on, and nothing new is made.
      const [a] = await flow.handleMessage(link, "¿y tú cómo estás, Loro?", { ai, base });
      expect(a.body).toContain("Cansado pero contento");
      const [b] = await flow.handleMessage(link, "jaja nos vemos", { ai, base });
      expect(b.body).toBe("Ahí te miro la próxima.");
      expect(ai.jobs.length).toBe(1);
      expect((await docs()).length).toBe(1);
    });

    it("doesn't invent an invoice when the writer itself says the words aren't a job", async () => {
      const link = await linkOwner();
      const ai = model({ job: [{ tool: "not_a_job", reply: "Claro, aquí estoy. Cuéntame cuando tengas un trabajo." }], turn: [means("job")] });
      const [r] = await flow.handleMessage(link, "oye una pregunta rápida", { ai, base });
      expect(r.body).toBe("Claro, aquí estoy. Cuéntame cuando tengas un trabajo.");
      expect((await docs()).length).toBe(0);
    });

    it("won't change a document that already went to the client", async () => {
      const link = await linkOwner();
      const ai = model({ job: [painted], turn: [means("revise", { change: "Hacerla más corta" })] });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200", { ai, base });
      await db`update documents set status = 'sent'`;
      const [r] = await flow.handleMessage(link, "hazla más corta", { ai, base });
      expect(r.body).toContain("La factura F-0001 ya se envió");
      expect(ai.revisions.length).toBe(0);
    });

    it("stays polite and careful when the reading can't be had", async () => {
      const link = await linkOwner();
      const ai = model({ job: [painted] });
      const [thanks] = await flow.handleMessage(link, "gracias", { ai, base });
      expect(thanks.body).toBe("¡De nada!");
      const [short] = await flow.handleMessage(link, "ok dale", { ai, base });
      expect(short.body).toBe("👍");
      expect(ai.jobs.length).toBe(0);
      // A real sentence is still work.
      const [draft] = await flow.handleMessage(link, "pinté la sala de Ana Ruiz y arreglé la pared, son 1200", { ai, base });
      expect(draft.body).toContain("Factura F-0001 — Ana Ruiz");
    });

    it("a stray 'sí' or a failed reading never loses the draft he has open", async () => {
      const link = await linkOwner();
      // The reading calls "sí" an answer though nothing was asked; then it says "job" for two words the writer can't read.
      const ai = model({ job: [painted, {}, {}], turn: [means("answer", { value: "sí" }), means("job")] });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200", { ai, base });
      const [a] = await flow.handleMessage(link, "sí", { ai, base });
      expect(a.body).toBe("👍");
      const [b] = await flow.handleMessage(link, "eso mismo", { ai, base });
      expect(b.body).toContain("No te entendí bien");
      // The draft is still there, and "1" still sends it.
      expect((await docs()).length).toBe(1);
      const [sent] = await flow.handleMessage(link, "1", { ai, base });
      expect(sent.body).toContain("https://wa.me/17035550123");
    });

    it("doesn't send an older draft while a new job is still being asked about", async () => {
      const link = await linkOwner();
      const ai = model({ job: [painted, { ...painted, customer_name: "" }], turn: [means("job"), means("send")] });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200", { ai, base });
      const [who] = await flow.handleMessage(link, "también pinté el cuarto de otra clienta, 600", { ai, base });
      expect(who.body).toContain("¿Para qué cliente es?");
      const [r] = await flow.handleMessage(link, "mándala", { ai, base });
      expect(r.body).toBe("No tengo nada pendiente por enviar.");
      expect((await db`select count(*)::int as n from events where kind = 'sent'`)[0].n).toBe(0);
    });

    it("says so, instead of going quiet, when the model is down in the middle of a job", async () => {
      const link = await linkOwner();
      const ai = model({ turn: [means("job")] });
      const [r] = await flow.handleMessage(link, "pinté la sala de Ana Ruiz, son 1200", { ai, base });
      expect(r.body).toBe("Se me cruzaron los cables un momento. Mándamelo otra vez en un ratito, por favor.");
      // The message is still remembered, so the next reading has it.
      const [row] = await db`select state from whatsapp_threads`;
      expect(row.state.log.map((t: { who: string }) => t.who)).toEqual(["owner", "loro"]);
    });

    it("picks up a conversation saved before Loro kept the draft on the table", async () => {
      const link = await linkOwner();
      const ai = model({ job: [painted], turn: [means("revise", { change: "Hacerla más corta" })], revise: [shorter] });
      await flow.handleMessage(link, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, 1200", { ai, base });
      await db`update whatsapp_threads set state = jsonb_build_object('step', 'decide', 'docId', (select id from documents limit 1))`;
      const [r] = await flow.handleMessage(link, "hazla más corta", { ai, base });
      expect(r.body).toContain("Listo, la dejé más corta.");
    });
  });
});
