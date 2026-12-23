import { expect, test, type Page } from "@playwright/test";
import { resetDb, signIn } from "./helpers";
import postgres from "postgres";

// Knowing the client opened it, and picking up an invoice he didn't finish.
test.use({ baseURL: "http://127.0.0.1:3101" });
test.describe.configure({ mode: "serial" });

async function api(page: Page, url: string, data: object) {
  return page.evaluate(async ([u, body]) => {
    const r = await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, [url, data] as const);
}

test.beforeAll(async () => {
  await resetDb();
});

test("the invoice says when the client opened it; his own look doesn't count", async ({ page, browser }) => {
  await signIn(page);
  const r = await api(page, "/api/documents", {
    kind: "invoice", lang: "es",
    customer: { name: "Juan Pérez", company: "", email: "juan@example.com", phone: "" },
    business: { name: "Pintura Hernández", phone: "301-555-0199" },
    items: [{ description: "Pintura de cocina", quantity: 1, unitPriceCents: 220000, source: "said" }],
    state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 0,
    lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true } },
  });
  expect(r.status).toBe(200);
  const id = r.json.id as string;
  await api(page, `/api/documents/${id}/status`, { status: "sent" });
  const sql = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
  const [{ public_token: token }] = await sql`select public_token from documents where id = ${id}`;

  await page.goto(`/documents/${id}`);
  await expect(page.getByTestId("seen-line")).toHaveText("Juan Pérez todavía no la ha abierto. Te aviso cuando la abra.");
  // The owner opening his own client link: not counted.
  await page.goto(`/i/${token}`);
  await page.waitForTimeout(2500);
  expect((await sql`select view_count from documents where id = ${id}`)[0].view_count).toBe(0);

  // The client, signed out, on their phone.
  // A link preview or a headless scraper isn't a person: not counted.
  const bot = await browser.newContext({ baseURL: "http://127.0.0.1:3101" });
  await (await bot.newPage()).goto(`/i/${token}`);
  await new Promise((r) => setTimeout(r, 2500));
  await bot.close();
  expect((await sql`select view_count from documents where id = ${id}`)[0].view_count).toBe(0);
  const client = await browser.newContext({
    baseURL: "http://127.0.0.1:3101",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  });
  const cp = await client.newPage();
  await cp.goto(`/i/${token}`);
  await expect.poll(async () => (await sql`select view_count from documents where id = ${id}`)[0].view_count, { timeout: 10_000 }).toBe(1);
  await client.close();

  await page.goto(`/documents/${id}`);
  await expect(page.getByTestId("seen-line")).toContainText("👀 Juan Pérez la abrió 1 vez");
  await expect(page.locator("main")).toContainText("👀 El cliente la abrió");
  await page.goto("/documents?kind=invoice");
  await expect(page.getByTestId("seen-dot")).toHaveCount(1);
  await sql.end();
});

test("an invoice he didn't finish waits for him on Home", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await page.locator("#heard").fill("Factura para Rosa Díaz, limpieza de canaletas, 450");
  await page.waitForTimeout(1500);
  await page.reload();
  const card = page.getByTestId("resume");
  await expect(card).toContainText("Te quedaste aquí");
  await card.getByRole("button", { name: "Seguir" }).click();
  await expect(page.locator("#heard")).toHaveValue("Factura para Rosa Díaz, limpieza de canaletas, 450");
  // Thrown away: gone after a reload.
  await page.reload();
  await page.getByTestId("resume").getByRole("button", { name: "Descartar" }).click();
  await expect(page.getByTestId("resume")).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId("resume")).toHaveCount(0);
});

test("the client's page shows every way to pay, each with its button", async ({ page, browser }) => {
  await signIn(page);
  const r = await api(page, "/api/documents", {
    kind: "invoice", lang: "es",
    customer: { name: "Ana López", company: "", email: "ana@example.com", phone: "" },
    business: { name: "Pintura Hernández", phone: "301-555-0199" },
    items: [{ description: "Reparación de techo", quantity: 1, unitPriceCents: 90000, source: "said" }],
    state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 0, lateFee: { type: "none" },
    paymentMethods: { zelle: { enabled: true, handle: "301-555-0199" }, venmo: { enabled: true, handle: "@pintura-h" }, card: { enabled: true, link: "https://square.link/u/abc" }, cash: { enabled: true } },
  });
  expect(r.status).toBe(200);
  await api(page, `/api/documents/${r.json.id}/status`, { status: "sent" });
  const sql = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });
  const [{ public_token: token }] = await sql`select public_token from documents where id = ${r.json.id}`;
  await sql.end();
  const client = await browser.newContext({ baseURL: "http://127.0.0.1:3101", viewport: { width: 390, height: 844 } });
  const cp = await client.newPage();
  await cp.goto(`/i/${token}#pagar`);
  const ways = cp.getByTestId("pay-options");
  await expect(ways).toContainText("Cómo pagar");
  await expect(cp.getByTestId("pay-venmo").getByRole("link", { name: "Pagar con Venmo" })).toHaveAttribute("href", /^https:\/\/venmo\.com\/pintura-h\?txn=pay&amount=900\.00&note=Factura%20F-\d{4}$/);
  await expect(cp.getByTestId("pay-card").getByRole("link", { name: "Pagar con tarjeta" })).toHaveAttribute("href", "https://square.link/u/abc");
  await expect(cp.getByTestId("pay-zelle")).toContainText("301-555-0199");
  await expect(cp.getByTestId("pay-zelle").getByRole("button", { name: "Copiar" })).toBeVisible();
  await expect(cp.getByTestId("pay-cash")).toContainText("Paga $900.00 en efectivo a Pintura Hernández.");
  await client.close();
});
