import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { resetDb, signIn } from "./helpers";
import postgres from "postgres";

// The owner's full list: totals, search, filters, CSV and bulk actions. Runs on the copy without
// Azure; email goes to the stand-in in e2e/fake-services.mjs.
test.use({ baseURL: "http://127.0.0.1:3101" });
test.describe.configure({ mode: "serial" });
const FAKE = "http://127.0.0.1:3199";

const draft = (name: string, description: string, cents: number, kind: "invoice" | "estimate" = "invoice") => ({
  kind, lang: "es",
  customer: { name, company: "", email: `${name.split(" ")[0].toLowerCase()}@example.com`, phone: "" },
  business: { name: "Pintura Hernández", phone: "301-555-0199" },
  items: [{ description, quantity: 1, unitPriceCents: cents, source: "said" }],
  state: "MD", taxEnabled: false, taxRate: 0, dueDays: 0, reminderDays: 7,
  lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true } },
});

async function api(page: Page, url: string, data: object) {
  return page.evaluate(async ([u, body]) => {
    const r = await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, [url, data] as const);
}

test.beforeAll(async () => {
  await resetDb();
});

test("lists every document with totals, search, filters, CSV and bulk actions", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: "¿Qué hacemos hoy?" })).toBeVisible();

  // F-0001 overdue (sent, due earlier), F-0002 sent, F-0003 paid, F-0004 draft, P-0001 estimate.
  const ids: string[] = [];
  for (const [n, d, c, k] of [["Juan Pérez", "Pintura de cocina", 220000], ["Ana López", "Reparación de techo", 90000], ["Rosa Díaz", "Limpieza de canaletas", 45000], ["Luis Mora", "Cambio de llave", 8500], ["Juan Pérez", "Pintura exterior", 350000, "estimate"]] as const) {
    const r = await api(page, "/api/documents", draft(n, d, c, (k ?? "invoice") as "invoice" | "estimate"));
    expect(r.status).toBe(200);
    ids.push(r.json.id);
  }
  await api(page, `/api/documents/${ids[0]}/status`, { status: "sent" });
  await api(page, `/api/documents/${ids[1]}/status`, { status: "sent" });
  await api(page, `/api/documents/${ids[2]}/status`, { status: "paid" });
  const sql = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
  await sql`update documents set due_date = current_date - 10 where id = ${ids[0]}`;
  await sql.end();

  // The menu's Facturas opens invoices only; the full list (estimates too) is /documents.
  await page.getByRole("link", { name: "Facturas" }).click();
  await expect(page).toHaveURL(/\/documents\?kind=invoice$/);
  await page.goto("/documents");
  await expect(page.getByRole("heading", { name: "Todas tus facturas y estimados" })).toBeVisible();
  const totals = page.getByTestId("totals");
  await expect(totals.getByRole("link", { name: /Por cobrar\s+\$3,100\.00/ })).toBeVisible();
  await expect(totals.getByRole("link", { name: /Vencido\s+\$2,200\.00/ })).toBeVisible();
  await expect(totals.getByRole("link", { name: /Cobrado\s+\$450\.00/ })).toBeVisible();
  await expect(page.getByTestId("doc-row")).toHaveCount(5);

  // Search finds a customer, and an item description.
  await page.getByLabel("Buscar cliente, número o concepto").fill("juan");
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(page.getByTestId("doc-row")).toHaveCount(2);
  await page.getByLabel("Buscar cliente, número o concepto").fill("techo");
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(page.getByTestId("doc-row")).toHaveCount(1);
  await expect(page.getByTestId("doc-row")).toHaveAttribute("data-number", "F-0002");
  await page.getByRole("link", { name: "Quitar filtros" }).click();

  // Status chips and the overdue tile.
  await page.getByRole("link", { name: "Vencidas", exact: true }).click();
  await expect(page.getByTestId("doc-row")).toHaveCount(1);
  await expect(page.getByTestId("doc-row").getByText("Vencida")).toBeVisible();
  await page.getByRole("link", { name: "Todas", exact: true }).click();
  await page.locator("main").getByRole("link", { name: "Estimados", exact: true }).last().click(); // the page's tab, not the bottom bar's icon
  await expect(page.getByTestId("doc-row")).toHaveCount(1);
  await expect(page.getByTestId("doc-row")).toHaveAttribute("data-number", "P-0001");
  await page.getByRole("link", { name: "Todo", exact: true }).click();

  // CSV of what's on screen.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Descargar CSV/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^facturas-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = readFileSync(await download.path(), "utf8");
  expect(csv.trim().split("\r\n")).toHaveLength(6);
  expect(csv).toContain("F-0001,Factura,Vencida,Juan Pérez");

  // Bulk: remind the two sent invoices (and a draft, which is skipped).
  const row = (n: string) => page.locator(`[data-testid="doc-row"][data-number="${n}"]`).getByRole("checkbox");
  await row("F-0001").check();
  await row("F-0002").check();
  await row("F-0004").check();
  await expect(page.getByText("3 seleccionados")).toBeVisible();
  const before = ((await (await page.request.get(`${FAKE}/_calls`)).json()) as { url: string }[]).filter((c) => c.url === "/emails").length;
  await page.getByRole("button", { name: "Enviar recordatorio" }).click();
  await expect(page.getByRole("status")).toHaveText("2 recordatorios enviados. 1 sin cambiar (no aplicaba).");
  const after = ((await (await page.request.get(`${FAKE}/_calls`)).json()) as { url: string }[]).filter((c) => c.url === "/emails").length;
  expect(after - before).toBe(2);

  // Bulk: mark the two sent ones paid; the totals follow.
  await row("F-0001").check();
  await row("F-0002").check();
  await page.getByRole("button", { name: "Marcar pagadas" }).click();
  await expect(page.getByRole("status")).toHaveText("2 marcadas pagadas.");
  await expect(totals.getByRole("link", { name: /Por cobrar\s+\$0\.00/ })).toBeVisible();
  await expect(totals.getByRole("link", { name: /Cobrado\s+\$3,550\.00/ })).toBeVisible();

  // Bulk: void asks first; a paid invoice can't be voided.
  await row("F-0003").check();
  await row("F-0004").check();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Anular" }).click();
  await expect(page.getByRole("status")).toHaveText("1 anulados. 1 sin cambiar (no aplicaba).");
  await expect(page.locator('[data-testid="doc-row"][data-number="F-0004"]').getByText("Anulada")).toBeVisible();

  // The API refuses nonsense.
  expect((await api(page, "/api/documents/bulk", { ids: ids, action: "delete" })).status).toBe(400);
  expect((await api(page, "/api/documents/bulk", { ids: [], action: "paid" })).status).toBe(400);
});

test("the list, the export and bulk actions need the owner's sign-in", async ({ request }) => {
  expect((await request.get("/api/documents/export")).status()).toBe(401);
  expect((await request.post("/api/documents/bulk", { data: { ids: ["x"], action: "paid" } })).status()).toBe(401);
  const page = await request.get("/documents", { maxRedirects: 0 });
  expect(page.status()).toBe(307);
});

test("on a phone nothing is wider than the screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  for (const path of ["/", "/documents", "/waitlist", "/settings"]) {
    await page.goto(path);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide, path).toBeLessThanOrEqual(375);
  }
});

test("the job address: typed in review, shown on the document and the client's page, and kept by an older app's save", async ({ page }) => {
  await signIn(page);
  const LONG = "12345 Old Georgetown Road, Apartment 1204, North Bethesda, MD 20852";
  const body = draft("Marta Rivas", "Pintura de sala", 150000);
  const made = await api(page, "/api/documents", body);
  expect(made.status).toBe(200);
  const id = made.json.id as string;
  const put = (data: object) =>
    page.evaluate(async ([u, b]) => {
      const r = await fetch(u, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
      return r.status;
    }, [`/api/documents/${id}`, data] as const);
  // The client's own saved address, to be offered in one tap.
  const sql = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
  await sql`update customers set address = '812 Cedar Lane, Rockville, MD 20850' where lower(name) = 'marta rivas'`;
  await sql.end();

  // A draft with no address says so, and the link opens the edit screen (there is no second editor).
  await page.goto(`/documents/${id}`);
  await expect(page.getByTestId("job-address-line")).toHaveCount(0);
  await expect(page.getByTestId("doc-job-address")).toHaveCount(0);
  await page.getByTestId("add-job-address").click();
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();
  const field = page.getByTestId("job-address");
  await expect(page.getByLabel("Dirección del trabajo")).toHaveValue("");
  await expect(page.getByTestId("job-address-hint")).toHaveText("Dónde se hace el trabajo. Sale en la factura.");
  // One tap uses the saved client's address; typing replaces it.
  await page.getByTestId("job-address-use").click();
  await expect(field).toHaveValue("812 Cedar Lane, Rockville, MD 20850");
  await expect(page.getByTestId("job-address-use")).toHaveCount(0);
  await field.fill(LONG);
  const next = page.getByRole("button", { name: "Siguiente" });
  for (let i = 0; i < 6; i++) await next.click();
  await page.getByTestId("save-doc").click();

  // On the owner's page: a line with a link to the map, and the labelled block on the sheet.
  await expect(page).toHaveURL(new RegExp(`/documents/${id}$`));
  const line = page.getByTestId("job-address-line");
  await expect(line).toContainText(`Dirección del trabajo: ${LONG}`);
  const map = line.getByRole("link");
  await expect(map).toHaveAttribute("href", `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(LONG)}`);
  await expect(map).toHaveAttribute("target", "_blank");
  await expect(map).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.getByTestId("doc-job-address")).toContainText("Dirección del trabajo");
  await expect(page.getByTestId("doc-job-address")).toContainText(LONG);
  await expect(page.getByTestId("add-job-address")).toHaveCount(0);

  // The apps already in testers' hands send the whole document without the key: the address stays.
  expect(await put({ ...body, notes: "Garantía de 1 año" })).toBe(200);
  await page.reload();
  await expect(page.getByTestId("job-address-line")).toContainText(LONG);
  await expect(page.getByTestId("doc")).toContainText("Garantía de 1 año");

  // The client sees it on their page and in the PDF's place on the sheet; no map link for them.
  await api(page, `/api/documents/${id}/status`, { status: "sent" });
  const doc = (await page.evaluate(async (u) => (await fetch(u)).json(), `/api/app/documents/${id}`)) as { doc: { jobAddress: string; publicToken: string } };
  expect(doc.doc.jobAddress).toBe(LONG);
  await page.goto(`/i/${doc.doc.publicToken}`);
  await expect(page.getByTestId("doc-job-address")).toContainText(LONG);
  await expect(page.locator('a[href*="google.com/maps"]')).toHaveCount(0);
  const pdf = await page.request.get(`/i/${doc.doc.publicToken}/pdf`);
  expect(pdf.status()).toBe(200);
  // A long address never makes the page wider than a phone.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/documents/${id}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.setViewportSize({ width: 1280, height: 800 });

  // An empty string takes it off, and the page offers to add one again.
  expect(await put({ ...body, jobAddress: "" })).toBe(200);
  await page.goto(`/documents/${id}`);
  await expect(page.getByTestId("job-address-line")).toHaveCount(0);
  await expect(page.getByTestId("add-job-address")).toBeVisible();
});
