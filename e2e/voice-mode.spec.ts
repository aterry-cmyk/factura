import { expect, test, type Page } from "@playwright/test";
import { resetDb, signIn } from "./helpers";

// Listening, full screen: the microphone in the menu opens it, the words appear under the orb, and
// "Listo" either writes the invoice or says it heard no job. The test servers have server
// transcription on, so the page records and /api/transcribe turns it into text: the page gets a
// stand-in recorder, and /api/transcribe answers with whatever the test "said".
const fakeRecorder = () => {
  const stream = { getTracks: () => [{ stop() {} }] };
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => stream }, configurable: true });
  class FakeRecorder {
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob([new Uint8Array(800)], { type: "audio/webm" }) });
      this.onstop?.();
    }
  }
  Object.defineProperty(window, "MediaRecorder", { value: FakeRecorder, configurable: true });
};

async function say(page: Page, text: string) {
  await page.route("**/api/transcribe", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ text }) }));
}

test.beforeAll(async () => {
  await resetDb({ settings: { business_name: "Pintura Hernández" } });
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(fakeRecorder);
  await page.setViewportSize({ width: 390, height: 844 });
});

test("a greeting is not a job: Loro says what it heard instead of opening a $0 invoice", async ({ page }) => {
  await signIn(page);
  await say(page, "Hola");
  await page.getByTestId("rail-mic").click();
  const vm = page.getByTestId("voice-mode");
  await expect(vm).toBeVisible();
  await expect(vm.getByRole("status")).toHaveText("Te escucho");
  await vm.getByTestId("voice-done").click();
  await expect(vm.getByTestId("voice-nothing")).toContainText("Solo escuché «Hola»");
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toHaveCount(0);
  // Closing goes back to Home with nothing half made.
  await vm.getByTestId("voice-close").click();
  await expect(vm).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Dime qué necesitas" })).toBeVisible();
});

test("the job said out loud becomes an invoice to review", async ({ page }) => {
  await signIn(page);
  await say(page, "Factura para Juan, pintar la cocina 2200");
  await page.getByTestId("mic").click();
  const vm = page.getByTestId("voice-mode");
  // Factura/Estimado sits at the top, and says where each one goes.
  await vm.getByRole("button", { name: "Factura", exact: true }).click();
  await expect(vm.getByTestId("kind-goes")).toContainText("Va a Facturas");
  await vm.getByTestId("voice-done").click();
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();
  await expect(vm).toHaveCount(0);
  await expect(page.getByLabel("Nombre del cliente")).toHaveValue("Juan");
});

test("from another page the microphone goes Home and opens listening; the keyboard button opens the typing box", async ({ page }) => {
  await signIn(page);
  await page.goto("/projects");
  await page.getByTestId("rail-mic").click();
  await expect(page).toHaveURL(/\/$/);
  const vm = page.getByTestId("voice-mode");
  await expect(vm).toBeVisible();
  await vm.getByRole("button", { name: "Escribir" }).click();
  await expect(vm).toHaveCount(0);
  await expect(page.getByLabel("O escríbelo aquí")).toBeVisible();
});

test("on a phone the account menu, the chat and the period picker open as full sheets", async ({ page }) => {
  await signIn(page);
  await expect(page.getByTestId("tb-who")).toContainText("Hola");
  await page.getByLabel("Menú de la cuenta").click();
  const panel = page.locator(".menu-panel");
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(840);
  await page.keyboard.press("Escape");
  await page.mouse.click(195, 100);

  await page.getByTestId("loro-fab").click();
  const chat = page.getByTestId("loro-panel");
  await expect(chat).toBeVisible();
  await expect.poll(async () => Math.round((await chat.boundingBox())!.y)).toBe(0);
  expect(Math.round((await chat.boundingBox())!.height)).toBeGreaterThanOrEqual(840);
  await expect(page.locator("nav.rail")).toBeHidden();
  await chat.getByRole("button", { name: "Atrás" }).click();
  await expect(page.locator("nav.rail")).toBeVisible();

  await page.goto("/documents?kind=invoice");
  await page.locator("details.sheet-pick summary").click();
  const sheet = page.locator(".bsheet");
  await expect(sheet).toBeVisible();
  expect(Math.round((await sheet.boundingBox())!.y + (await sheet.boundingBox())!.height)).toBeGreaterThanOrEqual(840);
  await expect(sheet.getByRole("link", { name: "Últimos 30 días" })).toBeVisible();
});
