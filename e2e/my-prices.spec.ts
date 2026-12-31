import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { hashPassword } from "../lib/auth";
import { db, OWNER, resetDb, signIn } from "./helpers";

// "Mis precios": the contractor's own price list. The routes (what the phone app reads too), the
// list on /prices, the step in the first-time questions, Loro reading prices from his words, and an
// invoice that uses his rate. Real answers and phone-size pictures go to test-results/my-prices/.

test.describe.configure({ mode: "serial" });

const BASE = "http://127.0.0.1:3100";
const FAKE = "http://127.0.0.1:3199";
const OUT = "test-results/my-prices";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NOBODY = "00000000-0000-4000-8000-000000000000";
const PHONES = [{ tag: "320x568", width: 320, height: 568 }, { tag: "393x852", width: 393, height: 852 }];

type Answer = { status: number; json: Record<string, unknown> & { items?: Item[]; starters?: Starter[]; errors?: string[] }; cache: string };
type Item = { id: string; description: string; unit: string; unitPriceCents: number; trade: string };
type Starter = { key: string; description: string; unit: string; trade: string };

const call = (page: Page, url: string, method = "GET", data?: object): Promise<Answer> =>
  page.evaluate(async ([u, m, body]) => {
    const r = await fetch(u, { method: m, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null), cache: r.headers.get("cache-control") ?? "" };
  }, [url, method, data] as const);

function keep(name: string, json: unknown) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify(json, null, 2));
}

async function addPerson(v: { email: string; name: string; role: "member" | "owner"; accountId?: string; business?: string }): Promise<{ email: string; password: string }> {
  const who = { email: v.email, password: "Prueba2026" };
  const sql = db();
  let account = v.accountId;
  if (!account) {
    const [a] = await sql`insert into accounts (name, plan) values (${v.business ?? "Otra"}, 'comped') returning id`;
    await sql`insert into settings (account_id, onboarded, voice_on, lang) values (${a.id}, true, false, 'es')`;
    account = String(a.id);
  }
  const [u] = await sql`insert into users (email, name, password_hash, tour_done_at) values (${who.email}, ${v.name}, ${await hashPassword(who.password)}, now()) returning id`;
  await sql`insert into memberships (account_id, user_id, role) values (${account}, ${u.id}, ${v.role})`;
  await sql.end();
  return who;
}

async function newPage(browser: Browser, opts: { viewport?: { width: number; height: number }; phone?: boolean } = {}) {
  const ctx = await browser.newContext({
    baseURL: BASE, locale: "es-US", storageState: "e2e/intro-seen.json",
    ...(opts.viewport ? { viewport: opts.viewport } : {}),
    ...(opts.phone ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}),
  });
  return { ctx, page: await ctx.newPage() };
}

const row = (page: Page, description: string) => page.locator(`[data-testid="price-row"][data-job="${description}"]`);
const priceOf = (page: Page, description: string) => row(page, description).locator(".mp-price input");

/** Nothing wider than the screen, and every control of the list at least 44px tall. */
async function fitsThePhone(page: Page, where: string) {
  const m = await page.evaluate(() => {
    const short: string[] = [];
    const cut: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('[data-testid="my-prices"] input, [data-testid="my-prices"] select, [data-testid="my-prices"] textarea, [data-testid="my-prices"] button, .setup-actions button')) {
      const b = el.getBoundingClientRect();
      const name = `${el.tagName.toLowerCase()} "${el.getAttribute("aria-label") ?? el.textContent?.trim() ?? ""}"`;
      if (b.height < 44) short.push(`${name} is ${Math.round(b.height)}px tall`);
      if (b.left < 0 || b.right > window.innerWidth + 0.5) cut.push(`${name} runs to ${Math.round(b.right)}px`);
      // Text that doesn't fit its own box (a unit name cut inside the chooser, a label on two lines that spills).
      if (el.tagName === "BUTTON" && el.scrollWidth > el.clientWidth + 1) cut.push(`${name} text is cut`);
    }
    return { short, cut, page: document.documentElement.scrollWidth, screen: window.innerWidth };
  });
  expect(m.short, `${where}: controls under 44px`).toEqual([]);
  expect(m.cut, `${where}: cut off`).toEqual([]);
  expect(m.page, `${where}: the page scrolls sideways`).toBeLessThanOrEqual(m.screen);
}

let accountId = "";

test.beforeAll(async () => {
  accountId = await resetDb({ settings: { business_name: "Pintura Hernández", trade: "painting,drywall" } });
});

test("signed out, every route answers 401 signed_out", async ({ browser }) => {
  const none = await browser.newContext({ baseURL: BASE });
  const stale = await browser.newContext({ baseURL: BASE });
  await stale.addCookies([{ name: "loro_session", value: "a".repeat(43), url: BASE }]);
  for (const ctx of [none, stale]) {
    const answers = [
      await ctx.request.get("/api/my-prices"),
      await ctx.request.put("/api/my-prices", { data: { items: [{ description: "Pintura", unit: "job", unitPriceCents: 100 }] } }),
      await ctx.request.delete(`/api/my-prices/${NOBODY}`),
      await ctx.request.post("/api/my-prices/parse", { data: { text: "65 la hora" } }),
    ];
    for (const r of answers) {
      expect(r.status(), r.url()).toBe(401);
      expect(await r.json(), r.url()).toEqual({ error: "signed_out" });
    }
  }
  const sql = db();
  expect((await sql`select count(*)::int as n from price_items`)[0].n).toBe(0);
  await sql.end();
  await none.close();
  await stale.close();
});

test("the routes: read, save, change, refuse, remove; a member reads but can't change; another business sees nothing", async ({ page, browser }) => {
  await signIn(page);

  // A new list: nothing saved, and the common jobs of his trades (painting, then drywall, then general) with no price.
  const empty = await call(page, "/api/my-prices");
  expect(empty.status).toBe(200);
  expect(empty.cache).toContain("no-store");
  expect(Object.keys(empty.json).sort()).toEqual(["items", "starters"]);
  expect(empty.json.items).toEqual([]);
  const starters = empty.json.starters!;
  expect(starters.map((s) => s.trade).filter((t, i, a) => a.indexOf(t) === i)).toEqual(["painting", "drywall", ""]);
  expect(starters[0]).toEqual({ key: "painting.interior", description: "Pintura interior", unit: "sqft", trade: "painting" });
  for (const s of starters) expect(Object.keys(s).sort()).toEqual(["description", "key", "trade", "unit"]);

  // Save two lines; the answer is the whole list.
  const put = await call(page, "/api/my-prices", "PUT", { items: [
    { description: "Pintura interior", unit: "sqft", unitPriceCents: 300, trade: "painting" },
    { description: "Mano de obra", unit: "hour", unitPriceCents: "6500" },
  ] });
  expect(put.status).toBe(200);
  expect(put.cache).toContain("no-store");
  keep("put", put.json);
  expect(put.json).toEqual({ items: [
    { id: expect.stringMatching(UUID), description: "Mano de obra", unit: "hour", unitPriceCents: 6500, trade: "" },
    { id: expect.stringMatching(UUID), description: "Pintura interior", unit: "sqft", unitPriceCents: 300, trade: "painting" },
  ] });
  const [labor, paint] = put.json.items!;

  // What's saved is no longer offered as a starter.
  const got = await call(page, "/api/my-prices");
  keep("get", { items: got.json.items, starters: got.json.starters!.slice(0, 3), "(starters cut to 3 here)": got.json.starters!.length });
  expect(got.json.items).toEqual(put.json.items);
  expect(got.json.starters!.map((s) => s.key)).not.toContain("painting.interior");
  expect(got.json.starters!.map((s) => s.key)).not.toContain("general.labor");
  expect(got.json.starters!.length).toBe(starters.length - 2);

  // With its id a line changes; without one the same job and unit takes the new price.
  const change = await call(page, "/api/my-prices", "PUT", { items: [{ id: paint.id, description: "Pintura interior", unit: "sqft", unitPriceCents: 325 }, { description: "mano de obra", unit: "hour", unitPriceCents: 7000 }] });
  expect(change.json.items!.map((i) => [i.id, i.unitPriceCents])).toEqual([[labor.id, 7000], [paint.id, 325]]);

  // Refused, with the line and the field: nothing is saved.
  const bad = await call(page, "/api/my-prices", "PUT", { items: [{ description: "", unit: "yard", unitPriceCents: 0 }] });
  expect(bad.status).toBe(400);
  keep("put-invalid", bad.json);
  expect(bad.json).toEqual({ error: "invalid", errors: [
    "items.0.description: Every price needs a description.",
    "items.0.unit: Pick a unit from the list.",
    "items.0.unitPriceCents: The price must be between $0.01 and $1,000,000.",
  ] });
  expect((await call(page, "/api/my-prices", "PUT", {})).json).toEqual({ error: "invalid", errors: ["items: Add at least one price."] });
  expect((await call(page, "/api/my-prices", "PUT", { items: [{ id: labor.id, description: "Pintura interior", unit: "sqft", unitPriceCents: 100 }] })).json)
    .toEqual({ error: "invalid", errors: ['items.0.description: "Pintura interior" is already in your list with that unit.'] });
  expect((await call(page, "/api/my-prices")).json.items!.map((i) => i.unitPriceCents)).toEqual([7000, 325]);

  // A member of the same business reads the list and can't change it.
  const luis = await addPerson({ email: "luis@example.com", name: "Luis Gómez", role: "member", accountId });
  const m = await newPage(browser);
  await signIn(m.page, luis);
  const seen = await call(m.page, "/api/my-prices");
  expect(seen.status).toBe(200);
  expect(seen.json.items!.map((i) => i.description)).toEqual(["mano de obra", "Pintura interior"]);
  for (const r of [
    await call(m.page, "/api/my-prices", "PUT", { items: [{ description: "Colado", unit: "job", unitPriceCents: 100 }] }),
    await call(m.page, `/api/my-prices/${paint.id}`, "DELETE"),
    await call(m.page, "/api/my-prices/parse", "POST", { text: "cobro 65 la hora" }),
  ]) {
    expect(r.status).toBe(403);
    expect(r.json).toEqual({ error: "owner_only" });
  }
  // On the page a member sees the prices, with nothing to edit.
  await m.page.goto("/prices");
  await expect(m.page.getByRole("heading", { name: "Mis precios" })).toBeVisible();
  await expect(m.page.getByTestId("my-prices")).toContainText("Pintura interior");
  await expect(m.page.getByTestId("my-prices")).toContainText("$3.25");
  await expect(m.page.getByTestId("my-prices")).toContainText("Solo el dueño del negocio puede cambiar los precios.");
  await expect(m.page.getByTestId("my-prices").locator("input, select, textarea, button")).toHaveCount(0);
  await m.ctx.close();

  // Another business: its own empty list, and this one's lines aren't there to remove or change.
  const marta = await addPerson({ email: "otra@example.com", name: "Marta Otra", role: "owner", business: "Otra Empresa" });
  const o = await newPage(browser);
  await signIn(o.page, marta);
  expect((await call(o.page, "/api/my-prices")).json.items).toEqual([]);
  const stranger = await call(o.page, `/api/my-prices/${paint.id}`, "DELETE");
  expect([stranger.status, stranger.json]).toEqual([404, { error: "not_found" }]);
  const theirs = await call(o.page, "/api/my-prices", "PUT", { items: [{ id: paint.id, description: "Suya", unit: "job", unitPriceCents: 100 }] });
  expect(theirs.json.items!.map((i) => i.description)).toEqual(["Suya"]);
  expect(theirs.json.items![0].id).not.toBe(paint.id);
  await o.ctx.close();
  expect((await call(page, "/api/my-prices")).json.items!.map((i) => [i.description, i.unitPriceCents])).toEqual([["mano de obra", 7000], ["Pintura interior", 325]]);

  // Remove: once, and only what's his.
  const del = await call(page, `/api/my-prices/${labor.id}`, "DELETE");
  keep("delete", del.json);
  expect([del.status, del.json]).toEqual([200, { ok: true }]);
  for (const id of [labor.id, NOBODY, "nope"]) {
    const gone = await call(page, `/api/my-prices/${id}`, "DELETE");
    expect([gone.status, gone.json], id).toEqual([404, { error: "not_found" }]);
  }
  keep("delete-not-found", { error: "not_found" });
  expect((await call(page, "/api/my-prices")).json.items!.map((i) => i.description)).toEqual(["Pintura interior"]);
});

test("Loro reads prices from his words: only amounts he said, nothing saved", async ({ page }) => {
  await signIn(page);
  const sql = db();
  const before = (await sql`select count(*)::int as n from usage_events where kind = 'ai_request'`)[0].n;
  const rows = (await sql`select count(*)::int as n from price_items`)[0].n;

  // The stand-in model also answers "Pintura de gabinetes, $1,200", which he never said: it isn't in the answer.
  const read = await call(page, "/api/my-prices/parse", "POST", { text: "cobro 3 dólares el pie de pintura interior, 65 la hora y 450 por cuarto" });
  expect(read.status).toBe(200);
  expect(read.cache).toContain("no-store");
  keep("parse", read.json);
  expect(read.json).toEqual({ items: [
    { description: "Pintura interior", unit: "sqft", unitPriceCents: 300 },
    { description: "Mano de obra", unit: "hour", unitPriceCents: 6500 },
    { description: "Pintura de un cuarto", unit: "room", unitPriceCents: 45000 },
  ] });

  // The model was asked with the tool on "auto" and his words fenced as data.
  const calls = (await (await page.request.get(`${FAKE}/_calls`)).json()) as { url: string; body: string }[];
  const sent = JSON.parse(calls.filter((c) => c.url.startsWith("/v1/messages")).at(-1)!.body);
  expect(sent.tools.map((t: { name: string }) => t.name)).toEqual(["record_price_list"]);
  expect(sent.tool_choice).toEqual({ type: "auto" });
  expect(sent.messages[0].content).toContain("<prices>\ncobro 3 dólares el pie");

  // Amounts he didn't say: every line is dropped, so there is nothing to show.
  const none = await call(page, "/api/my-prices/parse", "POST", { text: "cobro lo normal por la hora y por cuarto" });
  expect([none.status, none.json]).toEqual([422, { error: "not_understood" }]);
  keep("parse-not-understood", none.json);
  for (const body of [{ text: "  a " }, { text: 7 }, {}]) {
    const r = await call(page, "/api/my-prices/parse", "POST", body);
    expect([r.status, r.json]).toEqual([400, { error: "empty" }]);
  }

  // Two readings reached the model and count as AI requests; the list didn't change.
  expect((await sql`select count(*)::int as n from usage_events where kind = 'ai_request'`)[0].n).toBe(before + 2);
  expect((await sql`select count(*)::int as n from price_items`)[0].n).toBe(rows);

  // A paused account is told so before anything is read.
  await sql`update accounts set status = 'suspended' where id = ${accountId}`;
  const blocked = await call(page, "/api/my-prices/parse", "POST", { text: "cobro 65 la hora" });
  await sql`update accounts set status = 'active' where id = ${accountId}`;
  await sql.end();
  expect([blocked.status, blocked.json]).toEqual([402, { error: "suspended" }]);
});

test("the owner fills in his list on /prices; it persists; removing a line works; Leer fills rows", async ({ page }) => {
  const sql = db();
  await sql`delete from price_items`;
  await sql.end();
  await signIn(page);
  await page.goto("/prices");
  await expect(page.getByRole("heading", { level: 2, name: "Mis precios" })).toBeVisible();
  await expect(page.getByText("Lo que tú cobras. Loro usa estos precios cuando no dices uno.")).toBeVisible();
  // The material-price search is still here, under its own heading.
  await expect(page.getByRole("heading", { level: 2, name: "Precios de materiales" })).toBeVisible();
  await expect(page.getByTestId("price-query")).toBeVisible();

  // His trades' common jobs, grouped, with empty prices.
  const groups = page.getByTestId("price-group");
  await expect(groups).toHaveCount(3);
  expect(await groups.evaluateAll((els) => els.map((e) => [e.getAttribute("data-group"), e.querySelector("h3")?.textContent]))).toEqual([["painting", "Pintura"], ["drywall", "Drywall"], ["general", "General"]]);
  await expect(page.locator('[data-group="painting"]').getByTestId("price-row")).toHaveCount(5);
  await expect(priceOf(page, "Pintura interior")).toHaveValue("");
  await expect(row(page, "Pintura interior").locator("select")).toHaveValue("sqft");

  // Nothing filled in: nothing is sent.
  await page.getByTestId("price-save").click();
  await expect(page.getByTestId("price-note")).toContainText("No hay precios nuevos que guardar");

  // A starter gets its price, and a job of his own is added under Pintura.
  await priceOf(page, "Pintura interior").fill("3");
  await page.locator('[data-group="painting"]').getByTestId("price-add").click();
  const added = page.locator('[data-group="painting"]').getByTestId("price-row").last();
  await added.getByLabel("Trabajo", { exact: true }).fill("Pintura de cerca");
  await added.locator(".mp-price input").fill("8.50");
  await added.locator("select").selectOption("lf");
  // A price that isn't an amount is caught before anything is sent.
  await priceOf(page, "Mano de obra").fill("65..");
  await page.getByTestId("price-save").click();
  await expect(page.getByTestId("price-note")).toContainText("Revisa el precio de «Mano de obra»");
  await priceOf(page, "Mano de obra").fill("65");
  await page.getByTestId("price-save").click();
  await expect(page.getByTestId("price-note")).toHaveText("Guardados: 3 precios.");
  await expect(row(page, "Pintura de cerca")).toHaveAttribute("data-saved", "yes");

  // After a reload they are still there, saved, each under its trade; the rest are still offered.
  await page.reload();
  await expect(priceOf(page, "Pintura interior")).toHaveValue("3");
  await expect(priceOf(page, "Pintura de cerca")).toHaveValue("8.50");
  await expect(row(page, "Pintura de cerca").locator("select")).toHaveValue("lf");
  await expect(priceOf(page, "Mano de obra")).toHaveValue("65");
  await expect(page.locator('[data-group="painting"]').getByTestId("price-row")).toHaveCount(6);
  await expect(page.locator('[data-saved="yes"]')).toHaveCount(3);
  await expect(priceOf(page, "Pintura exterior")).toHaveValue("");
  const saved = await call(page, "/api/my-prices");
  expect(saved.json.items!.map((i) => [i.trade, i.description, i.unit, i.unitPriceCents])).toEqual([
    ["", "Mano de obra", "hour", 6500], ["painting", "Pintura de cerca", "lf", 850], ["painting", "Pintura interior", "sqft", 300],
  ]);

  // Changing a saved price marks the line until it's saved again.
  await priceOf(page, "Pintura interior").fill("3.25");
  await expect(row(page, "Pintura interior")).toHaveAttribute("data-saved", "no");
  await page.getByTestId("price-save").click();
  await expect(page.getByTestId("price-note")).toHaveText("Guardado: 1 precio.");

  // Remove a saved line: he's asked first, and it stays gone.
  page.once("dialog", (d) => d.dismiss());
  await row(page, "Pintura de cerca").getByRole("button", { name: "Quitar Pintura de cerca" }).click();
  await expect(row(page, "Pintura de cerca")).toHaveCount(1);
  page.once("dialog", (d) => { expect(d.message()).toContain("¿Quitar «Pintura de cerca» de tu lista?"); void d.accept(); });
  await row(page, "Pintura de cerca").getByRole("button", { name: "Quitar Pintura de cerca" }).click();
  await expect(row(page, "Pintura de cerca")).toHaveCount(0);
  await page.reload();
  await expect(row(page, "Pintura de cerca")).toHaveCount(0);
  await expect(priceOf(page, "Pintura interior")).toHaveValue("3.25");
  // The job he removed that is one of the common ones comes back as an offer, without a price.
  await expect(page.locator('[data-saved="yes"]')).toHaveCount(2);

  // "Dile a Loro tus precios": Leer puts what he said into the list, unsaved, for him to check.
  const tell = page.getByTestId("tell-loro");
  await expect(tell.getByRole("heading", { name: "Dile a Loro tus precios" })).toBeVisible();
  await expect(page.getByTestId("tell-read")).toBeDisabled();
  await page.getByTestId("tell-text").fill("cobro 3 dólares el pie de pintura interior, 65 la hora, 450 por cuarto y 8 el pie lineal de cerca");
  await page.getByTestId("tell-read").click();
  await expect(tell.getByRole("status")).toHaveText("Leí 4 precios. Revísalos abajo y toca Guardar.");
  await expect(page.getByTestId("tell-text")).toHaveValue("");
  // A job already on the list takes the price he said; a common job gets filled in; a new job waits in its own group.
  await expect(priceOf(page, "Pintura interior")).toHaveValue("3");
  await expect(row(page, "Pintura interior")).toHaveAttribute("data-saved", "no");
  await expect(priceOf(page, "Pintura de un cuarto")).toHaveValue("450");
  await expect(priceOf(page, "Mano de obra")).toHaveValue("65");
  const heard = page.locator('[data-group="heard"]');
  await expect(heard.locator("h3")).toHaveText("Lo que leí: revísalo");
  await expect(heard.getByTestId("price-row")).toHaveCount(1);
  await expect(priceOf(page, "Pintura de cerca")).toHaveValue("8");
  await expect(row(page, "Pintura de cerca").locator("select")).toHaveValue("lf");
  // The $1,200 for cabinets that the model made up never reached the list.
  await expect(priceOf(page, "Pintura de gabinetes")).toHaveValue("");
  expect(await page.locator(".mp-price input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).not.toContain("1200");
  // Nothing is saved until he says so.
  expect((await call(page, "/api/my-prices")).json.items!.map((i) => [i.description, i.unitPriceCents])).toEqual([["Mano de obra", 6500], ["Pintura interior", 325]]);
  await page.getByTestId("price-save").click();
  await expect(page.getByTestId("price-note")).toHaveText("Guardados: 3 precios.");
  await expect(page.locator('[data-group="heard"]')).toHaveCount(0);
  expect((await call(page, "/api/my-prices")).json.items!.map((i) => [i.trade, i.description, i.unit, i.unitPriceCents])).toEqual([
    ["", "Mano de obra", "hour", 6500], ["", "Pintura de cerca", "lf", 800], ["painting", "Pintura de un cuarto", "room", 45000], ["painting", "Pintura interior", "sqft", 300],
  ]);

  // Words with no price in them: he's told how to say it, and the list is left alone.
  await page.getByTestId("tell-text").fill("cobro lo normal por los gabinetes");
  await page.getByTestId("tell-read").click();
  await expect(tell.getByRole("status")).toContainText("No encontré precios ahí");
  await expect(page.locator('[data-saved="yes"]')).toHaveCount(4);
});

test("an invoice uses his rate: the feet he said times his price per foot, shown as his price", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await page.getByLabel("O escríbelo aquí").fill("Factura para Ana, 200 pies de pintura interior");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();
  const item = page.getByTestId("item");
  await expect(item).toHaveCount(1);
  await expect(item.getByText("Tu precio", { exact: true })).toBeVisible();
  await expect(item.getByText("Precio sugerido")).toHaveCount(0);
  await expect(item.getByLabel("Descripción")).toHaveValue("Pintura interior, 200 pies cuadrados");
  await expect(item.getByLabel("Cant.")).toHaveValue("200");
  await expect(item.getByLabel("Precio", { exact: true })).toHaveValue("3");
  // Nothing to confirm: it's his own price and his own quantity.
  await expect(page.getByRole("button", { name: "Siguiente" })).toBeEnabled();

  // What the model was shown: his list first, with units, then his past prices, then the request.
  const calls = (await (await page.request.get(`${FAKE}/_calls`)).json()) as { url: string; body: string }[];
  const sent = String(JSON.parse(calls.filter((c) => c.url.startsWith("/v1/messages")).at(-1)!.body).messages[0].content);
  keep("invoice-prompt-user-message", { content: sent });
  expect(sent).toContain("<my_prices>\n- Mano de obra: $65.00 per hour\n- Pintura de cerca: $8.00 per linear ft\n- Pintura de un cuarto: $450.00 per room\n- Pintura interior: $3.00 per sq ft\n</my_prices>");
  expect(sent.indexOf("<my_prices>")).toBeLessThan(sent.indexOf("<past_prices>"));
  expect(sent.indexOf("<past_prices>")).toBeLessThan(sent.indexOf("<request>"));
});

test("phone sizes: /prices fits 320 and 393 wide with nothing cut off", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  for (const s of PHONES) {
    const { ctx, page } = await newPage(browser, { viewport: { width: s.width, height: s.height }, phone: true });
    await signIn(page);
    await page.goto("/prices");
    await expect(page.getByRole("heading", { level: 2, name: "Mis precios" })).toBeVisible();
    await expect(priceOf(page, "Pintura interior")).toHaveValue("3");
    await fitsThePhone(page, `/prices ${s.tag}`);
    // With what Loro read marked in the list (the lines he has to check), it still fits.
    await page.getByTestId("tell-text").fill("cobro 3 dólares el pie de pintura interior y 8 el pie lineal de cerca");
    await page.getByTestId("tell-read").click();
    await expect(page.getByTestId("tell-loro").getByRole("status")).toHaveText("Leí 2 precios. Revísalos abajo y toca Guardar.");
    await expect(page.locator(".mp-row.heard")).toHaveCount(2);
    await page.getByTestId("tell-text").fill("450 por cuarto y 65 la hora");
    await fitsThePhone(page, `/prices ${s.tag}, after Leer`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${OUT}/prices-${s.tag}.png`, fullPage: true, animations: "disabled" });
    await page.screenshot({ path: `${OUT}/prices-${s.tag}-top.png`, animations: "disabled" });
    await ctx.close();
  }
});

test("on a wide screen each price is one line", async ({ browser }) => {
  const { ctx, page } = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await signIn(page);
  await page.goto("/prices");
  await expect(page.getByRole("heading", { level: 1, name: "Precios" })).toBeVisible();
  const line = row(page, "Pintura interior");
  await page.screenshot({ path: `${OUT}/prices-1280-top.png`, animations: "disabled" });
  // The job, its price, its unit and its remove button share one line: their middles are level.
  const middles = await line.locator("textarea, .mp-price input, select, button").evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; }));
  expect(middles.length).toBe(4);
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(4);
  await line.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/prices-1280.png`, animations: "disabled" });
  await ctx.close();
});

test("the first-time questions ask what he charges, with the jobs of the trades he just picked; saving there shows on /prices", async ({ browser }) => {
  await resetDb({ onboarded: false });
  for (const [n, s] of PHONES.entries()) {
    const { ctx, page } = await newPage(browser, { viewport: { width: s.width, height: s.height }, phone: true });
    await signIn(page);
    await page.goto("/welcome");
    await page.getByRole("button", { name: "Empezar" }).click();
    const next = page.getByRole("button", { name: "Siguiente" });
    await expect(page.getByText("Paso 1 de 8")).toBeVisible();
    await page.getByLabel("Nombre del negocio").fill("Pintura Hernández");
    // Second time through the trades are already picked.
    if (n === 0) {
      await page.getByRole("button", { name: "Pintura", exact: true }).click();
      await page.getByRole("button", { name: "Pisos", exact: true }).click();
    } else {
      await expect(page.getByRole("button", { name: "Pintura", exact: true })).toHaveAttribute("aria-pressed", "true");
    }
    await next.click();
    await page.getByRole("button", { name: "Sí, es una LLC" }).click();
    await page.getByRole("group", { name: "¿Tienes número EIN del IRS?" }).getByRole("button", { name: "Sí" }).click();
    await page.getByRole("group", { name: "¿Tienes página web?" }).getByRole("button", { name: "Sí" }).click();
    await page.getByLabel("Tu página web").fill("www.pinturahernandez.com");
    await next.click();
    await expect(page.getByRole("heading", { name: "¿Cómo te contactan tus clientes?" })).toBeVisible();
    await next.click();
    await page.getByLabel("¿En qué estado trabajas?").selectOption("MD");
    await next.click();
    await expect(page.getByRole("heading", { name: "¿Cómo te pagan?" })).toBeVisible();
    await next.click();
    await expect(page.getByRole("heading", { name: "¿Cómo quieres que te hable?" })).toBeVisible();
    await page.getByRole("button", { name: "Guardar" }).click();

    // The new step, after the answers are saved and before the logo.
    await expect(page.getByRole("heading", { name: "¿Cuánto cobras?" })).toBeVisible();
    await expect(page.getByText("Pon tus precios y Loro los usa cuando no digas uno. Lo puedes saltar y llenarlo después en Precios.")).toBeVisible();
    await expect(page.getByText("Paso 7 de 8")).toBeVisible();
    const groups = page.getByTestId("price-group");
    await expect(groups).toHaveCount(3);
    expect(await groups.evaluateAll((els) => els.map((e) => e.getAttribute("data-group")))).toEqual(["painting", "flooring", "general"]);
    await expect(page.getByRole("button", { name: "Saltar" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Guardar" })).toHaveCount(0);

    if (n === 0) {
      await expect(priceOf(page, "Pintura interior")).toHaveValue("");
      await expect(row(page, "Instalación de piso de vinilo (LVP)").locator("select")).toHaveValue("sqft");
      await priceOf(page, "Pintura interior").fill("3");
      await priceOf(page, "Instalación de piso de madera").fill("4.75");
      await priceOf(page, "Día de trabajo").fill("400");
    } else {
      // Back in the questions later: what he saved the first time is there.
      await expect(priceOf(page, "Pintura interior")).toHaveValue("3");
      await expect(row(page, "Pintura interior")).toHaveAttribute("data-saved", "yes");
      // Loro reads here too, and Siguiente saves what he read.
      await page.getByTestId("tell-text").fill("450 por cuarto");
      await page.getByTestId("tell-read").click();
      await expect(page.getByTestId("tell-loro").getByRole("status")).toHaveText("Leí 1 precio. Revísalo abajo y toca Siguiente.");
      await expect(priceOf(page, "Pintura de un cuarto")).toHaveValue("450");
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await fitsThePhone(page, `setup step ${s.tag}`);
    await page.screenshot({ path: `${OUT}/setup-prices-${s.tag}.png`, fullPage: true, animations: "disabled" });
    await page.screenshot({ path: `${OUT}/setup-prices-${s.tag}-top.png`, animations: "disabled" });

    // Siguiente saves what's complete and goes on to the logo.
    await next.click();
    await expect(page.getByRole("heading", { name: "¿Tienes un logo?" })).toBeVisible();
    await expect(page.getByText("Paso 8 de 8")).toBeVisible();
    // Back from the logo is the price list again, with what was saved.
    await page.getByRole("button", { name: "← Atrás" }).click();
    await expect(page.getByRole("heading", { name: "¿Cuánto cobras?" })).toBeVisible();
    await expect(row(page, "Pintura interior")).toHaveAttribute("data-saved", "yes");
    await page.getByRole("button", { name: "Saltar" }).click();
    await expect(page.getByRole("heading", { name: "¿Tienes un logo?" })).toBeVisible();

    // It's on /prices.
    await page.goto("/prices");
    await expect(priceOf(page, "Pintura interior")).toHaveValue("3");
    await expect(priceOf(page, "Instalación de piso de madera")).toHaveValue("4.75");
    await expect(priceOf(page, "Día de trabajo")).toHaveValue("400");
    await expect(page.locator('[data-saved="yes"]')).toHaveCount(n === 0 ? 3 : 4);
    await ctx.close();
  }
  const sql = db();
  const rows = await sql`select description, unit, unit_price_cents, trade from price_items order by trade, lower(description)`;
  const [settings] = await sql`select trade, onboarded from settings`;
  const [owner] = await sql`select email from users`;
  await sql.end();
  expect(owner.email).toBe(OWNER.email);
  expect([settings.trade, settings.onboarded]).toEqual(["painting,flooring", true]);
  expect(rows.map((r) => [r.trade, r.description, r.unit, r.unit_price_cents])).toEqual([
    ["", "Día de trabajo", "day", 40000], ["flooring", "Instalación de piso de madera", "sqft", 475], ["painting", "Pintura de un cuarto", "room", 45000], ["painting", "Pintura interior", "sqft", 300],
  ]);
});

test("Loro's price guide: what's typical for a group's jobs in one question, an amount to tap, and a word when his price is far from it", async ({ page, request }) => {
  expect((await request.post("/api/prices/guide", { data: { items: [{ description: "Pintura interior", unit: "sqft" }] } })).status()).toBe(401);
  const sql = db();
  await sql`update settings set state = 'MD'`;
  await sql.end();
  await signIn(page);
  await page.goto("/prices");
  expect((await call(page, "/api/prices/guide", "POST", { items: [] })).status).toBe(400);
  expect((await call(page, "/api/prices/guide", "POST", { items: [{ description: "ab", unit: "job" }] })).status).toBe(400);
  const asked = async () => ((await (await page.request.get(`${FAKE}/_calls`)).json()) as { body: string }[]).filter((c) => c.body.includes("record_guides"));
  const before = (await asked()).length;

  const painting = page.locator('[data-group="painting"]');
  await expect(page.getByTestId("price-guide")).toHaveCount(0);
  await painting.getByTestId("guide-group").click();
  const guide = row(page, "Pintura interior").getByTestId("price-guide");
  await expect(guide).toContainText("Lo típico: $2.50–$4.50 por pie² en MD. Sube con techos altos y mucha preparación.");
  // A job Loro doesn't know gets no range, and it says so.
  await expect(row(page, "Pintura de un cuarto").getByTestId("price-guide")).toHaveText("Loro no tiene una guía para este trabajo con esta unidad.");
  await expect(page.getByTestId("guide-caution")).toContainText("tu precio lo decides tú");
  // The whole group went in one question, each job with its number and its unit in words.
  const sent = await asked();
  expect(sent.length).toBe(before + 1);
  expect(JSON.parse(sent.at(-1)!.body).messages[0].content).toMatch(/\d\. Pintura interior \| priced per: one square foot/);
  await expect(painting.getByTestId("guide-group")).toBeDisabled(); // nothing left to ask in this group

  // Tapping an amount fills the price box; nothing is saved until Guardar.
  await guide.getByRole("button", { name: "Usar $4.50 para Pintura interior" }).click();
  await expect(priceOf(page, "Pintura interior")).toHaveValue("4.50");
  await expect(row(page, "Pintura interior")).toHaveAttribute("data-saved", "no");
  // Far under what's typical: Loro says so, and it's still his to decide.
  await priceOf(page, "Pintura interior").fill("1");
  await expect(guide.getByRole("status")).toContainText("muy por debajo de lo típico");
  mkdirSync(OUT, { recursive: true });
  await row(page, "Pintura interior").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/guide.png`, animations: "disabled" });
  // The guide was for that job per square foot: per room, it's gone.
  await row(page, "Pintura interior").locator("select").selectOption("room");
  await expect(row(page, "Pintura interior").getByTestId("price-guide")).toHaveCount(0);

  // What the phone apps get from the same route.
  const api = await call(page, "/api/prices/guide", "POST", { items: [{ description: "Pintura interior", unit: "sqft" }, { description: "Algo raro", unit: "job" }] });
  keep("guide", api.json);
  expect(api.status).toBe(200);
  expect(api.cache).toContain("no-store");
  expect(api.json.guides).toEqual([{ lowCents: 250, highCents: 450, note: "Sube con techos altos y mucha preparación." }, null]);
  expect(api.json.yours).toEqual([{ cents: 300, unit: "sqft", from: "list" }, null]);
  expect(api.json.state).toBe("MD");
});

test("on an invoice line: what's typical for that work, an amount to tap, and it's asked again when the work changes", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await page.getByLabel("O escríbelo aquí").fill("Factura para Ana, pintar la cocina 2200");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();
  const item = page.getByTestId("item");
  const price = item.getByLabel("Precio", { exact: true });
  await expect(price).toHaveValue("2200");
  const guide = item.getByTestId("line-guide");
  await guide.getByTestId("line-guide-ask").click();
  await expect(guide).toContainText("Lo típico: $1,800–$3,200 en MD. Sube con gabinetes y reparaciones de pared.");
  await expect(guide).toContainText("tu precio lo decides tú");
  await expect(guide.getByRole("status")).toHaveCount(0); // $2,200 is within reason: nothing to say
  await guide.getByRole("button", { name: "Usar $2,500.00" }).click();
  await expect(price).toHaveValue("2500");
  await price.fill("500");
  await expect(guide.getByRole("status")).toContainText("muy por debajo de lo típico");
  mkdirSync(OUT, { recursive: true });
  await item.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/line-guide.png`, animations: "disabled" });
  // Never in the way: he can still go on with his own price.
  await expect(page.getByRole("button", { name: "Siguiente" })).toBeEnabled();
  // Another job is another question.
  await item.getByLabel("Descripción").fill("Pintar la cocina y el pasillo");
  await expect(guide.getByTestId("line-guide-ask")).toBeVisible();
});
