import { expect, test, type Browser, type Page } from "@playwright/test";
import { hashPassword } from "../lib/auth";
import { db, OWNER, resetDb, signIn, skipIntro } from "./helpers";

// Getting ready for real testers (Dec 24): support tickets from Más → Soporte answered in the
// console, the terms of service, the 14-day trial in the sign-up, and the console's AI quality and
// activity pages counting a job made through the real routes (the model is e2e/fake-services.mjs).

test.describe.configure({ mode: "serial" });

const BASE = "http://127.0.0.1:3100";
const FAKE = "http://127.0.0.1:3199";
const ADMIN = { email: "alma@example.com", password: "Admin2026x", name: "Alma Admin" };
const APP = { "User-Agent": "LoroNative/1 (iOS)", "X-App-Version": "1.3 (51)" };

type Call = { url: string; body: string };
const emailsTo = async (to: string) =>
  ((await (await fetch(`${FAKE}/_calls`)).json()) as Call[])
    .filter((c) => c.url === "/emails")
    .map((c) => JSON.parse(c.body) as { to: string[]; subject: string; text: string })
    .filter((e) => e.to[0] === to);

const call = (page: Page, url: string, method: string, data?: object) =>
  page.evaluate(async ([u, m, body]) => {
    const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, [url, method, data] as const);

/**
 * A request the way the iPhone app makes it: this person's session, the app's User-Agent and its
 * version. (The session cookie is "Secure"; the browser keeps it on 127.0.0.1, so it is read from there.)
 */
async function asApp(page: Page, method: "GET" | "POST", path: string, data?: object): Promise<{ status: number; json: Record<string, unknown> }> {
  const session = (await page.context().cookies()).find((c) => c.name === "loro_session");
  const r = await fetch(`${BASE}${path}`, {
    method, headers: { ...APP, Cookie: `loro_session=${session?.value ?? ""}`, ...(data ? { "Content-Type": "application/json" } : {}) }, body: data ? JSON.stringify(data) : undefined,
  });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, unknown> };
}

/** A contractor (José, not an admin) with a named business, and a platform admin with her own account. */
async function seed(): Promise<{ jose: string; admin: string }> {
  const jose = await resetDb({ settings: { business_name: "Pintura Hernández" } });
  const sql = db();
  const [a] = await sql`insert into accounts (name, plan) values ('Loro', 'comped') returning id`;
  const [u] = await sql`insert into users (email, name, password_hash, is_admin, tour_done_at)
    values (${ADMIN.email}, ${ADMIN.name}, ${await hashPassword(ADMIN.password)}, true, now()) returning id`;
  await sql`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
  await sql`insert into settings (account_id, business_name, onboarded, voice_on, lang) values (${a.id}, 'Loro', false, false, 'es')`;
  await sql.end();
  return { jose, admin: String(a.id) };
}

async function signedIn(browser: Browser, who: { email: string; password: string }): Promise<Page> {
  const ctx = await browser.newContext({ baseURL: BASE, locale: "es-US", storageState: "e2e/intro-seen.json" });
  const page = await ctx.newPage();
  await signIn(page, who);
  return page;
}

test("a person writes to support from Más, the team answers in the console, and he sees the answer", async ({ browser }) => {
  await seed();
  const jose = await signedIn(browser, OWNER);
  await jose.goto("/more");
  await jose.getByTestId("more-support").click();
  await expect(jose).toHaveURL(/\/support$/);
  await expect(jose.getByRole("heading", { name: "Soporte", exact: true })).toBeVisible();
  await expect(jose.getByRole("heading", { name: "Cuéntanos qué pasó" })).toBeVisible();
  await expect(jose.getByText("Todavía no nos has escrito.")).toBeVisible();
  // Too short to send.
  const send = jose.getByRole("button", { name: "Enviar" });
  await jose.getByLabel("Tu mensaje").fill("hola");
  await expect(send).toBeDisabled();
  await jose.getByTestId("topic-question").click();
  await jose.getByLabel("Tu mensaje").fill("¿Cómo le cambio el logo a mis facturas?\nNo encuentro dónde.");
  await send.click();
  await expect(jose.getByTestId("support-sent")).toHaveText("Recibido. Te respondemos aquí mismo.");
  const mine = jose.getByTestId("support-tickets").locator("li");
  await expect(mine).toHaveCount(1);
  await expect(mine.first()).toContainText("Pregunta");
  await expect(mine.first()).toContainText("¿Cómo le cambio el logo a mis facturas?");
  await expect(mine.first()).toContainText("Abierto");
  const number = /S-\d{4}/.exec(await mine.first().innerText())![0];

  // What was saved: who, his business, the website, the topic.
  const sql = db();
  const [t] = await sql`select t.topic, t.platform, t.status, u.email, s.business_name from support_tickets t
    join users u on u.id = t.user_id join settings s on s.account_id = t.account_id`;
  expect(t).toMatchObject({ topic: "question", platform: "web", status: "open", email: OWNER.email, business_name: "Pintura Hernández" });
  await sql.end();
  // The team hears about it by email (email is connected in these tests).
  await expect.poll(async () => (await emailsTo(ADMIN.email)).filter((e) => e.subject.includes(number)).length).toBe(1);
  const heads = (await emailsTo(ADMIN.email)).find((e) => e.subject.includes(number))!;
  expect(heads.subject).toBe(`🛟 Soporte ${number}: Pintura Hernández`);
  expect(heads.text).toContain("¿Cómo le cambio el logo a mis facturas?");
  expect(heads.text).toContain("/admin/support");

  // The admin reads it in the console and answers.
  const alma = await signedIn(browser, ADMIN);
  await alma.goto("/admin");
  await alma.getByTestId("admin-tab-support").click();
  await expect(alma).toHaveURL(/\/admin\/support$/);
  const card = alma.locator(`[data-ticket="${number}"]`);
  await expect(card).toContainText("José Hernández");
  await expect(card).toContainText("Pintura Hernández");
  await expect(card).toContainText("Sitio web");
  await expect(card.getByTestId("ticket-message")).toContainText("No encuentro dónde.");
  await expect(card).toHaveAttribute("data-status", "open");
  await card.getByLabel("Tu respuesta").fill("En Ajustes del negocio, arriba: toca «Subir logo».");
  await card.getByTestId("ticket-answer").click();
  await expect(card).toHaveAttribute("data-status", "answered");
  await expect(card).toContainText("En Ajustes del negocio, arriba: toca «Subir logo».");
  await expect(alma.getByRole("link", { name: /Respondidos · 1/ })).toBeVisible();

  // He is told by email, and sees the answer under his message.
  await expect.poll(async () => (await emailsTo(OWNER.email)).filter((e) => e.subject.includes(number)).length).toBe(1);
  const told = (await emailsTo(OWNER.email)).find((e) => e.subject.includes(number))!;
  expect(told.subject).toBe(`Loro te respondió (${number})`);
  expect(told.text).toContain("toca «Subir logo»");
  await jose.reload();
  const answered = jose.getByTestId("support-tickets").locator("li").first();
  await expect(answered).toContainText("Respondido");
  await expect(answered.getByTestId("support-reply")).toContainText("En Ajustes del negocio, arriba: toca «Subir logo».");
  // The apps read the same thing as JSON.
  const list = await call(jose, "/api/support", "GET");
  expect(list.json.tickets).toEqual([{
    id: expect.any(String), number, topic: "question", message: "¿Cómo le cambio el logo a mis facturas?\nNo encuentro dónde.", status: "answered",
    reply: "En Ajustes del negocio, arriba: toca «Subir logo».", createdAt: expect.any(String), answeredAt: expect.any(String),
  }]);

  // Closing it tells nobody again.
  await card.getByTestId("ticket-close").click();
  await expect(card).toHaveAttribute("data-status", "closed");
  expect((await emailsTo(OWNER.email)).filter((e) => e.subject.includes(number))).toHaveLength(1);

  // What the API refuses, and the daily limit.
  expect((await call(jose, "/api/support", "POST", { message: "hey" })).json).toEqual({ error: "message_missing" });
  expect((await call(jose, "/api/support", "POST", { message: "x".repeat(2001) })).json).toEqual({ error: "message_long" });
  // From the iPhone app: the platform, version and screen come with it.
  const fromApp = await asApp(jose, "POST", "/api/support", { message: "La app se cerró al grabar.", topic: "problem", screen: "Grabar", device: "iPhone 15" });
  expect(fromApp.json).toEqual({ ok: true, id: expect.any(String), number: expect.stringMatching(/^S-\d{4}$/) });
  const s2 = db();
  const [app] = await s2`select platform, app_version, screen, device from support_tickets where message = 'La app se cerró al grabar.'`;
  expect(app).toMatchObject({ platform: "ios", app_version: "1.3 (51)", screen: "Grabar", device: "iPhone 15" });
  await s2`insert into support_tickets (account_id, user_id, message) select account_id, user_id, 'relleno ' || g from support_tickets t, generate_series(1, 8) g where t.message = 'La app se cerró al grabar.'`;
  await s2.end();
  const eleventh = await call(jose, "/api/support", "POST", { message: "Uno más de la cuenta" });
  expect([eleventh.status, eleventh.json]).toEqual([429, { error: "too_many" }]);

  await jose.context().close();
  await alma.context().close();
});

test("the terms of service open signed out in both languages and are linked from the door", async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE, locale: "es-US", storageState: "e2e/intro-seen.json" });
  const page = await ctx.newPage();
  await skipIntro(page);
  await page.goto("/login");
  await expect(page.getByTestId("door-legal")).toHaveText("Al continuar aceptas los Términos y la Política de privacidad.");
  await page.getByTestId("door-legal").getByRole("link", { name: "Términos" }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { name: "Términos del servicio" })).toBeVisible();
  await expect(page.locator("main")).toContainText("Actualizado: 24 de diciembre de 2026");
  // The plans' real prices and the trial, and the things a contractor has to know.
  await expect(page.locator("main")).toContainText("prueba gratis de 14 días");
  await expect(page.locator("main")).toContainText("Loro Invoicing, $49 al mes, y Loro CRM, $250 al mes");
  await expect(page.locator("main")).toContainText("Nada le llega a tu cliente hasta que tú lo envías");
  await expect(page.locator("main")).toContainText("Loro no da asesoría legal, contable ni de impuestos");
  await expect(page.getByRole("heading")).toHaveCount(13);

  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/terms\?lang=en$/);
  await expect(page.getByRole("heading", { name: "Terms of service" })).toBeVisible();
  await expect(page.locator("main")).toContainText("Last updated: December 24, 2026");
  await expect(page.locator("main")).toContainText("Loro Invoicing, $49 a month, and Loro CRM, $250 a month");
  await expect(page.locator("main").getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy?lang=en");

  // Linked from the footers of the privacy and support pages too.
  await page.goto("/privacy");
  await expect(page.getByRole("link", { name: "Términos" })).toHaveAttribute("href", "/terms");
  await page.goto("/support?lang=en");
  await expect(page.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms?lang=en");
  // Signed out, the support page is the questions; the form and the API are for people signed in.
  await expect(page.getByTestId("support-form")).toHaveCount(0);
  expect((await ctx.request.get("/api/support")).status()).toBe(401);
  expect((await ctx.request.post("/api/support", { data: { message: "hola a todos" } })).status()).toBe(401);
  await ctx.close();
});

test("the sign-up offers two plans after a 14-day free trial, no free plan, and the new account is on the trial", async ({ browser }) => {
  await seed();
  const sql = db();
  await sql`update platform set signups_open = true`;
  await sql.end();
  const next = (page: Page) => page.getByRole("button", { name: /^(Siguiente|Saltar|Next|Skip)$/ });
  /** The email sign-up up to the plan question. */
  async function toPlans(page: Page, lang: "es" | "en", email: string) {
    await page.goto("/signup?via=email");
    await page.getByTestId(`lang-${lang}`).click();
    await page.getByLabel(lang === "es" ? "Tu nombre" : "Your name").fill("Rosa Díaz");
    await next(page).click();
    await next(page).click();
    await page.getByLabel(lang === "es" ? "Negocio" : "Business").fill("Techos Díaz");
    await next(page).click();
    await page.getByLabel(lang === "es" ? "Celular" : "Cell").fill("(571) 555-0142");
    await next(page).click();
    await page.getByLabel(lang === "es" ? "Tu email" : "Your email").fill(email);
    await page.getByLabel(lang === "es" ? "Contraseña" : "Password", { exact: true }).fill("Prueba2026x");
    await next(page).click();
    await expect(page.getByTestId("signup-wizard")).toHaveAttribute("data-step", "plan");
  }
  const ctx = await browser.newContext({ baseURL: BASE, locale: "es-US", storageState: "e2e/intro-seen.json" });
  const page = await ctx.newPage();

  await toPlans(page, "en", "rosa-en@example.com");
  await expect(page.getByTestId("plan-invoicing-price")).toHaveText("14 days free, then $49 a month");
  await expect(page.getByTestId("plan-crm-price")).toHaveText("14 days free, then $250 a month");
  await expect(page.getByTestId("plan-note")).toHaveText("No card needed. When the trial ends, the Loro team switches your plan on; card payments aren't in the app yet.");

  await toPlans(page, "es", "rosa@example.com");
  await expect(page.locator(".wz-plan")).toHaveCount(2);
  await expect(page.getByTestId("plan-free")).toHaveCount(0);
  await expect(page.getByTestId("signup-wizard")).not.toContainText("para empezar");
  await expect(page.getByTestId("signup-wizard").getByText("Gratis", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("plan-invoicing-price")).toHaveText("14 días gratis, luego $49 al mes");
  await expect(page.getByTestId("plan-crm-price")).toHaveText("14 días gratis, luego $250 al mes");
  await expect(page.getByTestId("plan-note")).toHaveText("Sin tarjeta. Al terminar la prueba, el equipo de Loro activa tu plan; el pago con tarjeta todavía no está en la app.");
  await page.getByTestId("plan-crm").click();
  await next(page).click();
  // The last step links the terms and the privacy policy.
  await expect(page.getByTestId("signup-legal")).toHaveText("Al crear tu cuenta aceptas los Términos y la Política de privacidad.");
  await expect(page.getByTestId("signup-legal").getByRole("link", { name: "Términos" })).toHaveAttribute("href", "/terms");
  await page.getByTestId("wz-whatsapp-no").click();
  await expect(page).toHaveURL(/\/welcome$/);

  const s2 = db();
  const [a] = await s2`select a.plan, a.requested_plan, a.trial_ends_at > now() + interval '13 days 23 hours' as long_enough, a.trial_ends_at <= now() + interval '14 days' as not_longer
    from accounts a join memberships m on m.account_id = a.id join users u on u.id = m.user_id where u.email = 'rosa@example.com'`;
  expect(a).toMatchObject({ plan: "trial", requested_plan: "crm", long_enough: true, not_longer: true });
  // A sign-up is activity the console sees.
  const [act] = await s2`select kind, platform, detail from activity_events where kind = 'signed_up'`;
  expect(act).toMatchObject({ kind: "signed_up", platform: "web", detail: "email" });
  // An app build from before the trial still sends "free": it gets the same trial, with no plan asked for.
  await s2`delete from auth_attempts`;
  const old = await fetch(`${BASE}/api/signup`, {
    method: "POST", headers: { ...APP, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Beto Ruiz", email: "beto@example.com", password: "Prueba2026x", lang: "es", profile: { phone: "5715550143", company: "Beto Roofing", plan: "free", whatsapp: false } }),
  });
  expect(old.status).toBe(200);
  const [b] = await s2`select a.plan, a.requested_plan from accounts a where a.name = 'Beto Roofing'`;
  expect(b).toMatchObject({ plan: "trial", requested_plan: null });
  await s2`update settings set onboarded = true where business_name = 'Techos Díaz'`;
  await s2`update platform set signups_open = false`;
  await s2.end();
  await ctx.close();

  // What she sees about her plan, and what the admin sees.
  const rosa = await signedIn(browser, { email: "rosa@example.com", password: "Prueba2026x" });
  await rosa.goto("/account");
  await expect(rosa.getByTestId("plan-badge")).toHaveText("Prueba gratis");
  await expect(rosa.getByTestId("trial-note")).toContainText("Te quedan 14 días de prueba gratis.");
  const me = await call(rosa, "/api/me", "GET");
  expect(me.json.account).toMatchObject({ plan: "trial", planName: "Prueba gratis", trialDaysLeft: 14 });
  expect(me.json.usage).toMatchObject({ documentsLimit: 150, aiLimit: 500 });
  await rosa.context().close();
  const alma = await signedIn(browser, ADMIN);
  await alma.goto("/admin");
  const row = alma.locator("tr", { hasText: "Techos Díaz" });
  await expect(row).toContainText("Prueba gratis");
  await expect(row.getByTestId("requested-plan")).toHaveText("Pidió Loro CRM");
  await alma.context().close();
});

test("the console counts a job made through the real routes: quality, activity and cost", async ({ browser }) => {
  const { jose: joseAccount } = await seed();
  const jose = await signedIn(browser, OWNER);
  const words = "Factura para Juan, pintar la cocina 2200 y cambiar 3 ventanas";

  // From the iPhone app: it opens, he dictates a job, changes one price, adds a line and saves it.
  expect((await asApp(jose, "GET", "/api/me")).status).toBe(200);
  const parsed = await asApp(jose, "POST", "/api/parse", { transcript: words });
  expect(parsed.status).toBe(200);
  const draft = parsed.json as unknown as { kind: string; items: { description: string; quantity: number; unitPriceCents: number; source: string }[] };
  expect(draft.items.map((i) => [i.description, i.unitPriceCents, i.source])).toEqual([["Pintar la cocina", 220000, "said"], ["Cambiar 3 ventanas", 145000, "suggested"]]);
  const saved = await asApp(jose, "POST", "/api/documents", {
    kind: "invoice", lang: "es", customer: { name: "Juan Pérez", company: "", email: "", phone: "" }, business: { name: "Pintura Hernández", phone: "301-555-0199" },
    items: [
      { ...draft.items[0], unitPriceCents: 250000, source: "typed" },
      { ...draft.items[1], confirmed: true },
      { description: "Materiales", quantity: 1, unitPriceCents: 35000, source: "typed" },
    ],
    state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true } }, transcript: words,
  });
  expect(saved.status).toBe(200);
  // He thanks Loro out loud: talk, answered at once.
  const thanks = await asApp(jose, "POST", "/api/voice/turn", { said: "gracias Loro" });
  expect(thanks.json).toEqual({ intent: "chat", say: "¡De nada!" });
  // And from the website: another job, which he doesn't save.
  const second = await call(jose, "/api/parse", "POST", { transcript: "Factura para Ana, pinté la sala 900" });
  expect(second.status).toBe(200);
  expect(second.json.say).toContain("la pintura de la sala");

  // The records are written after each answer goes out: wait for them.
  const sql = db();
  await expect.poll(async () => (await sql`select count(*)::int as n from ai_events`)[0].n).toBe(3);
  await expect.poll(async () => (await sql`select count(*)::int as n from ai_events where document_id is not null`)[0].n).toBe(1);
  const rows = await sql`select task, surface, model, result, attempts, say_ok, input_tokens > 0 as counted, transcript from ai_events order by id`;
  expect(rows.map((r) => [r.task, r.surface, r.model, r.result, r.attempts, r.say_ok, r.counted, r.transcript])).toEqual([
    ["parse", "ios", "claude-sonnet-5-5", "ok", 1, null, true, words],
    ["voice_turn_reading", "ios", "claude-haiku-5-5", "ok", 1, null, true, null],
    ["parse", "web", "claude-sonnet-5-5", "ok", 1, true, true, "Factura para Ana, pinté la sala 900"],
  ]);
  await expect.poll(async () => (await sql`select count(*)::int as n from events where kind = 'created' and platform = 'ios'`)[0].n).toBe(1);
  await sql.end();

  // Someone who isn't a platform admin gets nothing of the console: pages are a plain 404, the APIs too.
  for (const path of ["/admin/support", "/admin/quality", "/admin/activity"]) {
    const res = await jose.goto(path);
    expect(res?.status(), path).toBe(404);
  }
  expect((await call(jose, "/api/admin/support", "GET")).status).toBe(404);
  expect((await call(jose, "/api/admin/support/00000000-0000-4000-8000-000000000000", "POST", { reply: "hola" })).status).toBe(404);
  expect((await call(jose, "/api/admin/reviews/1", "POST", { verdict: "good" })).status).toBe(404);
  const out = await browser.newContext({ baseURL: BASE });
  expect((await out.request.get("/api/admin/support")).status()).toBe(401);
  expect((await out.request.post("/api/admin/reviews/1", { data: { verdict: "good" } })).status()).toBe(401);
  await out.close();

  const alma = await signedIn(browser, ADMIN);
  await alma.goto("/admin");
  await alma.getByTestId("admin-tab-quality").click();
  await expect(alma).toHaveURL(/\/admin\/quality$/);
  await expect(alma.getByTestId("quality-measure")).toContainText("La calidad de Loro se mide con dos cosas");
  const tile = (id: string) => alma.locator(`[data-tile="${id}"]`);
  // Two drafts written, one saved. Of its two lines one was kept as written (the windows) and one had its price changed.
  await expect(tile("jobs").locator(".tile-value")).toHaveText("2");
  await expect(tile("jobs")).toContainText("1 guardados como documento");
  await expect(tile("kept").locator(".tile-value")).toHaveText("50%");
  await expect(tile("kept")).toContainText("1 de 2 líneas");
  await expect(tile("unchanged").locator(".tile-value")).toHaveText("0%");
  await expect(tile("first").locator(".tile-value")).toHaveText("100%");
  await expect(tile("failed").locator(".tile-value")).toHaveText("0%");
  await expect(tile("say")).toContainText("0 de 1 frases");
  // Nobody has read a job yet: no score, not a made-up one.
  await expect(tile("good").locator(".tile-value")).toHaveText("—");
  await expect(tile("good")).toContainText("sin datos todavía");
  await expect(tile("cost").locator(".tile-value")).toHaveText(/^\$0\.\d{4}$/);
  await expect(alma.getByTestId("quality-suggested")).toHaveText("1 / 0 / 0");
  await expect(alma.locator('[data-task="parse"]')).toContainText("Escribir el trabajo");
  await expect(alma.locator('[data-task="voice_turn_reading"]')).toContainText("Entender lo que dijo (voz)");
  await expect(alma.getByTestId("quality-cost-accounts")).toContainText("Pintura Hernández");

  // The review list: what he said, what Loro wrote, what was saved, with the differences marked.
  const jobs = alma.getByTestId("review-list").locator("article");
  await expect(jobs).toHaveCount(2);
  const kitchen = jobs.filter({ hasText: words });
  await expect(kitchen.getByTestId("review-said")).toHaveText(words);
  await expect(kitchen).toContainText("iPhone");
  await expect(kitchen).toContainText("Precio cambiado");
  await expect(kitchen).toContainText("Agregada por él");
  await expect(kitchen).toContainText("Igual");
  await expect(kitchen).toContainText("Guardado como F-0001, con cambios.");
  await expect(jobs.filter({ hasText: "pinté la sala 900" })).toContainText("Todavía no se guardó como documento");
  await kitchen.getByLabel("Nota").fill("Las ventanas bien; la cocina salió barata.");
  await kitchen.getByTestId("review-bad").click();
  await expect(kitchen.getByTestId("review-mark")).toHaveAttribute("data-verdict", "bad");
  await jobs.filter({ hasText: "pinté la sala 900" }).getByTestId("review-good").click();
  await expect(tile("good").locator(".tile-value")).toHaveText("50%");
  await expect(tile("good")).toContainText("1 de 2 revisados");
  await alma.getByRole("link", { name: "Marcados mal" }).click();
  await expect(alma.getByTestId("review-list").locator("article")).toHaveCount(1);
  await expect(alma.getByTestId("review-list").getByLabel("Nota")).toHaveValue("Las ventanas bien; la cocina salió barata.");

  // Activity: who was active and from where, the funnel, and the feed.
  await alma.getByTestId("admin-tab-activity").click();
  await expect(alma).toHaveURL(/\/admin\/activity$/);
  const act = (id: string) => alma.getByTestId("activity-tiles").locator(`[data-tile="${id}"] .tile-value`);
  // José (the app and the website) and the admin herself (she signed in).
  await expect(act("day")).toHaveText("2");
  await expect(act("week")).toHaveText("2");
  await expect(act("docs")).toHaveText("1");
  const platform = (p: string) => alma.locator(`[data-platform="${p}"] td`);
  await expect(platform("ios")).toHaveText(["iPhone", "1", "1", "1"]);
  await expect(platform("web")).toHaveText(["Sitio web", "2", "2", "2"]);
  await expect(platform("android")).toHaveText(["Android", "0", "0", "0"]);
  const step = (s: string) => alma.locator(`[data-step="${s}"] strong`);
  await expect(step("signed-up")).toHaveText("2");
  await expect(step("setup")).toHaveText("1");
  await expect(step("first-doc")).toHaveText("1");
  await expect(step("first-sent")).toHaveText("0");
  await expect(step("first-paid")).toHaveText("0");
  const feed = alma.getByTestId("activity-feed");
  await expect(feed.locator('tr[data-kind="created"]')).toContainText("Hizo un documento · F-0001");
  await expect(feed.locator('tr[data-kind="created"]')).toContainText("iPhone");
  await expect(feed.locator('tr[data-kind="voice_turn"]')).toContainText("Habló con Loro · plática");
  await expect(feed.locator('tr[data-kind="app_open"]')).toContainText("iPhone · v1.3 (51)");
  await expect(feed.locator('tr[data-kind="signed_in"]')).toHaveCount(2);

  // One business: its people, when they were last seen, its AI calls and what they cost this month.
  await alma.goto(`/admin/activity?account=${joseAccount}`);
  await expect(act("day")).toHaveText("1");
  await expect(alma.getByTestId("activity-funnel")).toHaveCount(0);
  await alma.goto(`/admin/accounts/${joseAccount}`);
  await expect(alma.getByTestId("person-seen")).toContainText("iPhone · v1.3 (51)");
  await expect(alma.getByTestId("account-ai")).toContainText("Escribir el trabajo");
  await expect(alma.getByTestId("account-ai-cost")).toHaveText(/^\$0\.\d{4}$/);
  await expect(alma.getByTestId("account-ai-cost")).not.toHaveText("$0.0000");
  await expect(alma.getByTestId("account-timeline")).toContainText("Hizo un documento · F-0001");
  await alma.getByText("Sus últimas 3 llamadas a la IA").click();
  await expect(alma.getByTestId("account-ai-calls").locator("tbody tr")).toHaveCount(3);

  await jose.context().close();
  await alma.context().close();
});
