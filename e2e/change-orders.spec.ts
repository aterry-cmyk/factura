import { expect, test, type Page } from "@playwright/test";
import { db, resetDb, signIn } from "./helpers";

// Change orders and the pay screen: the owner sends a change, the customer approves it from their
// project link with their name, the updated total shows everywhere, the next milestone invoice
// bills it, and the customer chooses ACH or card with each method's fee from the owner's settings.
test.describe.configure({ mode: "serial" });
const FAKE = "http://127.0.0.1:3199";

const call = (page: Page, url: string, method: string, data?: object) =>
  page.evaluate(async ([u, m, body]) => {
    const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, [url, method, data] as const);

let projectId = "";
let publicPath = "";
let changeOrderId = "";
let invoiceLink = "";

test.beforeAll(async ({ request }) => {
  await resetDb({ settings: { business_name: "Pintura Hernández" } });
  await request.get(`${FAKE}/_stripe?ready=1`);
});

test("the owner writes a change order and sends it; it can't be changed once sent", async ({ page }) => {
  await signIn(page);
  const r = await call(page, "/api/projects", "POST", {
    name: "Deck de Ana", description: "", lang: "es",
    customer: { name: "Ana López", company: "", email: "ana@example.com", phone: "3015550100" },
    totalCents: 1_000_000, estimateId: null, planSource: "owner",
    plan: [{ name: "Anticipo", sharePercent: 20, steps: [] }, { name: "Trabajo", sharePercent: 50, steps: [] }, { name: "Entrega", sharePercent: 30, steps: [] }],
  });
  expect(r.status).toBe(200);
  projectId = r.json.id;
  await page.goto(`/projects/${projectId}?tab=cambios`);
  const box = page.getByTestId("change-orders");
  await expect(box.getByTestId("initial-total")).toHaveText("$10,000.00");
  await expect(box.getByTestId("updated-total")).toHaveText("$10,000.00");

  // A draft first, then sent.
  await page.getByTestId("co-title").fill("Extender el deck 2 metros");
  await page.getByTestId("co-description").fill("Más tablas y dos postes");
  await page.getByTestId("co-amount").fill("800");
  await page.getByTestId("save-change-order").click();
  const row = page.getByTestId("change-order").first();
  await expect(row).toContainText("[CO-1] Extender el deck 2 metros");
  await expect(row).toHaveAttribute("data-status", "draft");
  await expect(row).toContainText("+$800.00");
  await row.getByTestId("send-change-order").click();
  await expect(row).toHaveAttribute("data-status", "sent");
  await expect(page.getByRole("status")).toContainText("CO-1 enviada");
  // Nothing moves until the customer approves.
  await expect(box.getByTestId("updated-total")).toHaveText("$10,000.00");

  // A second one, a credit, saved and sent in one go; the customer will decline it.
  await page.getByTestId("co-title").fill("Quitar una ventana");
  await page.getByTestId("co-amount").fill("1320");
  await page.getByRole("button", { name: "Descuenta" }).click();
  await page.getByTestId("send-new-change-order").click();
  const second = page.getByTestId("change-order").nth(1);
  await expect(second).toContainText("[CO-2] Quitar una ventana");
  await expect(second).toContainText("−$1,320.00");
  await expect(second).toHaveAttribute("data-status", "sent");

  const list = await call(page, `/api/projects/${projectId}/change-orders`, "GET");
  changeOrderId = list.json.changeOrders[0].id;
  // Sent: editing is refused, with the row untouched.
  const edit = await call(page, `/api/projects/${projectId}/change-orders/${changeOrderId}`, "PATCH", { title: "Otra cosa", amountCents: 1 });
  expect(edit.status).toBe(409);
  await page.goto(`/projects/${projectId}`);
  const href = await page.getByTestId("public-link").getAttribute("href");
  publicPath = new URL(href!, "http://127.0.0.1:3100").pathname;
  await expect(page.getByTestId("next-steps")).toContainText("Esperando que Ana López responda las órdenes de cambio");
});

test("the customer approves one and declines the other from their link, with their name; the updated total shows", async ({ page, browser }) => {
  const customer = await browser.newContext();
  const cp = await customer.newPage();
  await cp.goto(`http://127.0.0.1:3100${publicPath}`);
  const box = cp.getByTestId("customer-change-orders");
  await expect(box.getByTestId("customer-change-order")).toHaveCount(2);
  await expect(box).toContainText("Esperando tu respuesta");
  const first = box.getByTestId("decide").first();
  await expect(first.getByRole("button", { name: "Aprobar" })).toBeDisabled();
  await box.getByPlaceholder("Tu nombre").fill("Ana López");
  await first.getByRole("button", { name: "Aprobar" }).click();
  await expect(box.getByTestId("customer-change-order").first()).toHaveAttribute("data-status", "approved");
  await expect(box.getByTestId("customer-change-order").first()).toContainText("Ana López");
  await box.getByPlaceholder("Tu nombre").fill("Ana López");
  await box.getByTestId("decide").first().getByRole("button", { name: "Rechazar" }).click();
  await expect(box.getByTestId("customer-change-order").nth(1)).toHaveAttribute("data-status", "declined");
  await expect(box.getByTestId("decide")).toHaveCount(0);

  // The money: initial → approved changes → updated.
  const money = cp.getByTestId("customer-money");
  await expect(money.getByTestId("customer-initial")).toHaveText("$10,000.00");
  await expect(money.getByTestId("customer-changes")).toHaveText("+$800.00");
  await expect(money.getByTestId("customer-updated")).toHaveText("$10,800.00");
  await expect(money.getByTestId("customer-remaining")).toHaveText("$10,800.00");
  // Deciding again, or without a name, is refused.
  expect((await cp.request.post(`http://127.0.0.1:3100${publicPath}/change-orders/${changeOrderId}`, { data: { decision: "decline", name: "Otra" } })).status()).toBe(409);
  expect((await cp.request.post(`http://127.0.0.1:3100${publicPath}/change-orders/${changeOrderId}`, { data: { decision: "approve", name: "" } })).status()).toBe(400);
  await customer.close();

  await signIn(page);
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByTestId("contract-total")).toHaveText("$10,800.00");
  await expect(page.getByTestId("overview")).toContainText("inicial $10,000.00 · 1 cambio aprobado");
  await expect(page.getByTestId("overview")).toContainText("Orden de cambio aprobada: CO-1 · Ana López");
  await page.goto(`/projects/${projectId}?tab=cambios`);
  await expect(page.getByTestId("approved-changes")).toHaveText("+$800.00");
  await expect(page.getByTestId("updated-total")).toHaveText("$10,800.00");
  await expect(page.getByTestId("change-order").first()).toContainText("Aprobada");
  await expect(page.getByTestId("change-order").nth(1)).toContainText("Rechazada");
  await page.goto(`/projects/${projectId}?tab=avance`);
  await expect(page.getByTestId("remaining")).toHaveText("$10,800.00");
});

test("the next milestone invoice bills the approved change; the customer sees the deposit card and chooses ACH or card with each fee", async ({ page, browser, request }) => {
  await signIn(page);
  // The business already finished Stripe's sign-up (the stand-in says so); Settings reads it and learns the account takes ACH.
  const sql = db();
  await sql`update settings set stripe_account_id = 'acct_fake123'`;
  await sql.end();
  await page.goto("/settings");
  await expect(page.getByTestId("payments-state")).toHaveText("Activos");

  const sql2 = db();
  const [m] = await sql2`select id from milestones where project_id = ${projectId} order by position limit 1`;
  await sql2.end();
  const inv = await call(page, `/api/projects/${projectId}/milestones/${m.id}/invoice`, "POST");
  expect(inv.status).toBe(200);
  invoiceLink = `/i/${inv.json.token}`;
  await page.goto(`/documents/${inv.json.id}`);
  await expect(page.getByText("Deck de Ana — hito 1: Anticipo")).toBeVisible();
  await expect(page.getByText("Orden de cambio CO-1: Extender el deck 2 metros")).toBeVisible();
  await expect(page.getByText("$2,800.00").first()).toBeVisible();
  await page.goto(`/projects/${projectId}?tab=avance`);
  await expect(page.getByTestId("invoiced")).toHaveText("$2,800.00");
  await expect(page.getByTestId("remaining")).toHaveText("$8,000.00");

  const customer = await browser.newContext();
  const cp = await customer.newPage();
  await cp.goto(`http://127.0.0.1:3100${invoiceLink}`);
  const card = cp.getByTestId("payment-card");
  await expect(card).toContainText("Anticipo");
  await expect(card).toContainText("$2,800.00");
  await expect(card).toContainText("Deck de Ana · Ana López → Pintura Hernández · vence el");
  // Each method with its fee from the owner's settings: ACH 1% capped at $10, card 2.85%.
  const ach = cp.getByTestId("method-ach");
  const cardOpt = cp.getByTestId("method-card");
  await expect(ach).toContainText("1% · máx. $10.00 · +$10.00");
  await expect(cardOpt).toContainText("2.85% · +$79.80");
  await expect(cp.getByTestId("pay-button")).toHaveText("Pagar $2,810.00");
  await cardOpt.click();
  await expect(cp.getByTestId("pay-button")).toHaveText("Pagar $2,879.80");

  // Paying by card: Stripe gets the invoice amount, the fee as its own line, card only; Loro's cut stays on the invoice amount.
  let sentTo = "";
  await cp.route(`**${invoiceLink}/pay`, async (route) => {
    const res = await route.fetch({ maxRedirects: 0 });
    sentTo = res.headers().location ?? "";
    await route.fulfill({ body: "Stripe checkout (stand-in)" });
  });
  await cp.getByTestId("pay-button").click();
  await expect.poll(() => sentTo).toBe("https://checkout.stripe.test/pay/cs_test_fake");
  const calls = (await (await request.get(`${FAKE}/_calls`)).json()) as { url: string; body: string }[];
  const checkout = new URLSearchParams(calls.filter((c) => c.url === "/v1/checkout/sessions").at(-1)!.body);
  expect(checkout.get("line_items[0][price_data][unit_amount]")).toBe("280000");
  expect(checkout.get("line_items[1][price_data][unit_amount]")).toBe("7980");
  expect(checkout.get("line_items[1][price_data][product_data][name]")).toBe("Comisión por pago con tarjeta (2.85%) · $79.80");
  expect(checkout.get("payment_method_types[0]")).toBe("card");
  expect(checkout.get("payment_method_types[1]")).toBeNull();
  expect(checkout.get("payment_intent_data[application_fee_amount]")).toBe("2800");
  await customer.close();
});

test("the owner changes the fees in Settings and the pay screen follows; without ACH on the Stripe account, only card is offered", async ({ page, browser, request }) => {
  await signIn(page);
  await page.goto("/settings");
  const fees = page.getByTestId("method-fees");
  await fees.getByTestId("ach-fee").fill("0.5");
  await fees.getByTestId("ach-cap").fill("5");
  await fees.getByTestId("card-fee").fill("0");
  await fees.getByTestId("save-fees").click();
  await expect(fees.getByRole("status")).toContainText("Comisiones guardadas");
  // Out of range is refused.
  const bad = await call(page, "/api/settings", "POST", { fees: { achFeeBps: 5000, achFeeCapCents: 0, cardFeeBps: 0 } });
  expect(bad.status).toBe(400);

  const customer = await browser.newContext();
  const cp = await customer.newPage();
  await cp.goto(`http://127.0.0.1:3100${invoiceLink}`);
  await expect(cp.getByTestId("method-ach")).toContainText("0.5% · máx. $5.00 · +$5.00");
  await expect(cp.getByTestId("method-card")).toContainText("Sin comisión");
  await expect(cp.getByTestId("pay-button")).toHaveText("Pagar $2,805.00");

  // Stripe says the account can't take bank payments: after Settings reads it, ACH is simply not offered.
  await request.get(`${FAKE}/_stripe?ready=1&ach=0`);
  const sql = db();
  await sql`update settings set stripe_ach_enabled = false`;
  await sql.end();
  await page.goto("/settings");
  await expect(page.getByTestId("method-fees")).toContainText("todavía no acepta pagos por cuenta bancaria");
  await cp.goto(`http://127.0.0.1:3100${invoiceLink}`);
  await expect(cp.getByTestId("method-ach")).toHaveCount(0);
  await expect(cp.getByTestId("method-card")).toBeVisible();
  await expect(cp.getByTestId("pay-button")).toHaveText("Pagar $2,800.00");
  // Asking for ACH anyway is not honoured: the app falls back to the card total (no fee now), never to a method that wasn't offered.
  const forced = await cp.request.post(`http://127.0.0.1:3100${invoiceLink}/pay`, { form: { method: "ach" }, maxRedirects: 0 });
  expect(forced.status()).toBe(303);
  const calls = (await (await request.get(`${FAKE}/_calls`)).json()) as { url: string; body: string }[];
  const last = new URLSearchParams(calls.filter((c) => c.url === "/v1/checkout/sessions").at(-1)!.body);
  expect(last.get("payment_method_types[0]")).toBe("card");
  await customer.close();
});
