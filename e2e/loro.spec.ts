import { expect, test } from "@playwright/test";
import { resetDb, signIn } from "./helpers";

// Talking to Loro on the page you're on: the panel on any page, the inline chat on a project,
// and a plan asked for in words landing in the new-project form.

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await resetDb();
});

test("the panel answers from the page's own numbers, on any page", async ({ page }) => {
  await signIn(page);
  await page.goto("/documents");
  await expect(page.getByTestId("loro-panel")).toBeHidden();
  await page.getByTestId("loro-fab").click();
  await expect(page.getByTestId("loro-panel")).toBeVisible();
  await expect(page.getByTestId("loro-suggestions").getByRole("button").first()).toContainText("¿Cuánto me deben?");
  await page.getByTestId("loro-input").fill("¿Cuánto me deben?");
  await page.getByTestId("loro-send").click();
  await expect(page.getByTestId("loro-user")).toHaveText("¿Cuánto me deben?");
  // The fake model answers in bold; the box shows plain text.
  await expect(page.getByTestId("loro-reply")).toHaveText("Te deben $0.00 en facturas enviadas.");
  // The conversation survives a reload of the same page and is per page.
  await page.reload();
  await page.getByTestId("loro-fab").click();
  await expect(page.getByTestId("loro-reply")).toHaveText("Te deben $0.00 en facturas enviadas.");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("loro-panel")).toBeHidden();
});

test("on a new project, asking for the plan in words fills the form", async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/projects/new");
  // Inline chat beside the form; the top-bar button goes to it instead of opening a second one.
  await expect(page.getByTestId("loro-chat")).toBeVisible();
  await page.getByTestId("loro-fab").click();
  await expect(page.getByTestId("loro-panel")).toBeHidden();
  await expect(page.getByTestId("loro-input")).toBeFocused();
  await page.getByLabel("Nombre del proyecto").fill("Baño principal");
  await page.getByTestId("project-total").fill("10000");
  await page.getByTestId("loro-input").fill("Hazlo en 4 hitos con 20% de anticipo");
  await page.getByTestId("loro-send").click();
  await expect(page.getByTestId("loro-reply")).toContainText("puse el plan en el formulario");
  await expect(page.getByTestId("plan-source")).toHaveText("Propuesto por Loro");
  await expect(page.getByLabel("Hito 1", { exact: true })).toHaveValue("Anticipo");
  await expect(page.getByLabel("Hito 4", { exact: true })).toHaveValue("Entrega");
  await expect(page.getByTestId("ms-amount").nth(2)).toHaveText("$4,000.00");
  await expect(page.getByTestId("share-sum")).toContainText("100%");
  await page.getByLabel("Cliente", { exact: true }).fill("Ana López");
  await page.getByTestId("create-project").click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  // On the project page the chat reads the project's own money.
  await page.getByTestId("loro-input").fill("¿Cuánto es el contrato?");
  await page.getByTestId("loro-send").click();
  await expect(page.getByTestId("loro-reply")).toContainText("El contrato es de $10,000.00");
});

test("an empty conversation is refused before anything is asked", async ({ page }) => {
  await signIn(page);
  const status = await page.evaluate(async () => (await fetch("/api/loro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: "/projects/new", messages: [] }) })).status);
  expect(status).toBe(400);
});
