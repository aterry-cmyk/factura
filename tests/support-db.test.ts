import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";

// Support tickets against a real Postgres (TEST_DATABASE_URL; wiped).
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("support tickets", () => {
  let support: typeof import("@/lib/support");
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    support = await import("@/lib/support");
  });
  beforeEach(async () => {
    await db`truncate events, documents, customers, usage_events, sessions, auth_tokens, auth_attempts, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    await db`alter sequence support_tickets_seq_seq restart with 1`;
  });
  afterAll(async () => {
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  async function person(business: string, name: string, email: string | null, admin = false) {
    const [a] = await db`insert into accounts (name) values (${business}) returning id`;
    await db`insert into settings (account_id, business_name, lang) values (${a.id}, ${business}, 'es')`;
    const [u] = await db`insert into users (email, name, password_hash, is_admin, phone) values (${email}, ${name}, 'x', ${admin}, '+13015550100') returning id`;
    await db`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
    return { userId: String(u.id), accountId: String(a.id) };
  }
  const ticket = (message: string, over: Partial<import("@/lib/support").TicketInput> = {}) => ({ message, topic: "problem" as const, screen: "", appVersion: "", device: "", ...over });

  it("saves a ticket with who sent it and from where, numbered for everyone", async () => {
    const jose = await person("Pintura Hernández", "José Hernández", "jose@example.com");
    const ana = await person("Ana Remodeling", "Ana Ruiz", null);
    const a = await support.createTicket(jose, ticket("No me deja enviar la factura.", { screen: "Factura F-0003", appVersion: "1.2 (40)", device: "iPhone 15" }), "ios");
    const b = await support.createTicket(ana, ticket("¿Cómo cambio mi logo?", { topic: "question" }), "android");
    expect(a).toMatchObject({ ok: true, number: "S-0001" });
    expect(b).toMatchObject({ ok: true, number: "S-0002" });

    const all = await support.listTickets();
    expect(all.map((t) => [t.number, t.business, t.person, t.email, t.platform, t.appVersion, t.screen, t.device, t.topic, t.status])).toEqual([
      ["S-0002", "Ana Remodeling", "Ana Ruiz", "", "android", "", "", "", "question", "open"],
      ["S-0001", "Pintura Hernández", "José Hernández", "jose@example.com", "ios", "1.2 (40)", "Factura F-0003", "iPhone 15", "problem", "open"],
    ]);
    expect(await support.ticketCounts()).toEqual({ open: 2, answered: 0, closed: 0 });
    expect((await support.listTickets({ accountId: ana.accountId })).map((t) => t.number)).toEqual(["S-0002"]);
  });

  it("shows a person only their own tickets, newest first, thirty at most", async () => {
    const jose = await person("Pintura Hernández", "José", "jose@example.com");
    const ana = await person("Ana Remodeling", "Ana", "ana@example.com");
    await support.createTicket(ana, ticket("Mensaje de Ana"), "web");
    for (let i = 1; i <= 32; i++)
      await db`insert into support_tickets (account_id, user_id, message, created_at) values (${jose.accountId}, ${jose.userId}, ${`Mensaje número ${i}`}, now() - ${`${40 - i} days`}::interval)`;
    const mine = await support.myTickets(jose);
    expect(mine).toHaveLength(30);
    expect(mine[0].message).toBe("Mensaje número 32");
    expect(mine[29].message).toBe("Mensaje número 3");
    expect(mine[0]).toEqual({ id: expect.any(String), number: expect.stringMatching(/^S-\d{4}$/), topic: "problem", message: "Mensaje número 32", status: "open", reply: "", createdAt: expect.any(String), answeredAt: null });
    expect((await support.myTickets(ana)).map((t) => t.message)).toEqual(["Mensaje de Ana"]);
  });

  it("lets one person send ten in a day and refuses the eleventh, without stopping anyone else", async () => {
    const jose = await person("Pintura Hernández", "José", "jose@example.com");
    const ana = await person("Ana Remodeling", "Ana", "ana@example.com");
    // Two from yesterday don't count toward today.
    await db`insert into support_tickets (account_id, user_id, message, created_at) values (${jose.accountId}, ${jose.userId}, 'de ayer uno', now() - interval '25 hours'), (${jose.accountId}, ${jose.userId}, 'de ayer dos', now() - interval '30 hours')`;
    for (let i = 0; i < support.TICKETS_PER_DAY; i++) expect((await support.createTicket(jose, ticket(`Mensaje ${i} de hoy`), "web")).ok).toBe(true);
    expect(await support.createTicket(jose, ticket("Uno más de la cuenta"), "web")).toEqual({ ok: false, error: "too_many" });
    expect((await db`select count(*)::int as n from support_tickets where user_id = ${jose.userId}`)[0].n).toBe(12);
    expect((await support.createTicket(ana, ticket("Yo sí puedo"), "web")).ok).toBe(true);
  });

  it("stores the team's answer, marks it answered, and can close or reopen without answering again", async () => {
    const jose = await person("Pintura Hernández", "José", "jose@example.com");
    const admin = await person("Loro", "Alma Admin", "alma@example.com", true);
    const made = await support.createTicket(jose, ticket("No me llega el código."), "ios");
    if (!made.ok) throw new Error("ticket");

    const answered = await support.answerTicket(made.id, { reply: "Ya lo arreglamos. Pide otro código.", status: null }, admin.userId);
    expect(answered).toMatchObject({ ok: true, answered: true, ticket: { status: "answered", reply: "Ya lo arreglamos. Pide otro código." } });
    const [row] = await db`select status, reply, answered_by, answered_at is not null as stamped from support_tickets where id = ${made.id}`;
    expect(row).toMatchObject({ status: "answered", reply: "Ya lo arreglamos. Pide otro código.", answered_by: admin.userId, stamped: true });
    // He sees the answer under his message.
    expect((await support.myTickets(jose))[0]).toMatchObject({ status: "answered", reply: "Ya lo arreglamos. Pide otro código.", answeredAt: expect.any(String) });

    const closed = await support.answerTicket(made.id, { reply: null, status: "closed" }, admin.userId);
    expect(closed).toMatchObject({ ok: true, answered: false, ticket: { status: "closed", reply: "Ya lo arreglamos. Pide otro código." } });
    expect(await support.ticketCounts()).toEqual({ open: 0, answered: 0, closed: 1 });
    expect((await support.listTickets({ status: "open" }))).toEqual([]);

    expect(await support.answerTicket("00000000-0000-0000-0000-000000000000", { reply: "x", status: null }, admin.userId)).toEqual({ ok: false, error: "not_found" });
    expect(await support.answerTicket("not-an-id", { reply: "x", status: null }, admin.userId)).toEqual({ ok: false, error: "not_found" });
  });

  it("deletes a business's tickets with the business", async () => {
    const jose = await person("Pintura Hernández", "José", "jose@example.com");
    await support.createTicket(jose, ticket("Hola, una duda."), "web");
    await db`delete from accounts where id = ${jose.accountId}`;
    expect((await db`select count(*)::int as n from support_tickets`)[0].n).toBe(0);
  });
});
