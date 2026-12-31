import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { hashPassword } from "../lib/auth";
import { db, OWNER, resetDb, signIn } from "./helpers";

// What the native iPhone app reads as JSON (who am I, the documents list, one document, the clients),
// and the "embedded" look of web pages opened inside its web view: only the content, no bars.

test.describe.configure({ mode: "serial" });

const BASE = "http://127.0.0.1:3100";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ROUTES = ["/api/me", "/api/app/documents", "/api/app/documents/00000000-0000-4000-8000-000000000000", "/api/app/clients"];

const call = (page: Page, url: string, method: string, data?: object) =>
  page.evaluate(async ([u, m, body]) => {
    const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, [url, method, data] as const);

/** A signed-in GET, as the app makes it: the session cookie and nothing else. */
const get = (page: Page, url: string) =>
  page.evaluate(async (u) => {
    const r = await fetch(u, { cache: "no-store" });
    return { status: r.status, json: await r.json().catch(() => null), cache: r.headers.get("cache-control") ?? "" };
  }, url);

/** Keeps one real answer of each route in test-results/native-api/, for whoever writes the app's side. */
function keep(name: string, json: unknown) {
  mkdirSync("test-results/native-api", { recursive: true });
  writeFileSync(`test-results/native-api/${name}.json`, JSON.stringify(json, null, 2));
}

const draft = (kind: "invoice" | "estimate", customer: { name: string; company: string; email: string; phone: string }, items: { description: string; quantity: number; unitPriceCents: number }[]) => ({
  kind, lang: "es", customer,
  business: { name: "Pintura Hernández", phone: "301-555-0199" },
  items: items.map((i) => ({ ...i, source: "said" })),
  state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true } },
});

const isBucket = (v: unknown): boolean => {
  const b = v as { count?: unknown; cents?: unknown };
  return Boolean(b) && Number.isInteger(b.count) && Number.isInteger(b.cents);
};

/** A second business with its own owner, to prove nobody reads another account's documents. */
async function addOtherBusiness(): Promise<{ email: string; password: string }> {
  const who = { email: "otra@example.com", password: "Prueba2026" };
  const sql = db();
  const [a] = await sql`insert into accounts (name, plan) values ('Otra Empresa', 'comped') returning id`;
  const [u] = await sql`insert into users (email, name, password_hash, tour_done_at) values (${who.email}, 'Marta Otra', ${await hashPassword(who.password)}, now()) returning id`;
  await sql`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
  await sql`insert into settings (account_id, onboarded, voice_on, lang) values (${a.id}, true, false, 'es')`;
  await sql.end();
  return who;
}

async function newPage(browser: Browser, opts: { userAgent?: string; viewport?: { width: number; height: number } } = {}) {
  const ctx = await browser.newContext({ baseURL: BASE, locale: "es-US", storageState: "e2e/intro-seen.json", ...opts });
  return { ctx, page: await ctx.newPage() };
}

let estimateId = "";
let invoiceId = "";

test.beforeAll(async () => {
  await resetDb();
});

test("signed out, every new route answers 401 signed_out", async ({ browser }) => {
  // No cookie at all: proxy.ts answers. A cookie that looks like a session but isn't one: the route answers.
  const none = await browser.newContext({ baseURL: BASE });
  const stale = await browser.newContext({ baseURL: BASE });
  await stale.addCookies([{ name: "loro_session", value: "a".repeat(43), url: BASE }]);
  for (const ctx of [none, stale]) {
    for (const url of ROUTES) {
      const r = await ctx.request.get(url);
      expect(r.status(), url).toBe(401);
      expect(await r.json(), url).toEqual({ error: "signed_out" });
    }
  }
  await none.close();
  await stale.close();
});

test("GET /api/me says who is signed in, their plan, settings, flags, use and counts", async ({ page }) => {
  await signIn(page);

  // An estimate left as a draft, and an invoice marked sent: what the other tests read.
  const est = await call(page, "/api/documents", "POST", draft("estimate", { name: "Ana López", company: "", email: "ana@example.com", phone: "3015550100" },
    [{ description: "Remodelación de baño", quantity: 1, unitPriceCents: 2_500_000 }, { description: "Azulejo porcelanato", quantity: 120, unitPriceCents: 1_200 }]));
  expect(est.status).toBe(200);
  estimateId = est.json.id;
  const inv = await call(page, "/api/documents", "POST", draft("invoice", { name: "Juan Pérez", company: "Pérez & Hijos", email: "juan@example.com", phone: "3015550111" },
    [{ description: "Pintura de cocina", quantity: 1, unitPriceCents: 120_000 }]));
  expect(inv.status).toBe(200);
  invoiceId = inv.json.id;
  expect((await call(page, `/api/documents/${invoiceId}/status`, "POST", { status: "sent" })).status).toBe(200);

  const me = await get(page, "/api/me");
  expect(me.status).toBe(200);
  expect(me.cache).toContain("no-store");
  keep("me", me.json);
  expect(Object.keys(me.json).sort()).toEqual(["account", "counts", "flags", "settings", "tourDone", "usage", "user"]);

  expect(me.json.user).toEqual({ id: expect.stringMatching(UUID), name: OWNER.name, email: OWNER.email, isAdmin: false, role: "owner" });
  // The account's name is the business name the documents above saved; the plan is the test's "comped".
  expect(me.json.account).toEqual({ id: expect.stringMatching(UUID), name: expect.any(String), plan: "comped", planName: "Cortesía", status: "active", trialDaysLeft: null });
  expect(me.json.flags).toEqual({ ai: true, voice: true, transcribe: true, email: true, sms: true, demo: false });
  expect(me.json.usage).toEqual({ documents: 2, ai: 0, documentsLimit: null, aiLimit: null });
  expect(me.json.counts).toEqual({ clients: 2, prices: 3, whatsappLinked: false });
  expect(me.json.tourDone).toBe(true);

  // The whole Settings object, typed the way the app decodes it.
  const s = me.json.settings;
  expect(s).toMatchObject({ lang: "es", onboarded: true, name: "Pintura Hernández", state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true } }, voiceOn: false, country: expect.any(String), stripeReady: false, hasLogo: false });
  for (const k of ["name", "ownerName", "address", "phone", "email", "website", "state", "country", "voiceGender", "voiceName", "trade"]) expect(typeof s[k], k).toBe("string");
  for (const k of ["hasLogo", "taxEnabled", "onboarded", "voiceOn", "stripeReady"]) expect(typeof s[k], k).toBe("boolean");
  for (const k of ["taxRate", "dueDays", "reminderDays"]) expect(typeof s[k], k).toBe("number");
  // Nothing about the session leaves the server.
  expect(JSON.stringify(me.json)).not.toMatch(/sessionId|password/i);

  // The language is the account's: switch it and the plan's name follows.
  expect((await call(page, "/api/settings", "POST", { lang: "en" })).status).toBe(200);
  const en = await get(page, "/api/me");
  expect(en.json.settings.lang).toBe("en");
  expect(en.json.account.planName).toBe("Courtesy");
  expect((await call(page, "/api/settings", "POST", { lang: "es" })).status).toBe(200);
});

test("GET /api/app/documents lists rows with the numbers above them, and filters", async ({ page }) => {
  await signIn(page);
  const all = await get(page, "/api/app/documents");
  expect(all.status).toBe(200);
  expect(all.cache).toContain("no-store");
  keep("documents", all.json);
  expect(Object.keys(all.json).sort()).toEqual(["docs", "page", "pageSize", "total", "totals"]);
  expect(all.json).toMatchObject({ total: 2, page: 1, pageSize: 50 });

  const t = all.json.totals;
  expect(Object.keys(t).sort()).toEqual(["collected", "drafts", "estimatesAccepted", "estimatesOpen", "overdue", "owed"]);
  for (const k of ["owed", "overdue", "collected", "estimatesOpen", "estimatesAccepted"]) expect(isBucket(t[k]), k).toBe(true);
  expect(t).toEqual({ owed: { count: 1, cents: 120_000 }, overdue: { count: 0, cents: 0 }, collected: { count: 0, cents: 0 }, drafts: 1, estimatesOpen: { count: 0, cents: 0 }, estimatesAccepted: { count: 0, cents: 0 } });

  // Newest first; every row has every key, typed.
  expect(all.json.docs).toHaveLength(2);
  for (const row of all.json.docs) {
    expect(Object.keys(row).sort()).toEqual(["customer", "dueDate", "id", "issueDate", "kind", "number", "overdue", "scheduledChannel", "scheduledSendAt", "status", "summary", "totalCents", "viewCount"]);
    // Nothing is waiting to be sent later.
    expect(row.scheduledSendAt).toBeNull();
    expect(row.scheduledChannel).toBeNull();
    expect(row.id).toMatch(UUID);
    expect(row.issueDate).toMatch(DAY);
    expect(row.dueDate).toMatch(DAY);
    expect(Number.isInteger(row.totalCents)).toBe(true);
    expect(typeof row.overdue).toBe("boolean");
    expect(Number.isInteger(row.viewCount)).toBe(true);
  }
  expect(all.json.docs[0]).toMatchObject({ id: invoiceId, number: "F-0001", kind: "invoice", status: "sent", customer: "Juan Pérez · Pérez & Hijos", summary: "Pintura de cocina", totalCents: 120_000, overdue: false, viewCount: 0 });
  expect(all.json.docs[1]).toMatchObject({ id: estimateId, number: "P-0001", kind: "estimate", status: "draft", customer: "Ana López", summary: "Remodelación de baño, Azulejo porcelanato", totalCents: 2_644_000 });

  // kind, status and search narrow the list; the numbers above stay the whole business's.
  const estimates = await get(page, "/api/app/documents?kind=estimate");
  expect(estimates.json.total).toBe(1);
  expect(estimates.json.docs.map((d: { kind: string }) => d.kind)).toEqual(["estimate"]);
  expect(estimates.json.totals).toEqual(t);
  const invoices = await get(page, "/api/app/documents?kind=invoice");
  expect(invoices.json.docs.map((d: { id: string }) => d.id)).toEqual([invoiceId]);
  expect((await get(page, "/api/app/documents?status=draft")).json.docs.map((d: { id: string }) => d.id)).toEqual([estimateId]);
  expect((await get(page, "/api/app/documents?kind=estimate&status=sent")).json).toMatchObject({ total: 0, docs: [] });
  expect((await get(page, "/api/app/documents?q=azulejo")).json.docs.map((d: { id: string }) => d.id)).toEqual([estimateId]);
  expect((await get(page, "/api/app/documents?q=p%C3%A9rez")).json.docs.map((d: { id: string }) => d.id)).toEqual([invoiceId]);
  // A page past the end is empty but still says how many there are; nonsense is ignored, not an error.
  expect((await get(page, "/api/app/documents?page=2")).json).toMatchObject({ total: 2, page: 2, docs: [] });
  const odd = await get(page, "/api/app/documents?kind=banana&status=nope&period=century&page=-3");
  expect(odd.status).toBe(200);
  expect(odd.json).toMatchObject({ total: 2, page: 1 });

  // Send the estimate and collect the invoice: the numbers move, in every period.
  expect((await call(page, `/api/documents/${estimateId}/status`, "POST", { status: "sent" })).status).toBe(200);
  expect((await call(page, `/api/documents/${invoiceId}/status`, "POST", { status: "paid" })).status).toBe(200);
  for (const period of ["", "?period=30", "?period=90", "?period=year"]) {
    const after = await get(page, `/api/app/documents${period}`);
    expect(after.json.totals, period).toEqual({ owed: { count: 0, cents: 0 }, overdue: { count: 0, cents: 0 }, collected: { count: 1, cents: 120_000 }, drafts: 0, estimatesOpen: { count: 1, cents: 2_644_000 }, estimatesAccepted: { count: 0, cents: 0 } });
  }
  expect((await call(page, `/api/documents/${estimateId}/status`, "POST", { status: "accepted" })).status).toBe(200);
  expect((await get(page, "/api/app/documents")).json.totals).toMatchObject({ estimatesOpen: { count: 0, cents: 0 }, estimatesAccepted: { count: 1, cents: 2_644_000 } });
  // Back to an open invoice for the tests below.
  expect((await call(page, `/api/documents/${invoiceId}/status`, "POST", { status: "sent" })).status).toBe(200);
});

test("GET /api/app/documents/<id> returns the document, its history and how it can be sent", async ({ page, browser }) => {
  await signIn(page);
  const r = await get(page, `/api/app/documents/${invoiceId}`);
  expect(r.status).toBe(200);
  expect(r.cache).toContain("no-store");
  keep("document", r.json);
  expect(Object.keys(r.json).sort()).toEqual(["amountDueCents", "doc", "emailReady", "events", "followUps", "lateFeeCents", "projectId", "publicUrl", "smsReady", "whatsappLoro", "whatsappShare"]);
  // Loro's follow-ups for it, worked out on the server: on, none sent yet, and the next one's day and reason.
  expect(Object.keys(r.json.followUps).sort()).toEqual(["next", "on", "sent"]);
  expect(r.json.followUps).toMatchObject({ on: true, sent: 0 });
  expect(r.json.followUps.next === null || (DAY.test(r.json.followUps.next.on) && typeof r.json.followUps.next.kind === "string")).toBe(true);
  // The switch and the list of what was sent stay on the server; when it's scheduled is on the document.
  expect("followUpsOn" in r.json.doc || "followUpsSent" in r.json.doc).toBe(false);
  expect(r.json.doc).toMatchObject({ scheduledSendAt: null, scheduledChannel: null });

  const d = r.json.doc;
  expect(d).toMatchObject({
    id: invoiceId, kind: "invoice", number: "F-0001", status: "sent", lang: "es", state: "MD", taxRate: 0,
    customer: { name: "Juan Pérez", company: "Pérez & Hijos", email: "juan@example.com", phone: "+13015550111" },
    items: [{ description: "Pintura de cocina", quantity: 1, unitPriceCents: 120_000, source: "said" }],
    subtotalCents: 120_000, taxCents: 0, totalCents: 120_000, reminderDays: 7, lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true } }, notes: "", jobAddress: "", viewCount: 0,
  });
  // Where the work is done: always a string on the app's document, "" when there is none.
  expect(typeof d.jobAddress).toBe("string");
  expect("accountId" in d).toBe(false);
  // Every part the app's Doc needs is there and typed, down to the six lines of the business.
  for (const k of ["name", "ownerName", "address", "phone", "email", "website"]) expect(typeof d.business[k], `business.${k}`).toBe("string");
  expect(d.business.name).toBe("Pintura Hernández");
  expect(d.issueDate).toMatch(DAY);
  expect(d.dueDate).toMatch(DAY);
  expect(d.publicToken).toMatch(/^[A-Za-z0-9_-]{20,40}$/);
  for (const k of ["sentAt", "paidAt", "acceptedAt", "lastViewedAt", "paidVia"]) expect(d[k] === null || typeof d[k] === "string", k).toBe(true);

  // History: newest first, each line already in the account's language.
  expect(r.json.events.length).toBeGreaterThan(0);
  for (const e of r.json.events) {
    expect(Object.keys(e).sort()).toEqual(["at", "kind", "text"]);
    expect(typeof e.kind).toBe("string");
    expect(e.text.trim()).toBe(e.text);
    expect(e.text.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(e.at))).toBe(false);
  }
  expect(r.json.events.at(-1)).toMatchObject({ kind: "created", text: "Creada F-0001" });

  expect(r.json.publicUrl).toBe(`${BASE}/i/${d.publicToken}`);
  const share = new URL(r.json.whatsappShare);
  expect(share.origin + share.pathname).toBe("https://wa.me/13015550111");
  expect(share.searchParams.get("text")).toContain(`factura F-0001 de Pintura Hernández`);
  expect(share.searchParams.get("text")).toContain(r.json.publicUrl);
  expect(r.json).toMatchObject({ emailReady: true, smsReady: true, whatsappLoro: false, projectId: null, amountDueCents: 120_000, lateFeeCents: 0 });

  // The same lines in English once the account's language changes.
  expect((await call(page, "/api/settings", "POST", { lang: "en" })).status).toBe(200);
  expect((await get(page, `/api/app/documents/${invoiceId}`)).json.events.at(-1).text).toBe("Created F-0001");
  expect((await call(page, "/api/settings", "POST", { lang: "es" })).status).toBe(200);

  // An accepted estimate: nothing is owed on it, and no project was made from it yet.
  const est = await get(page, `/api/app/documents/${estimateId}`);
  expect(est.status).toBe(200);
  expect(est.json.doc).toMatchObject({ kind: "estimate", number: "P-0001", status: "accepted", totalCents: 2_644_000 });
  expect(est.json.doc.items).toHaveLength(2);
  expect(est.json).toMatchObject({ projectId: null, amountDueCents: 0, lateFeeCents: 0 });

  // An id nobody has, something that isn't an id, and another business's document: all a plain 404.
  for (const id of ["00000000-0000-4000-8000-000000000000", "nope", "1%27%20or%20%271%27=%271"]) {
    const missing = await get(page, `/api/app/documents/${id}`);
    expect(missing.status, id).toBe(404);
    expect(missing.json, id).toEqual({ error: "not_found" });
  }
  const other = await newPage(browser);
  await signIn(other.page, await addOtherBusiness());
  const theirs = await call(other.page, "/api/documents", "POST", draft("invoice", { name: "Carla Ruiz", company: "", email: "carla@example.com", phone: "" }, [{ description: "Trabajo ajeno", quantity: 1, unitPriceCents: 55_500 }]));
  expect(theirs.status).toBe(200);
  expect((await get(other.page, `/api/app/documents/${theirs.json.id}`)).status).toBe(200);
  const peek = await get(page, `/api/app/documents/${theirs.json.id}`);
  expect(peek.status).toBe(404);
  expect(peek.json).toEqual({ error: "not_found" });
  // And the other business sees none of the first one's: not its documents, not its clients, not its numbers.
  expect((await get(other.page, `/api/app/documents/${invoiceId}`)).status).toBe(404);
  const theirList = await get(other.page, "/api/app/documents");
  expect(theirList.json.docs.map((x: { id: string }) => x.id)).toEqual([theirs.json.id]);
  expect(theirList.json.totals.estimatesAccepted).toEqual({ count: 0, cents: 0 });
  expect((await get(other.page, "/api/app/clients")).json.clients.map((c: { name: string }) => c.name)).toEqual(["Carla Ruiz"]);
  expect((await get(other.page, "/api/me")).json).toMatchObject({ user: { name: "Marta Otra", email: "otra@example.com" }, account: { name: "Otra Empresa" }, counts: { clients: 1, prices: 1 } });
  await other.ctx.close();
});

test("GET /api/app/clients lists every client with what they owe", async ({ page }) => {
  await signIn(page);
  const r = await get(page, "/api/app/clients");
  expect(r.status).toBe(200);
  expect(r.cache).toContain("no-store");
  keep("clients", r.json);
  expect(Object.keys(r.json)).toEqual(["clients"]);
  expect(r.json.clients).toHaveLength(2);
  for (const c of r.json.clients) {
    expect(Object.keys(c).sort()).toEqual(["company", "documents", "email", "id", "name", "owedCents", "paidCents", "phone", "projects"]);
    expect(c.id).toMatch(UUID);
    for (const k of ["name", "company", "email", "phone"]) expect(typeof c[k], k).toBe("string");
    for (const k of ["projects", "documents", "owedCents", "paidCents"]) expect(Number.isInteger(c[k]), k).toBe(true);
  }
  // By name: Ana (an accepted estimate, nothing owed), then Juan (one invoice sent).
  expect(r.json.clients[0]).toMatchObject({ name: "Ana López", company: "", email: "ana@example.com", phone: "+13015550100", projects: 0, documents: 1, owedCents: 0, paidCents: 0 });
  expect(r.json.clients[1]).toMatchObject({ name: "Juan Pérez", company: "Pérez & Hijos", email: "juan@example.com", phone: "+13015550111", projects: 0, documents: 1, owedCents: 120_000, paidCents: 0 });
});

test("the job address: saved with the document, on the app's document, and kept by a save that doesn't send it", async ({ page }) => {
  await signIn(page);
  const JUAN = { name: "Juan Pérez", company: "Pérez & Hijos", email: "juan@example.com", phone: "301-555-0111" };
  const body = draft("invoice", JUAN, [{ description: "Pintura de sala", quantity: 1, unitPriceCents: 90_000 }]);
  const at = "12345 Old Georgetown Road, Apartment 1204, North Bethesda, MD 20852";
  const made = await call(page, "/api/documents", "POST", { ...body, jobAddress: `  12345 Old Georgetown Road,\n Apartment 1204,  North Bethesda, MD 20852 ` });
  expect(made.status).toBe(200);
  const id = String(made.json!.id);
  const address = async () => (await get(page, `/api/app/documents/${id}`)).json.doc.jobAddress;
  // One clean line, as the server keeps it.
  expect(await address()).toBe(at);
  keep("document-with-job-address", (await get(page, `/api/app/documents/${id}`)).json);
  // The builds already out send the whole document without the key: nothing is wiped.
  expect((await call(page, `/api/documents/${id}`, "PUT", { ...body, notes: "Garantía de 1 año" })).status).toBe(200);
  expect(await address()).toBe(at);
  expect((await get(page, `/api/app/documents/${id}`)).json.doc.notes).toBe("Garantía de 1 año");
  // A new one replaces it; an empty string clears it.
  expect((await call(page, `/api/documents/${id}`, "PUT", { ...body, jobAddress: "4500 Georgia Avenue, Washington" })).status).toBe(200);
  expect(await address()).toBe("4500 Georgia Avenue, Washington");
  expect((await call(page, `/api/documents/${id}`, "PUT", { ...body, jobAddress: "" })).status).toBe(200);
  expect(await address()).toBe("");
  // The client search carries the client's own saved address (here none), for the one-tap offer.
  const found = await get(page, "/api/customers?q=juan");
  expect(found.json).toHaveLength(1);
  expect(found.json[0]).toMatchObject({ name: "Juan Pérez", address: "" });
});

test("GET /api/me tells the app when the setup questions still have to be answered", async ({ page }) => {
  await resetDb({ onboarded: false, admin: true });
  await signIn(page);
  const me = await get(page, "/api/me");
  expect(me.status).toBe(200);
  expect(me.json.settings.onboarded).toBe(false);
  expect(me.json.user).toMatchObject({ name: OWNER.name, isAdmin: true, role: "owner" });
  expect(me.json.counts).toEqual({ clients: 0, prices: 0, whatsappLinked: false });
  expect((await get(page, "/api/app/documents")).json).toMatchObject({ total: 0, docs: [], totals: { drafts: 0, owed: { count: 0, cents: 0 } } });
  expect((await get(page, "/api/app/clients")).json).toEqual({ clients: [] });
});

test("inside the native app's web view a page shows only its content", async ({ browser }) => {
  await resetDb();
  mkdirSync("test-results", { recursive: true });
  const phone = { width: 393, height: 852 };
  const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

  // A project to look at, made the way the app's own screens make one.
  const seed = await newPage(browser, { viewport: phone });
  await signIn(seed.page);
  const proj = await call(seed.page, "/api/projects", "POST", {
    name: "Remodelación de baño", description: "Baño principal completo", customer: { name: "Ana López", company: "", email: "ana@example.com", phone: "3015550100" },
    totalCents: 2_500_000, lang: "es", estimateId: null, planSource: "template",
    plan: [
      { name: "Anticipo", sharePercent: 10, days: 1, steps: ["Estimado aceptado y fecha de inicio acordada"] },
      { name: "Trabajo principal", sharePercent: 70, days: 7, steps: ["Plomería", "Azulejo"] },
      { name: "Entrega final", sharePercent: 20, days: 1, steps: ["Recorrido final"] },
    ],
  });
  expect(proj.status).toBe(200);

  // A normal phone browser (and the old Capacitor app, whose User-Agent is the phone's own): the bars are there.
  await seed.page.goto("/projects");
  await expect(seed.page.getByText("Remodelación de baño").first()).toBeVisible();
  await expect(seed.page.locator("header.topbar")).toBeVisible();
  await expect(seed.page.locator("nav.rail")).toBeVisible();
  await expect(seed.page.getByTestId("open-drawer")).toBeVisible();
  await expect(seed.page.getByTestId("loro-fab")).toBeVisible();
  expect(await seed.page.evaluate(() => document.documentElement.classList.contains("embedded"))).toBe(false);
  const normalTop = await seed.page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingTop));
  expect(normalTop).toBeGreaterThan(50);
  await seed.page.waitForTimeout(450); // the page's rise-in has finished
  await seed.page.screenshot({ path: "test-results/embedded-projects-browser.png" });
  await seed.ctx.close();

  // The native app's web view: same pages, same session rules, its own word in the User-Agent.
  const app = await newPage(browser, { viewport: phone, userAgent: `${SAFARI} LoroNative/1 (iOS)` });
  const errors: string[] = [];
  app.page.on("pageerror", (e) => errors.push(e.message));
  app.page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await signIn(app.page);
  for (const [name, url] of [["projects", "/projects"], ["project", `/projects/${proj.json.id}`], ["settings", "/settings"], ["estimator", "/estimator"], ["account", "/account"]] as const) {
    await app.page.goto(url);
    await expect(app.page.locator("main")).toBeVisible();
    expect(await app.page.evaluate(() => document.documentElement.classList.contains("embedded")), url).toBe(true);
    await expect(app.page.locator("header.topbar"), url).toBeHidden();
    await expect(app.page.locator("nav.rail"), url).toBeHidden();
    await expect(app.page.getByTestId("open-drawer"), url).toBeHidden();
    await expect(app.page.getByTestId("loro-fab"), url).toBeHidden();
    await expect(app.page.getByTestId("loro-panel"), url).toBeHidden();
    await app.page.waitForLoadState("networkidle").catch(() => {});
    await app.page.waitForTimeout(350); // the page's rise-in has finished
    // The room the bars took is given back: the content starts at the top and nothing runs off the side.
    const box = await app.page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const main = document.querySelector("main")!.getBoundingClientRect();
      return { top: parseFloat(body.paddingTop), bottom: parseFloat(body.paddingBottom), left: parseFloat(body.paddingLeft), mainTop: main.top + window.scrollY, overflow: document.documentElement.scrollWidth - window.innerWidth };
    });
    expect(box, url).toMatchObject({ top: 0, bottom: 0, left: 0 });
    expect(box.mainTop, url).toBeLessThan(2);
    expect(box.overflow, url).toBeLessThanOrEqual(0);
    await app.page.screenshot({ path: `test-results/embedded-${name}.png` });
  }
  // The end of a long page: nothing is left hanging where the tab rail used to be.
  await app.page.goto("/settings");
  await app.page.waitForLoadState("networkidle").catch(() => {});
  for (let i = 0; i < 2; i++) {
    await app.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await app.page.waitForTimeout(350);
  }
  await app.page.screenshot({ path: "test-results/embedded-settings-end.png" });
  await app.page.goto("/projects");
  await expect(app.page.getByText("Remodelación de baño").first()).toBeVisible();
  // React woke the page up without complaining about the class the script added.
  expect(errors.filter((e) => /hydrat|did not match|minified react error/i.test(e))).toEqual([]);
  // The class is there from the first paint, not added after the page wakes up: it's in place
  // before any of the page's own scripts have run.
  const early = await app.ctx.newPage();
  await early.route("**/_next/static/**/*.js", (route) => route.abort());
  await early.goto("/projects", { waitUntil: "domcontentloaded" });
  expect(await early.evaluate(() => document.documentElement.classList.contains("embedded"))).toBe(true);
  await expect(early.locator("header.topbar")).toBeHidden();
  await app.ctx.close();
});
