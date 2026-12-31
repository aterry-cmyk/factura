import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";

// The demo's sample business against a real Postgres (TEST_DATABASE_URL; wiped): each visitor gets
// their own full copy, Reset deletes only a demo copy, old copies are swept, and the AI cap holds.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("demo copies", () => {
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let seed: typeof import("@/lib/demo-seed");
  let accounts: typeof import("@/lib/accounts");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.NEXT_PUBLIC_LORO_DEMO = "1";
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    await db`truncate change_orders, project_costs, project_budgets, project_events, project_photos, checklist_items, milestones, projects, events, documents, customers, usage_events, sessions, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    seed = await import("@/lib/demo-seed");
    accounts = await import("@/lib/accounts");
  });
  afterAll(async () => {
    delete process.env.NEXT_PUBLIC_LORO_DEMO;
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  it("gives each visitor a full private copy of the sample business", async () => {
    const a = await seed.createDemoAccount("es");
    const b = await seed.createDemoAccount("en");
    for (const { accountId } of [a, b]) {
      const docs = await db`select kind, status from documents where account_id = ${accountId}`;
      expect(docs.filter((d) => d.kind === "invoice" && d.status === "paid").length).toBe(3); // two jobs + the project deposit
      expect(docs.filter((d) => d.kind === "invoice" && d.status === "sent").length).toBe(2);
      expect(docs.filter((d) => d.kind === "estimate").length).toBe(2);
      // Some of the sample jobs say where the work is, so the demo shows the job address: three
      // documents typed with one, the remodel, and the deposit invoice the remodel made.
      const [p] = await db`select id, address from projects where account_id = ${accountId}`;
      expect(p.address).toBe("1420 Maple Avenue, Silver Spring, MD 20910");
      const placed = await db`select job_address from documents where account_id = ${accountId} and job_address <> '' order by job_address`;
      expect(placed.map((d) => d.job_address)).toEqual(["1420 Maple Avenue, Silver Spring, MD 20910", "2305 Elm Street, Hyattsville, MD 20782", "67 Birch Court, Bethesda, MD 20814", "812 Cedar Lane, Rockville, MD 20850"]);
      const cos = await db`select status from change_orders where project_id = ${p.id} order by created_at`;
      expect(cos.map((c) => c.status)).toEqual(["approved", "sent"]);
      const [costs] = await db`select count(*)::int as n from project_costs where project_id = ${p.id}`;
      expect(costs.n).toBe(3);
    }
    const [en] = await db`select lang from settings where account_id = ${b.accountId}`;
    expect(en.lang).toBe("en");
  });

  it("deletes only demo copies, and sweeps old ones", async () => {
    const [real] = await db`insert into accounts (name) values ('Real business') returning id`;
    const [u] = await db`insert into users (email, name, password_hash) values ('owner@example.com', 'Owner', 'x') returning id`;
    await db`insert into memberships (account_id, user_id, role) values (${real.id}, ${u.id}, 'owner')`;
    await seed.deleteDemoAccount(String(real.id));
    expect((await db`select id from accounts where id = ${real.id}`).length).toBe(1);

    const c = await seed.createDemoAccount("es");
    await seed.deleteDemoAccount(c.accountId);
    expect((await db`select id from accounts where id = ${c.accountId}`).length).toBe(0);
    expect((await db`select id from users where id = ${c.userId}`).length).toBe(0);

    const old = await seed.createDemoAccount("es");
    await db`update accounts set created_at = now() - interval '3 days' where id = ${old.accountId}`;
    expect(await seed.sweepOldDemos()).toBe(1);
    expect((await db`select id from accounts where id = ${real.id}`).length).toBe(1);
  });

  it("stops AI requests at the per-visitor cap", async () => {
    const v = await seed.createDemoAccount("es");
    const ctx = { accountId: v.accountId, plan: "trial" as const, status: "active" as const, trialEndsAt: new Date(Date.now() + 86_400_000).toISOString() };
    expect(await accounts.blockForCtx(ctx, "ai")).toBeNull();
    for (let i = 0; i < 15; i++) await accounts.recordUsage(v.accountId, "ai_request");
    expect(await accounts.blockForCtx(ctx, "ai")).toBe("demo_ai");
  });
});
