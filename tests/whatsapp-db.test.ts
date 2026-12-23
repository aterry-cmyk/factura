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

const tool = (input: unknown): Anthropic.Message =>
  ({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "tool_use", stop_sequence: null,
     usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "tool_use", id: "t", name: "record_request", input }] }) as unknown as Anthropic.Message;
function scripted(...answers: unknown[]): AiClient & { calls: Anthropic.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return { calls, async create(p) { calls.push(structuredClone(p)); const a = answers.shift(); if (!a) throw new Error("no more"); return tool(a); } };
}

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
      expect(ai.calls.length).toBe(1);
    });
  });
});
