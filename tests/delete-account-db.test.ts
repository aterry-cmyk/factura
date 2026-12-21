import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";

// "Delete my account" against a real Postgres (TEST_DATABASE_URL; wiped): the app stores require it.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("deleting an account", () => {
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let accounts: typeof import("@/lib/accounts");
  let auth: typeof import("@/lib/auth");
  let A = "", B = "", owner = "", helper = "", both = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.unsafe(`do $$ begin if to_regclass('usage_events') is not null then delete from usage_events where kind in ('whatsapp','transcribe_seconds'); end if; end $$`);
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    accounts = await import("@/lib/accounts");
    auth = await import("@/lib/auth");
  });
  beforeEach(async () => {
    await db`truncate whatsapp_links, events, documents, customers, usage_events, sessions, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    const hash = await auth.hashPassword("Prueba2026x");
    const [a] = await db`insert into accounts (name, plan) values ('Pintura Hernández', 'crm') returning id`;
    const [b] = await db`insert into accounts (name, plan) values ('Otra', 'crm') returning id`;
    const [o] = await db`insert into users (email, name, password_hash) values ('jose@example.com', 'José', ${hash}) returning id`;
    const [h] = await db`insert into users (email, name, password_hash) values ('luis@example.com', 'Luis', ${hash}) returning id`;
    const [x] = await db`insert into users (email, name, password_hash) values ('ana@example.com', 'Ana', ${hash}) returning id`;
    await db`insert into memberships (account_id, user_id, role) values (${a.id}, ${o.id}, 'owner'), (${a.id}, ${h.id}, 'member'), (${a.id}, ${x.id}, 'member'), (${b.id}, ${x.id}, 'owner')`;
    await db`insert into settings (account_id, business_name) values (${a.id}, 'Pintura Hernández'), (${b.id}, 'Otra')`;
    await db`insert into customers (account_id, name) values (${a.id}, 'Juan'), (${b.id}, 'Pedro')`;
    [A, B, owner, helper, both] = [a.id, b.id, o.id, h.id, x.id].map(String);
  });
  afterAll(async () => {
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  it("needs the password", async () => {
    expect(await accounts.deleteMyAccount({ userId: owner, accountId: A, role: "owner" }, "wrong")).toEqual({ ok: false, error: "wrong_password" });
    expect((await db`select count(*)::int as n from accounts`)[0].n).toBe(2);
  });

  it("an owner deletes the whole business and the logins that only belonged to it", async () => {
    expect(await accounts.deleteMyAccount({ userId: owner, accountId: A, role: "owner" }, "Prueba2026x")).toEqual({ ok: true, wholeBusiness: true });
    expect((await db`select id from accounts`).map((r) => String(r.id))).toEqual([B]);
    expect((await db`select name from customers`).map((r) => r.name)).toEqual(["Pedro"]);
    // José and Luis are gone; Ana keeps her login because she owns another business.
    expect((await db`select email from users order by email`).map((r) => r.email)).toEqual(["ana@example.com"]);
  });

  it("a team member deletes only their own login", async () => {
    expect(await accounts.deleteMyAccount({ userId: helper, accountId: A, role: "member" }, "Prueba2026x")).toEqual({ ok: true, wholeBusiness: false });
    expect((await db`select count(*)::int as n from accounts`)[0].n).toBe(2);
    expect((await db`select email from users order by email`).map((r) => r.email)).toEqual(["ana@example.com", "jose@example.com"]);
    // A member with another business keeps that one.
    await accounts.deleteMyAccount({ userId: both, accountId: A, role: "member" }, "Prueba2026x");
    expect((await db`select account_id from memberships where user_id = ${both}`).map((r) => String(r.account_id))).toEqual([B]);
  });
});
