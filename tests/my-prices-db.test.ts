import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";
import { validatePriceLines, type PriceLine } from "@/lib/my-prices";

// "Mis precios" against a real Postgres (TEST_DATABASE_URL; wiped): each business has its own list.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("my prices", () => {
  let prices: typeof import("@/lib/my-prices-store");
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let A = "";
  let B = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.unsafe(`do $$ begin if to_regclass('usage_events') is not null then delete from usage_events where kind in ('whatsapp','transcribe_seconds'); end if; if to_regclass('accounts') is not null then delete from accounts where plan = 'free'; end if; end $$`);
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    prices = await import("@/lib/my-prices-store");
  });
  beforeEach(async () => {
    await db`truncate price_items, events, documents, customers, usage_events, sessions, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    A = await newAccount("Pintura Hernández");
    B = await newAccount("Techos López");
  });
  afterAll(async () => {
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  async function newAccount(name: string): Promise<string> {
    const [a] = await db`insert into accounts (name) values (${name}) returning id`;
    await db`insert into settings (account_id, business_name) values (${a.id}, ${name})`;
    return String(a.id);
  }
  const line = (description: string, unit: PriceLine["unit"], unitPriceCents: number, more: Partial<PriceLine> = {}): PriceLine => ({ description, unit, unitPriceCents, ...more });
  const items = async (acct: string, lines: PriceLine[]) => {
    const r = await prices.savePrices(acct, lines);
    if (!r.ok) throw new Error(r.errors.join(" "));
    return r.items;
  };

  it("saves lines and lists them by trade, then by description", async () => {
    const saved = await items(A, [
      line("Pintura interior", "sqft", 300, { trade: "painting" }),
      line("Mano de obra", "hour", 6500),
      line("Instalación de drywall", "sqft", 250, { trade: "drywall" }),
      line("Pintura de gabinetes", "job", 120000, { trade: "painting" }),
    ]);
    expect(saved.map((i) => [i.trade, i.description, i.unit, i.unitPriceCents])).toEqual([
      ["", "Mano de obra", "hour", 6500],
      ["drywall", "Instalación de drywall", "sqft", 250],
      ["painting", "Pintura de gabinetes", "job", 120000],
      ["painting", "Pintura interior", "sqft", 300],
    ]);
    expect(saved.every((i) => /^[0-9a-f-]{36}$/.test(i.id))).toBe(true);
    expect(await prices.listPrices(A)).toEqual(saved);
  });

  it("keeps each business's list to itself", async () => {
    const [mine] = await items(A, [line("Pintura interior", "sqft", 300, { trade: "painting" })]);
    await items(B, [line("Pintura interior", "sqft", 999), line("Reparación de techo", "job", 80000)]);
    expect((await prices.listPrices(A)).map((i) => i.unitPriceCents)).toEqual([300]);
    expect((await prices.listPrices(B)).map((i) => i.unitPriceCents)).toEqual([999, 80000]);
    // B using A's id changes nothing of A's: it becomes a line of B's own list.
    const b = await items(B, [line("Robado", "job", 100, { id: mine.id })]);
    expect(b.map((i) => i.description)).toEqual(["Pintura interior", "Reparación de techo", "Robado"]);
    expect(b.some((i) => i.id === mine.id)).toBe(false);
    expect(await prices.listPrices(A)).toEqual([mine]);
    // And B can't remove A's line.
    expect(await prices.deletePrice(B, mine.id)).toBe(false);
    expect(await prices.listPrices(A)).toEqual([mine]);
  });

  it("without an id, the same job and unit (any capitals) replaces the price; another unit is another line", async () => {
    const [first] = await items(A, [line("Pintura interior", "sqft", 300, { trade: "painting" })]);
    const again = await items(A, [line("pintura INTERIOR", "sqft", 350), line("Pintura interior", "room", 45000)]);
    expect(again.map((i) => [i.id === first.id, i.description, i.unit, i.unitPriceCents, i.trade])).toEqual([
      [false, "Pintura interior", "room", 45000, ""],
      // The same line: new price and wording, and the trade it had (none was sent).
      [true, "pintura INTERIOR", "sqft", 350, "painting"],
    ]);
    expect((await db`select count(*)::int as n from price_items where account_id = ${A}`)[0].n).toBe(2);
  });

  it("with an id, changes that line and leaves the others alone", async () => {
    const [labor, paint] = await items(A, [line("Mano de obra", "hour", 6500), line("Pintura interior", "sqft", 300, { trade: "painting" })]);
    const after = await items(A, [line("Pintura interior de casa", "sqft", 325, { id: paint.id })]);
    expect(after).toEqual([labor, { ...paint, description: "Pintura interior de casa", unitPriceCents: 325 }]);
    // A trade that is sent replaces the one it had, also to none.
    expect((await items(A, [line("Pintura interior de casa", "sqft", 325, { id: paint.id, trade: "" })])).find((i) => i.id === paint.id)?.trade).toBe("");
  });

  it("refuses to rename a line onto another one, and then saves nothing of that request", async () => {
    const [labor, paint] = await items(A, [line("Mano de obra", "hour", 6500), line("Pintura interior", "sqft", 300)]);
    const r = await prices.savePrices(A, [line("Lijado", "job", 5000), line("mano de obra", "hour", 7000, { id: paint.id })]);
    expect(r).toEqual({ ok: false, errors: ['items.1.description: "mano de obra" is already in your list with that unit.'] });
    expect(await prices.listPrices(A)).toEqual([labor, paint]);
  });

  it("stops at 200 lines, says so, and keeps what was there", async () => {
    const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => line(`Trabajo ${String(from + i).padStart(3, "0")}`, "job", 1000 + i));
    await items(A, many(0, 100));
    expect((await items(A, many(100, 100))).length).toBe(200);
    const over = await prices.savePrices(A, [line("Uno más", "job", 100)]);
    expect(over).toEqual({ ok: false, errors: ["items: Your list can have 200 prices at most."] });
    expect((await prices.listPrices(A)).length).toBe(200);
    // Changing a price on a full list still works, and so does another business's first line.
    expect((await prices.savePrices(A, [line("Trabajo 000", "job", 4242)])).ok).toBe(true);
    expect((await prices.listPrices(A)).find((i) => i.description === "Trabajo 000")?.unitPriceCents).toBe(4242);
    expect((await items(B, [line("Uno más", "job", 100)])).length).toBe(1);
  });

  it("removes one line, only by a real id", async () => {
    const [labor, paint] = await items(A, [line("Mano de obra", "hour", 6500), line("Pintura interior", "sqft", 300)]);
    expect(await prices.deletePrice(A, "not-an-id")).toBe(false);
    expect(await prices.deletePrice(A, "00000000-0000-4000-8000-000000000000")).toBe(false);
    expect(await prices.deletePrice(A, paint.id)).toBe(true);
    expect(await prices.deletePrice(A, paint.id)).toBe(false);
    expect(await prices.listPrices(A)).toEqual([labor]);
  });

  it("the database itself refuses what the checks refuse", async () => {
    const bad = (sqlText: string) => expect(db.unsafe(sqlText)).rejects.toThrow();
    await bad(`insert into price_items (account_id, description, unit, unit_price_cents) values ('${A}', '', 'job', 100)`);
    await bad(`insert into price_items (account_id, description, unit, unit_price_cents) values ('${A}', 'X', 'yard', 100)`);
    await bad(`insert into price_items (account_id, description, unit, unit_price_cents) values ('${A}', 'X', 'job', 0)`);
    await bad(`insert into price_items (account_id, description, unit, unit_price_cents) values ('${A}', 'X', 'job', 100000001)`);
    await items(A, [line("Pintura interior", "sqft", 300)]);
    await bad(`insert into price_items (account_id, description, unit, unit_price_cents) values ('${A}', 'PINTURA INTERIOR', 'sqft', 100)`);
    const [rls] = await db`select relrowsecurity from pg_class where relname = 'price_items'`;
    expect(rls.relrowsecurity).toBe(true);
  });

  it("goes away with the business", async () => {
    await items(A, [line("Pintura interior", "sqft", 300)]);
    await items(B, [line("Reparación de techo", "job", 80000)]);
    await db`delete from accounts where id = ${A}`;
    expect((await db`select description from price_items`).map((r) => r.description)).toEqual(["Reparación de techo"]);
  });

  it("what validatePriceLines passes is what gets saved", async () => {
    const checked = validatePriceLines([{ description: "  Losa  de concreto ", unit: "sqft", unitPriceCents: "850", trade: "concrete" }]);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect((await items(A, checked.value)).map((i) => [i.description, i.unit, i.unitPriceCents, i.trade])).toEqual([["Losa de concreto", "sqft", 850, "concrete"]]);
  });
});
