import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

// Against a real Postgres (TEST_DATABASE_URL; wiped): editing a document that was already sent, the
// client's contact, sending later, and Loro's automatic follow-ups.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("edit, contact, send later, follow-ups", () => {
  let store: typeof import("@/lib/store");
  let deliverMod: typeof import("@/lib/deliver");
  let reminders: typeof import("@/lib/reminders");
  const admin = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let A = "";

  beforeAll(async () => {
    // The documents here are dated October 2026: follow-ups count as live since before then.
    process.env.FOLLOW_UPS_SINCE = "2026-01-01";
    process.env.DATABASE_URL = url;
    await admin.unsafe(readFileSync("db/schema.sql", "utf8"));
    store = await import("@/lib/store");
    deliverMod = await import("@/lib/deliver");
    reminders = await import("@/lib/reminders");
  });
  beforeEach(async () => {
    await admin`truncate events, documents, customers, usage_events, sessions, auth_tokens, auth_attempts, memberships, users, accounts restart identity cascade`;
    await admin`delete from settings`;
    const [a] = await admin`insert into accounts (name) values ('Pintura Hernández') returning id`;
    await admin`insert into settings (account_id, business_name, reminder_days) values (${a.id}, 'Pintura Hernández', 3)`;
    A = String(a.id);
    vi.unstubAllGlobals();
    for (const k of ["RESEND_API_KEY", "EMAIL_FROM", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"]) delete process.env[k];
  });
  afterAll(async () => {
    await admin.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  const draft = (over: Record<string, unknown> = {}) => ({
    kind: "invoice" as const,
    lang: "es" as const,
    customer: { name: "María López", company: "", email: "", phone: "+17035550123" },
    business: { name: "Pintura Hernández", ownerName: "José", address: "", phone: "+13015550199", email: "jose@example.com", website: "" },
    items: [{ description: "Pintar cocina", quantity: 1, unitPriceCents: 135000, source: "said" as const }],
    state: "MD",
    taxRate: 0,
    dueDays: 15,
    reminderDays: 7,
    lateFee: { type: "none" as const },
    paymentMethods: { zelle: { enabled: true, handle: "3015550199" } },
    notes: "",
    transcript: "",
    ...over,
  });

  /** Texts go to a stand-in Twilio; what each one said is kept. */
  function texting(): string[] {
    Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "tok", TWILIO_FROM: "+15555550123" });
    const bodies: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      bodies.push(String(new URLSearchParams(String(init.body)).get("Body")));
      return new Response(JSON.stringify({ sid: "SM1" }), { status: 201 });
    }));
    return bodies;
  }

  /** As if it had been sent on that day. */
  async function sentOn(id: string, day: string) {
    await admin`update documents set status = 'sent', sent_at = ${`${day}T15:00:00Z`} where id = ${id}`;
  }

  it("a sent invoice can be edited: same number, link and date; new totals; closed once paid", async () => {
    const d = await store.createDocument(A, draft(), { today: "2026-10-01" });
    await store.markSent(d.id);
    const changed = draft({ items: [{ description: "Pintar cocina y sala", quantity: 1, unitPriceCents: 200000, source: "typed" }], dueDays: 30 });
    expect(await store.updateDocument(A, d.id, changed, "2026-10-09")).toBe(true);
    const after = (await store.getDocument(A, d.id))!;
    expect(after).toMatchObject({ number: "F-0001", status: "sent", publicToken: d.publicToken, issueDate: "2026-10-01", dueDate: "2026-10-31", totalCents: 200000 });
    expect((await store.listEvents(d.id)).map((e) => e.kind)).toContain("edited");
    // A draft takes the day it's edited as its date.
    const dr = await store.createDocument(A, draft(), { today: "2026-10-01" });
    await store.updateDocument(A, dr.id, draft(), "2026-10-09");
    expect((await store.getDocument(A, dr.id))!).toMatchObject({ issueDate: "2026-10-09", dueDate: "2026-10-24" });
    // Paid, void and accepted are closed; another business's document is never touched.
    await store.setStatus(A, d.id, "paid");
    expect(await store.updateDocument(A, d.id, draft(), "2026-10-10")).toBe(false);
    const [b] = await admin`insert into accounts (name) values ('Otra') returning id`;
    await admin`insert into settings (account_id, business_name) values (${b.id}, 'Otra')`;
    expect(await store.updateDocument(String(b.id), dr.id, changed, "2026-10-10")).toBe(false);
    expect((await store.getDocument(A, dr.id))!.totalCents).toBe(135000);
  });

  it("the client's phone and email go on the document and on the saved client", async () => {
    const d = await store.createDocument(A, draft({ customer: { name: "Pedro Ruiz", company: "", email: "", phone: "" } }), { today: "2026-10-01" });
    expect(await store.setCustomerContact(A, d.id, { phone: "+17035550188" })).toEqual({ name: "Pedro Ruiz", company: "", email: "", phone: "+17035550188" });
    // A field left out isn't touched; "" clears it.
    expect(await store.setCustomerContact(A, d.id, { email: "pedro@example.com" })).toMatchObject({ email: "pedro@example.com", phone: "+17035550188" });
    const [c] = await admin`select email, phone from customers where account_id = ${A} and name = 'Pedro Ruiz'`;
    expect(c).toMatchObject({ email: "pedro@example.com", phone: "+17035550188" });
    // The next document for the same person already has them.
    const next = await store.createDocument(A, draft({ customer: { name: "Pedro Ruiz", company: "", email: "", phone: "" } }), { today: "2026-10-02" });
    const [saved] = await store.findCustomers(A, "pedro");
    expect(saved).toMatchObject({ email: "pedro@example.com", phone: "+17035550188" });
    expect(next.customer.name).toBe("Pedro Ruiz");
    expect(await store.setCustomerContact(A, d.id, { phone: "" })).toMatchObject({ phone: "", email: "pedro@example.com" });
    // Never a void document, never another business's.
    await store.setStatus(A, d.id, "void");
    expect(await store.setCustomerContact(A, d.id, { phone: "+17035550100" })).toBeNull();
  });

  it("a scheduled document is taken once when its time comes, and paying or voiding cancels it", async () => {
    const d = await store.createDocument(A, draft(), { today: "2026-10-01" });
    const soon = new Date(Date.now() + 3_600_000);
    await store.setSchedule(A, d.id, soon, "sms");
    expect((await store.getDocument(A, d.id))!).toMatchObject({ scheduledSendAt: soon.toISOString(), scheduledChannel: "sms" });
    // Not yet.
    expect(await store.takeScheduled()).toEqual([]);
    await admin`update documents set scheduled_send_at = now() - interval '1 minute' where id = ${d.id}`;
    const taken = await store.takeScheduled();
    expect(taken.map((t) => [t.doc.number, t.channel])).toEqual([["F-0001", "sms"]]);
    // Taken means cleared: a second run finds nothing.
    expect(await store.takeScheduled()).toEqual([]);
    expect((await store.getDocument(A, d.id))!).toMatchObject({ scheduledSendAt: null, scheduledChannel: null });

    // Sent by the job like Enviar does: a draft becomes sent, and the history says how.
    const bodies = texting();
    expect(await deliverMod.deliver(taken[0].doc, "sms", "https://x.test", { scheduled: true })).toEqual({ ok: true });
    expect(bodies[0]).toContain("le envió la factura F-0001");
    expect((await store.getDocument(A, d.id))!.status).toBe("sent");
    expect((await store.listEvents(d.id))[0]).toMatchObject({ kind: "sent_scheduled", detail: "sms:+17035550123" });

    for (const status of ["paid", "void"] as const) {
      const x = await store.createDocument(A, draft(), { today: "2026-10-01" });
      await store.markSent(x.id);
      await store.setSchedule(A, x.id, soon, "sms");
      await store.setStatus(A, x.id, status);
      expect((await store.getDocument(A, x.id))!.scheduledSendAt).toBeNull();
      // And a closed document can't be scheduled at all.
      await store.setSchedule(A, x.id, soon, "sms");
      expect((await store.getDocument(A, x.id))!.scheduledSendAt).toBeNull();
    }
    const y = await store.createDocument(A, draft(), { today: "2026-10-01" });
    await store.setSchedule(A, y.id, soon, "email");
    await store.clearSchedule(A, y.id);
    expect((await store.getDocument(A, y.id))!.scheduledChannel).toBeNull();
  });

  it("a follow-up says why, carries the link, counts toward the limit and is never sent twice", async () => {
    const bodies = texting();
    const d = await store.createDocument(A, draft(), { today: "2026-10-01" });
    await sentOn(d.id, "2026-10-01");
    const doc = (await store.getDocument(A, d.id))!;
    expect(reminders.followUpDue(doc, "2026-10-03")).toBe("unopened");
    expect(await deliverMod.deliver(doc, "sms", "https://x.test", { followUp: "unopened", today: "2026-10-03" })).toEqual({ ok: true });
    expect(bodies[0]).toBe(`Hola María: aquí está la factura F-0001 de Pintura Hernández por $1,350.00. https://x.test/i/${doc.publicToken}`);
    const after = (await store.getDocument(A, d.id))!;
    expect(after.reminderCount).toBe(1);
    expect(after.followUpsSent).toEqual([{ kind: "unopened", on: "2026-10-03" }]);
    expect(after.status).toBe("sent");
    expect((await store.listEvents(d.id))[0]).toMatchObject({ kind: "follow_up", detail: "unopened:sms:+17035550123" });
    expect(reminders.followUpDue(after, "2026-10-04")).toBeNull();

    expect(await deliverMod.deliver(after, "sms", "https://x.test", { followUp: "due_soon", today: "2026-10-15" })).toEqual({ ok: true });
    expect(bodies[1]).toContain("Hola María: la factura F-0001 de Pintura Hernández por $1,350.00 vence mañana.");
    expect((await store.getDocument(A, d.id))!.followUpsSent.map((f) => f.kind)).toEqual(["unopened", "due_soon"]);
  });

  it("the job writes about one document per client, skips who already heard today, and respects the switch", async () => {
    // María has two overdue invoices and an unopened one; Pedro has one unopened.
    const mk = async (customer: Record<string, string>, today: string, dueDays: number) => {
      const x = await store.createDocument(A, draft({ customer: { company: "", email: "", ...customer }, dueDays }), { today });
      await sentOn(x.id, today);
      return x;
    };
    const maria = { name: "María López", phone: "+17035550123" };
    const m1 = await mk(maria, "2026-10-01", 2); // due Oct 3
    const m2 = await mk(maria, "2026-10-02", 5); // due Oct 7
    await mk(maria, "2026-10-12", 30);
    const p1 = await mk({ name: "Pedro Ruiz", phone: "+17035550188" }, "2026-10-12", 30);

    const run = async (today: string) =>
      reminders.pickFollowUps(await store.followUpCandidates(), today, await store.clientsHeardToday(today)).map((p) => `${p.doc.number}:${p.kind}`).sort();

    // The history's clock is the database's own (now), so "today" in these runs is the real day.
    const today = new Date().toISOString().slice(0, 10);
    void today;
    expect(await run("2026-10-14")).toEqual([`${m1.number}:overdue`, `${p1.number}:unopened`]);

    // The switch off for the most overdue one: the next one for María is written about instead.
    expect((await store.setFollowUps(A, m1.id, false))!.followUpsOn).toBe(false);
    expect(await run("2026-10-14")).toEqual([`${m2.number}:overdue`, `${p1.number}:unopened`]);

    // Paid: it stops by itself.
    await store.setStatus(A, m2.id, "paid");
    expect(await run("2026-10-14")).toEqual([`${p1.number}:unopened`, "F-0003:unopened"].sort());

    // A suspended business sends nothing.
    await admin`update accounts set status = 'suspended' where id = ${A}`;
    expect(await run("2026-10-14")).toEqual([]);
    await admin`update accounts set status = 'active' where id = ${A}`;

    // A client who already got a message today (the history says so) isn't written to again.
    const now = new Date().toISOString().slice(0, 10);
    await store.recordEvent(p1.id, "follow_up", "unopened:sms:+17035550188");
    const heard = await store.clientsHeardToday(now);
    expect(heard.size).toBe(1);
    expect(reminders.pickFollowUps(await store.followUpCandidates(), "2026-10-14", heard).map((p) => p.doc.number)).toEqual(["F-0003"]);
    // A failed attempt doesn't count as having heard.
    await store.recordEvent(m1.id, "follow_up_failed", "Twilio 500");
    expect((await store.clientsHeardToday(now)).size).toBe(1);
  });

  it("turning follow-ups on for an invoice set to 'never remind' gives it the business's interval", async () => {
    const d = await store.createDocument(A, draft({ reminderDays: 0 }), { today: "2026-10-01" });
    await store.markSent(d.id);
    expect(reminders.followUpsOn((await store.getDocument(A, d.id))!)).toBe(false);
    const on = (await store.setFollowUps(A, d.id, true))!;
    expect(on.reminderDays).toBe(3);
    expect(reminders.followUpsOn(on)).toBe(true);
    // Off again leaves the interval alone, and an estimate never needs one.
    expect((await store.setFollowUps(A, d.id, false))!.reminderDays).toBe(3);
    const e = await store.createDocument(A, draft({ kind: "estimate", reminderDays: 0 }), { today: "2026-10-01" });
    expect((await store.setFollowUps(A, e.id, true))!.reminderDays).toBe(0);
    expect(await store.setFollowUps("00000000-0000-0000-0000-000000000000", d.id, true)).toBeNull();
  });
});
