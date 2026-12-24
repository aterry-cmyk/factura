import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { hashPassword } from "../lib/auth";
import { db, OWNER, resetDb, signIn } from "./helpers";

// Screenshots of the screens made for the pilot (support, terms, the plan step, the console's
// quality and activity pages), phone and desktop, light and dark, for the owner to look at. Runs only
// with PILOT_SHOTS=1 and writes to test-results/pilot-shots/. The data is made up for the pictures.

test.skip(!process.env.PILOT_SHOTS, "set PILOT_SHOTS=1 to take the screenshots");
test.describe.configure({ mode: "serial" });

const OUT = "test-results/pilot-shots";
const BASE = "http://127.0.0.1:3100";
const ADMIN = { email: "alma@example.com", password: "Admin2026x" };
const SONNET = "claude-sonnet-5-5";
const HAIKU = "claude-haiku-5-5";

const call = (page: Page, url: string, method: string, data?: object) =>
  page.evaluate(async ([u, m, body]) => {
    const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, [url, method, data] as const);

const SIZES = [[393, 852, "phone"], [1440, 900, "desktop"]] as const;

/** One screen in both sizes and both colour schemes. */
async function shoot(page: Page, name: string, url: string | null, ready?: (p: Page) => Promise<void>) {
  for (const [w, h, size] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      if (url) await page.goto(url);
      if (ready) await ready(page);
      await page.waitForTimeout(350);
      await page.screenshot({ path: `${OUT}/${name}-${size}-${scheme}.png`, fullPage: true });
    }
  }
}

let joseAccount = "";

test.beforeAll(async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  joseAccount = await resetDb({ settings: { business_name: "Pintura Hernández" } });
  const sql = db();
  const hash = await hashPassword(ADMIN.password);
  const person = async (business: string, name: string, email: string, admin = false, daysOld = 3, onboarded = true) => {
    const [a] = await sql`insert into accounts (name, plan, requested_plan, created_at) values (${business}, ${admin ? "comped" : "trial"}, ${admin ? null : "invoicing"}, now() - ${`${daysOld} days`}::interval) returning id`;
    const [u] = await sql`insert into users (email, name, password_hash, is_admin, tour_done_at, phone) values (${email}, ${name}, ${hash}, ${admin}, now(), '+15715550142') returning id`;
    await sql`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
    await sql`insert into settings (account_id, business_name, onboarded, voice_on, lang) values (${a.id}, ${business}, ${onboarded}, false, 'es')`;
    return { accountId: String(a.id), userId: String(u.id) };
  };
  await person("Loro", "Alma Admin", ADMIN.email, true, 60, false);
  const ana = await person("Techos Díaz", "Ana Díaz", "ana@example.com", false, 5);
  const luis = await person("Drywall Gómez", "Luis Gómez", "luis@example.com", false, 2, false);
  const [jose] = await sql`select user_id from memberships where account_id = ${joseAccount}`;
  const J = { accountId: joseAccount, userId: String(jose.user_id) };

  // Support: an answered question, an open problem from the iPhone, a closed idea; one from another business.
  await sql`insert into support_tickets (account_id, user_id, topic, message, platform, app_version, screen, device, status, reply, answered_at, created_at) values
    (${J.accountId}, ${J.userId}, 'question', '¿Cómo le cambio el logo a mis facturas? No encuentro dónde.', 'web', '', '/settings', '', 'answered', 'En Ajustes del negocio, arriba: toca «Subir logo». Si no te deja, mándanos la imagen por aquí.', now() - interval '20 hours', now() - interval '1 day'),
    (${J.accountId}, ${J.userId}, 'problem', 'Le dije a Loro "pintar la sala, 1,200" y me puso 12,000. Lo corregí a mano pero quería avisarles.', 'ios', '1.3 (51)', 'Voz', 'iPhone 15', 'open', '', null, now() - interval '3 hours'),
    (${J.accountId}, ${J.userId}, 'idea', 'Estaría bueno poder mandar la factura a dos correos.', 'ios', '1.2 (44)', 'Factura F-0007', 'iPhone 15', 'closed', 'Buena idea, la anotamos.', now() - interval '5 days', now() - interval '6 days'),
    (${ana.accountId}, ${ana.userId}, 'problem', 'No me llega el código por mensaje de texto.', 'android', '1.0 (12)', 'Entrar', 'Samsung Galaxy A54', 'open', '', null, now() - interval '40 minutes')`;

  // What people did, across the last two weeks.
  const act = (w: { accountId: string; userId: string }, kind: string, platform: string, ago: string, detail = "", version = "") =>
    sql`insert into activity_events (account_id, user_id, kind, platform, app_version, detail, created_at, day)
      values (${w.accountId}, ${w.userId}, ${kind}, ${platform}, ${version}, ${detail}, now() - ${ago}::interval, ((now() - ${ago}::interval) at time zone 'utc')::date)`;
  await act(J, "app_open", "ios", "1 hour", "", "1.3 (51)");
  await act(J, "voice_turn", "ios", "55 minutes", "job", "1.3 (51)");
  await act(J, "support_ticket", "ios", "3 hours", "S-0002", "1.3 (51)");
  await act(J, "whatsapp_message", "whatsapp", "26 hours", "voice");
  await act(J, "prices_saved", "web", "2 days", "6");
  await act(J, "app_open", "ios", "2 days", "", "1.3 (51)");
  await act(ana, "app_open", "android", "40 minutes", "", "1.0 (12)");
  await act(ana, "signed_in", "android", "45 minutes", "phone", "1.0 (12)");
  await act(ana, "setup_done", "android", "5 days", "", "1.0 (12)");
  await act(ana, "signed_up", "android", "5 days", "phone", "1.0 (12)");
  await act(luis, "signed_up", "web", "2 days", "email");
  await act(luis, "app_open", "web", "9 days");

  // AI calls of the week, with what was said and written (made up, in the shape the real routes record).
  const line = (description: string, cents: number, source = "said", detail = "") => ({ description, ...(detail ? { detail } : {}), quantity: 1, unitPriceCents: cents, source });
  const ai = async (w: { accountId: string; userId: string }, e: { task?: string; result: string; attempts?: number; say?: boolean | null; ms: number; model?: string; tin: number; tout: number; words?: string; items?: object[]; ago: string; surface: string; customer?: string }) => {
    const [r] = await sql`insert into ai_events (account_id, user_id, task, surface, model, prompt_version, ms, input_tokens, output_tokens, attempts, result, say_ok, transcript, output, created_at)
      values (${w.accountId}, ${w.userId}, ${e.task ?? "parse"}, ${e.surface}, ${e.model ?? SONNET}, 'parse-request@6', ${e.ms}, ${e.tin}, ${e.tout}, ${e.attempts ?? 1}, ${e.result}, ${e.say ?? null},
        ${e.words ?? null}, ${e.items ? sql.json({ kind: "invoice", customerName: e.customer ?? "", items: e.items, questions: 0, say: e.say ? "Ya quedó la factura. Échale un ojo." : undefined } as never) : null}, now() - ${e.ago}::interval) returning id`;
    return String(r.id);
  };
  const jobs: { id: string; words: string }[] = [];
  const job = async (w: typeof J, words: string, items: object[], o: { ago: string; surface: string; attempts?: number; say?: boolean | null; ms?: number; customer?: string }) =>
    jobs.push({ id: await ai(w, { result: "ok", words, items, tin: 3100, tout: 620, ms: o.ms ?? 4200, ...o }), words });
  await job(J, "Factura para Ana Ruiz, pinté la sala y arreglé la pared, mil doscientos", [line("Pintura interior de sala y retoque de pared", 120000, "said", "Pintura interior de la sala con preparación y retoque de las áreas afectadas.")], { ago: "55 minutes", surface: "ios", say: true, customer: "Ana Ruiz" });
  await job(J, "Estimado para Juan Pérez, cambiar 3 ventanas y pintar la cocina 2200", [line("Pintar la cocina", 220000), line("Cambiar 3 ventanas", 145000, "suggested")], { ago: "5 hours", surface: "ios", attempts: 2, say: false, ms: 9100, customer: "Juan Pérez" });
  await job(J, "factura para doña Marta, cambio de chapa de la puerta 180", [line("Cambio de chapa de puerta", 18000)], { ago: "26 hours", surface: "whatsapp", customer: "Marta" });
  await job(ana, "Invoice for Mike, roof repair 850 and gutters cleaning", [line("Roof repair", 85000), line("Gutter cleaning", 15000, "suggested")], { ago: "2 days", surface: "android", say: true, customer: "Mike" });
  await job(J, "factura para Luis, instalar 2 puertas interiores 600", [line("Instalación de 2 puertas interiores", 60000)], { ago: "3 days", surface: "web", customer: "Luis" });
  await ai(J, { result: "questions", tin: 2900, tout: 210, ms: 2600, words: "una puerta para Ana", ago: "3 days", surface: "ios" });
  await ai(J, { result: "failed", attempts: 2, tin: 5800, tout: 900, ms: 11200, words: "eso mismo de ayer pero más", ago: "4 days", surface: "ios" });
  await ai(ana, { result: "not_a_job", tin: 2400, tout: 60, ms: 1500, words: "thanks loro", ago: "2 days", surface: "android" });
  for (const ago of ["50 minutes", "5 hours", "27 hours", "2 days", "3 days", "4 days"])
    await ai(J, { task: "voice_turn_reading", result: "ok", model: HAIKU, tin: 900, tout: 70, ms: 480, ago, surface: "ios" });
  await ai(J, { task: "whatsapp_reading", result: "ok", model: HAIKU, tin: 1100, tout: 80, ms: 520, ago: "26 hours", surface: "whatsapp" });
  await ai(J, { task: "chat", result: "ok", tin: 2200, tout: 340, ms: 3900, ago: "2 days", surface: "web" });
  await ai(J, { task: "read_photo", result: "ok", tin: 1900, tout: 120, ms: 3100, ago: "6 days", surface: "ios" });
  await sql`insert into usage_events (account_id, kind, quantity) values (${J.accountId}, 'voice_chars', 4200), (${J.accountId}, 'transcribe_seconds', 380), (${J.accountId}, 'sms', 6), (${J.accountId}, 'email', 9)`;
  await sql.end();

  // The documents those drafts became, saved through the real route (some as written, some edited).
  const seeder = await browser.newContext({ baseURL: BASE, locale: "es-US", storageState: "e2e/intro-seen.json" });
  const page = await seeder.newPage();
  await signIn(page);
  const save = (customer: string, items: object[], transcript: string) => call(page, "/api/documents", "POST", {
    kind: "invoice", lang: "es", customer: { name: customer, company: "", email: "", phone: "" }, business: { name: "Pintura Hernández", phone: "301-555-0199" },
    items, state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true } }, transcript,
  });
  await save("Ana Ruiz", [line("Pintura interior de sala y retoque de pared", 120000, "said", "Pintura interior de la sala con preparación y retoque de las áreas afectadas.")], jobs[0].words);
  await save("Juan Pérez", [line("Pintar la cocina", 250000, "typed"), { ...line("Cambiar 3 ventanas", 145000, "suggested"), confirmed: true }, line("Materiales", 35000, "typed")], jobs[1].words);
  await save("Marta", [line("Cambio de chapa de la puerta principal", 18000, "typed")], jobs[2].words);
  await save("Luis", [line("Instalación de 2 puertas interiores", 60000)], jobs[4].words);
  const s2 = db();
  await expect.poll(async () => (await s2`select count(*)::int as n from ai_events where document_id is not null`)[0].n).toBe(4);
  const [admin] = await s2`select id from users where is_admin`;
  await s2`insert into ai_reviews (ai_event_id, verdict, note, reviewed_by) values (${jobs[0].id}, 'good', '', ${admin.id}), (${jobs[1].id}, 'bad', 'La cocina salió barata: él la subió a 2,500.', ${admin.id}), (${jobs[4].id}, 'good', '', ${admin.id})`;
  await s2.end();
  await seeder.close();
});

test("what a contractor sees: Más, Soporte, the terms and the plan step", async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE, locale: "es-US", storageState: "e2e/intro-seen.json" });
  const page = await ctx.newPage();
  await signIn(page, OWNER);
  await shoot(page, "more", "/more");
  await shoot(page, "support", "/support");
  await shoot(page, "account", "/account");
  await ctx.close();

  const out = await browser.newContext({ baseURL: BASE, locale: "es-US", storageState: "e2e/intro-seen.json" });
  const guest = await out.newPage();
  await shoot(guest, "terms", "/terms");
  await shoot(guest, "terms-en", "/terms?lang=en");
  await shoot(guest, "door", "/login");
  const sql = db();
  await sql`update platform set signups_open = true`;
  await sql.end();
  await shoot(guest, "signup-plan", "/signup?via=email", async (p) => {
    const next = p.getByRole("button", { name: /^(Siguiente|Saltar)$/ });
    await p.getByTestId("lang-es").click();
    await p.getByLabel("Tu nombre").fill("Rosa Díaz");
    await next.click();
    await next.click();
    await p.getByLabel("Negocio").fill("Techos Díaz");
    await next.click();
    await p.getByLabel("Celular").fill("(571) 555-0142");
    await next.click();
    await p.getByLabel("Tu email").fill("rosa@example.com");
    await p.getByLabel("Contraseña", { exact: true }).fill("Prueba2026x");
    await next.click();
    await expect(p.getByTestId("signup-wizard")).toHaveAttribute("data-step", "plan");
  });
  const s2 = db();
  await s2`update platform set signups_open = false`;
  await s2.end();
  await out.close();
});

test("what the Loro team sees: support, AI quality, activity and one account", async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE, locale: "es-US", storageState: "e2e/intro-seen.json" });
  const page = await ctx.newPage();
  await signIn(page, ADMIN);
  await shoot(page, "admin-support", "/admin/support");
  await shoot(page, "admin-quality", "/admin/quality");
  await shoot(page, "admin-activity", "/admin/activity");
  await shoot(page, "admin-account", `/admin/accounts/${joseAccount}`);
  await shoot(page, "admin-accounts", "/admin");
  await ctx.close();
});
