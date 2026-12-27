import { expect, test, type Page } from "@playwright/test";
import { db, resetDb, signIn } from "./helpers";

// Editing an invoice that was already sent, asking where to send it when the client has no phone or
// email, sending later, and Loro's automatic follow-ups. Twilio and Resend are e2e/fake-services.mjs.

test.describe.configure({ mode: "serial" });

const FAKE = "http://127.0.0.1:3199";
const CRON = { Authorization: "Bearer cron-fake" };

const draft = (customer: { name: string; email?: string; phone?: string }, over: Record<string, unknown> = {}) => ({
  kind: "invoice", lang: "es",
  customer: { company: "", email: "", phone: "", ...customer },
  business: { name: "Pintura Hernández", phone: "301-555-0199" },
  items: [{ description: "Pintar la cocina", quantity: 1, unitPriceCents: 135000, source: "said" }],
  state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true } },
  ...over,
});

const call = (page: Page, url: string, method: string, data?: object) =>
  page.evaluate(async ([u, m, body]) => {
    const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: (await r.json().catch(() => null)) as Record<string, unknown> | null };
  }, [url, method, data] as const);

const make = async (page: Page, body: object) => String((await call(page, "/api/documents", "POST", body)).json!.id);

/** The texts the stand-in Twilio got, newest last. */
async function texts(page: Page): Promise<{ to: string; body: string }[]> {
  const calls = (await (await page.request.get(`${FAKE}/_calls`)).json()) as { url: string; body: string }[];
  return calls.filter((c) => c.url.includes("Messages.json")).map((c) => {
    const f = new URLSearchParams(c.body);
    return { to: f.get("To") ?? "", body: f.get("Body") ?? "" };
  });
}

test.beforeAll(async () => {
  await resetDb({ settings: { business_name: "Pintura Hernández", reminder_days: 7 } });
});

test("sending to a client with no phone or email asks where to send it, then sends", async ({ page }) => {
  await signIn(page);
  const id = await make(page, draft({ name: "María López" }));
  await page.goto(`/documents/${id}`);
  await page.getByTestId("send-sms").click();

  const dialog = page.getByTestId("contact-dialog");
  await expect(dialog.getByRole("heading", { name: "¿A dónde se la mandamos?" })).toBeVisible();
  // Nothing typed, then a number that isn't one: it says so and sends nothing.
  await dialog.getByTestId("contact-save").click();
  await expect(dialog.getByText("Pon un celular o un correo.")).toBeVisible();
  await dialog.getByLabel("Celular del cliente").fill("12345");
  await dialog.getByTestId("contact-save").click();
  await expect(dialog.getByText("Pon un celular de 10 dígitos.")).toBeVisible();
  const before = (await texts(page)).length;
  await dialog.getByLabel("Celular del cliente").fill("703 555 0123");
  await dialog.getByTestId("contact-save").click();

  await expect(page.getByTestId("status")).toHaveText("Enviada", { timeout: 15_000 });
  const sent = (await texts(page)).slice(before);
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toBe("+17035550123");
  expect(sent[0].body).toContain("le envió la factura F-0001");
  // The client's record has it for next time, and the history says it was added.
  const sql = db();
  const [c] = await sql`select phone from customers where name = 'María López'`;
  await sql.end();
  expect(c.phone).toBe("+17035550123");
  await expect(page.getByText("Contacto del cliente: (703) 555-0123")).toBeVisible();

  // The API's own answers.
  expect((await call(page, `/api/documents/${id}/customer`, "PATCH", {})).status).toBe(400);
  expect((await call(page, `/api/documents/${id}/customer`, "PATCH", { email: "no-es-correo" })).json).toEqual({ error: "invalid_email" });
  expect((await call(page, `/api/documents/${id}/customer`, "PATCH", { phone: "123" })).json).toEqual({ error: "phone_invalid" });
  const ok = await call(page, `/api/documents/${id}/customer`, "PATCH", { email: "Maria@Example.com" });
  expect(ok.json).toEqual({ customer: { name: "María López", company: "", email: "maria@example.com", phone: "+17035550123" } });
  expect((await call(page, "/api/documents/00000000-0000-4000-8000-000000000000/customer", "PATCH", { phone: "7035550123" })).status).toBe(404);
});

test("a sent invoice can be edited until it's paid, and offers to send the new version", async ({ page }) => {
  await signIn(page);
  await page.goto("/documents");
  await page.getByTestId("doc-row").first().getByRole("link").click();
  await expect(page.getByTestId("status")).toHaveText("Enviada");
  await page.getByTestId("edit-doc").click();

  // The same review screen, filled in from the invoice; the client's contact is right under the name.
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();
  await expect(page.getByLabel("Nombre del cliente")).toHaveValue("María López");
  await expect(page.getByLabel("Celular del cliente")).toHaveValue("7035550123");
  await expect(page.getByLabel("Correo del cliente")).toHaveValue("maria@example.com");
  await expect(page.getByTestId("contact-why")).toHaveText("Para mandarle la factura por texto o correo.");
  await page.getByTestId("item").first().getByLabel(/Precio/).fill("1500");
  const next = page.getByRole("button", { name: "Siguiente" });
  for (let i = 0; i < 6; i++) await next.click();
  await page.getByTestId("save-doc").click();

  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]+$/);
  await expect(page.getByTestId("edited-note")).toContainText("Guardada. ¿Se la mandas otra vez?");
  await expect(page.getByRole("heading", { name: "Enviar de nuevo" })).toBeVisible();
  // Same number, still sent, the new total, and the history says so.
  await expect(page.getByRole("heading", { name: "Factura F-0001" })).toBeVisible();
  await expect(page.getByTestId("status")).toHaveText("Enviada");
  await expect(page.getByTestId("doc").locator(".doc-card")).toContainText("$1,500.00");
  await expect(page.getByText("Editada", { exact: true }).or(page.locator("li", { hasText: "Editada" })).first()).toBeVisible();
  await page.getByTestId("edited-not-now").click();
  await expect(page.getByTestId("edited-note")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "¿Está lista para enviar?" })).toBeVisible();

  // Paid means closed: no Editar, and the API refuses.
  const id = page.url().split("/").pop()!;
  await page.getByRole("button", { name: "Marcar pagada" }).click();
  await expect(page.getByTestId("status")).toHaveText("Pagada");
  await expect(page.getByTestId("edit-doc")).toHaveCount(0);
  expect((await call(page, `/api/documents/${id}`, "PUT", draft({ name: "María López" }))).json).toEqual({ error: "closed" });
});

test("send later: pick a time, see it on the page and the list, and the job sends it once", async ({ page }) => {
  await signIn(page);
  const id = await make(page, draft({ name: "Pedro Ruiz", phone: "703 555 0188" }));
  await page.goto(`/documents/${id}`);
  await page.getByTestId("send-later").click();
  const dialog = page.getByTestId("later-dialog");
  await expect(dialog.getByRole("heading", { name: "Enviar más tarde" })).toBeVisible();
  // It opens on the first quarter-hour far enough ahead, by text (he has a phone, no email).
  await expect(dialog.getByTestId("later-sms")).toHaveAttribute("aria-pressed", "true");
  await dialog.getByTestId("later-save").click();
  await expect(page.getByTestId("scheduled-note")).toContainText(/Programada: (hoy|mañana) a las \d{1,2}:\d{2}.*por texto/);
  // Still a draft: nothing went out yet.
  await expect(page.getByTestId("status")).toHaveText("Borrador");
  await page.goto("/documents");
  await expect(page.locator('[data-number="F-0002"]').getByTestId("scheduled-tag")).toHaveText("Programada");

  // By email it has nowhere to go: the page asks; the API says no_recipient.
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  expect((await call(page, `/api/documents/${id}/schedule`, "POST", { at: soon, channel: "email" })).json).toEqual({ error: "no_recipient" });
  expect((await call(page, `/api/documents/${id}/schedule`, "POST", { at: new Date(Date.now() + 60_000).toISOString(), channel: "sms" })).json).toEqual({ error: "bad_time" });
  expect((await call(page, `/api/documents/${id}/schedule`, "POST", { at: soon, channel: "fax" })).json).toEqual({ error: "bad_channel" });
  const app = await call(page, `/api/app/documents/${id}`, "GET");
  expect((app.json!.doc as { scheduledChannel: string }).scheduledChannel).toBe("sms");

  // The job needs its secret; before the time nothing goes; at the time it goes once.
  expect((await page.request.get("/api/cron/scheduled")).status()).toBe(401);
  const before = (await texts(page)).length;
  expect(((await (await page.request.get("/api/cron/scheduled", { headers: CRON })).json()) as { results: unknown[] }).results).toEqual([]);
  const sql = db();
  await sql`update documents set scheduled_send_at = now() - interval '1 minute' where id = ${id}`;
  const run = (await (await page.request.get("/api/cron/scheduled", { headers: CRON })).json()) as { results: { number: string; channel: string; ok: boolean }[] };
  expect(run.results).toEqual([{ number: "F-0002", channel: "sms", ok: true }]);
  expect(((await (await page.request.get("/api/cron/scheduled", { headers: CRON })).json()) as { results: unknown[] }).results).toEqual([]);
  const sent = (await texts(page)).slice(before);
  expect(sent.map((t) => t.to)).toEqual(["+17035550188"]);

  await page.goto(`/documents/${id}`);
  await expect(page.getByTestId("status")).toHaveText("Enviada");
  await expect(page.getByTestId("scheduled-note")).toHaveCount(0);
  await expect(page.getByText("Enviada a la hora programada por mensaje de texto a (703) 555-0188")).toBeVisible();

  // One that can't go out when its time comes says so in the history and is not tried again.
  const id2 = await make(page, draft({ name: "Pedro Ruiz", phone: "703 555 0188" }));
  expect((await call(page, `/api/documents/${id2}/schedule`, "POST", { at: soon, channel: "sms" })).status).toBe(200);
  await sql`update documents set scheduled_send_at = now() - interval '1 minute', customer = customer || '{"phone":""}'::jsonb where id = ${id2}`;
  const failed = (await (await page.request.get("/api/cron/scheduled", { headers: CRON })).json()) as { results: { ok: boolean; reason?: string }[] };
  expect(failed.results).toMatchObject([{ ok: false, reason: "no_recipient" }]);
  await page.goto(`/documents/${id2}`);
  await expect(page.getByText("No se pudo mandar a la hora programada")).toBeVisible();
  await expect(page.getByTestId("status")).toHaveText("Borrador");

  // Cancel from the page.
  await sql`update documents set customer = customer || '{"phone":"+17035550188"}'::jsonb where id = ${id2}`;
  await sql.end();
  await call(page, `/api/documents/${id2}/schedule`, "POST", { at: soon, channel: "sms" });
  await page.reload();
  await page.getByTestId("schedule-cancel").click();
  await expect(page.getByTestId("scheduled-note")).toHaveCount(0);
  await expect(page.getByTestId("send-later")).toBeVisible();
});

test("Loro follows up by itself: one message per client a day, and the owner can switch it off", async ({ page }) => {
  await resetDb({ settings: { business_name: "Pintura Hernández", reminder_days: 7 } });
  await signIn(page);
  const a = await make(page, draft({ name: "María López", phone: "703 555 0123" }));
  const b = await make(page, draft({ name: "María López", phone: "703 555 0123" }));
  const sql = db();
  // Both sent three days ago and never opened.
  await sql`update documents set status = 'sent', sent_at = now() - interval '3 days'`;

  await page.goto(`/documents/${a}`);
  const block = page.getByTestId("follow-ups");
  await expect(block.getByText("Seguimiento automático")).toBeVisible();
  await expect(block.getByTestId("follow-ups-switch")).toBeChecked();
  await expect(block.getByTestId("follow-ups-line")).toContainText(/^Loro le escribe el \d{1,2} de \w+: porque todavía no la ha abierto\./);

  expect((await page.request.get("/api/cron/reminders")).status()).toBe(401);
  const before = (await texts(page)).length;
  const run = (await (await page.request.get("/api/cron/reminders", { headers: CRON })).json()) as { results: { number: string; kind: string; channel: string; ok: boolean }[] };
  // Two invoices for the same person: one message.
  expect(run.results).toHaveLength(1);
  expect(run.results[0]).toMatchObject({ kind: "unopened", channel: "sms", ok: true });
  const sent = (await texts(page)).slice(before);
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toMatch(/^Hola María: aquí está la factura F-000[12] de Pintura Hernández por \$1,350\.00\. http:\/\/127\.0\.0\.1:3100\/i\//);
  // The afternoon run the same day writes to nobody: she already heard today.
  expect(((await (await page.request.get("/api/cron/reminders", { headers: CRON })).json()) as { results: unknown[] }).results).toEqual([]);
  expect((await texts(page)).length).toBe(before + 1);

  // The page of the one Loro wrote about says so; the app's API carries the same facts.
  const wrote = run.results[0].number === "F-0001" ? a : b;
  await page.goto(`/documents/${wrote}`);
  await expect(page.getByTestId("follow-ups-line")).toContainText("Ya le escribió 1 vez.");
  await expect(page.getByText(/Loro le escribió al cliente por mensaje de texto a \(703\) 555-0123: porque todavía no la ha abierto/)).toBeVisible();
  const app = await call(page, `/api/app/documents/${wrote}`, "GET");
  expect(app.json!.followUps).toMatchObject({ on: true, sent: 1 });

  // Off: Loro leaves this client alone for this invoice.
  await page.getByTestId("follow-ups-switch").uncheck();
  await expect(page.getByTestId("follow-ups-line")).toHaveText("Apagado: Loro no le escribe a este cliente.");
  expect((await call(page, `/api/app/documents/${wrote}`, "GET")).json!.followUps).toEqual({ on: false, sent: 1, next: null });
  expect((await call(page, `/api/documents/${wrote}/follow-ups`, "PATCH", { on: "yes" })).status).toBe(400);
  expect((await call(page, `/api/documents/${wrote}/follow-ups`, "PATCH", { on: true })).json).toEqual({ followUps: true });
  await sql.end();
});
