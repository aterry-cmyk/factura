import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { resetDb, signIn } from "./helpers";

const FAKE = "http://127.0.0.1:3199";
const OUT = "test-results/estimator";
/** Two pictures to look at: the top of the screen as it's seen, and the whole page. */
const shot = async (page: Page, name: string) => {
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/${name}-full.png`, fullPage: true, animations: "disabled" });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${OUT}/${name}.png`, animations: "disabled" });
};
const calls = async (page: Page) => (await (await page.request.get(`${FAKE}/_calls`)).json()) as { url: string; body: string }[];

test.beforeAll(async () => {
  await resetDb({ settings: { state: "MD" } });
});

test("refuses the estimator's API without signing in", async ({ request }) => {
  for (const p of ["read", "examples", "preview", "products"]) expect((await request.post(`/api/estimator/${p}`, { data: {} })).status()).toBe(401);
});

/** A plain picture of the given colours, as a JPEG file the photo field takes. */
async function picture(page: Page, name: string, colours = "#c9b28a,#8a6d45") {
  const tab = await page.context().newPage();
  await tab.setViewportSize({ width: 800, height: 600 });
  await tab.setContent(`<body style="margin:0"><div style="width:800px;height:600px;background:linear-gradient(${colours})"></div>`);
  const buffer = await tab.screenshot({ type: "jpeg" });
  await tab.close();
  return { name, mimeType: "image/jpeg", buffer };
}

test("the job's address and two kitchen photos → what Loro sees → measurements and questions → the look → preview and products → an estimate to confirm", async ({ page }) => {

  await signIn(page);
  // The estimator lives in the ☰ menu.
  await page.getByTestId("open-drawer").click();
  await page.getByTestId("drawer").getByRole("link", { name: "Estimador" }).click();
  await expect(page.getByRole("heading", { name: "Estimador con IA" })).toBeVisible();
  const next = page.getByTestId("est-next");

  // 1. the space and its photo
  await next.click();
  await expect(page.locator(".est [role=alert]")).toHaveText("¿Qué vamos a estimar?");
  await page.locator("[data-space=kitchen]").click();
  await page.getByTestId("est-address").fill("  812 Maple Ave,   Rockville, MD 20850 ");
  await next.click();
  // No photo yet: it says so. Then two from the gallery at once, one taken off, another added.
  await next.click();
  await expect(page.locator(".est [role=alert]")).toHaveText("Toma o sube al menos una foto.");
  const file = page.getByTestId("est-file");
  await file.setInputFiles([await picture(page, "cocina.jpg"), await picture(page, "esquina.jpg", "#7d8f9b,#33414b")]);
  await expect(page.locator(".est-photo img")).toBeVisible();
  const thumbs = page.getByTestId("est-thumbs").locator("li");
  await expect(thumbs).toHaveCount(2);
  await expect(page.getByTestId("est-count")).toContainText("2 de 6 fotos");
  await expect(next).toHaveText("Leer las fotos →");
  await page.getByRole("button", { name: "Quitar la foto 2" }).click();
  await expect(thumbs).toHaveCount(1);
  await expect(next).toHaveText("Leer la foto →");
  await file.setInputFiles(await picture(page, "detalle.jpg", "#d9d2c5,#a89f8f"));
  await expect(thumbs).toHaveCount(2);
  // The second one becomes the main photo, the one the preview is made from.
  const second = await thumbs.nth(1).locator("img").getAttribute("src");
  await page.getByRole("button", { name: "Usar la foto 2 como principal" }).click();
  await expect(page.locator(".est-photo img")).toHaveAttribute("src", second!);
  await shot(page, "wide-photos");
  await next.click();

  // 2. what it sees: its suggestions, minus a roof (not a kitchen project) and minus the low-priority floor
  await expect(page.getByTestId("est-reading")).toContainText("gabinetes de roble");
  // Both photos went to the reading together, each one named.
  const read = (await calls(page)).filter((c) => c.url === "/v1/messages" && c.body.includes("record_space")).at(-1)!;
  const content = JSON.parse(read.body).messages[0].content as { type: string; text?: string }[];
  expect(content.filter((b) => b.type === "image")).toHaveLength(2);
  expect(content[0].text).toBe("Photo 1 of 2:");
  await shot(page, "wide-look");
  await expect(page.getByRole("heading", { name: "¿Remodelar esta cocina?" })).toBeVisible();
  await expect(page.locator("[data-trade=kitchen]")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-trade=flooring]")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("details [data-trade=roofing]")).toHaveCount(1); // offered under "Otros trabajos", never as a suggestion
  await expect(page.locator("[data-trade=roofing] .est-pri")).toHaveCount(0);
  await next.click();

  // 3. the kitchen's questions, the quality choice with AI example pictures
  await expect(page.getByRole("heading", { name: "Cocina" })).toBeVisible();
  await next.click();
  await expect(page.locator(".est [role=alert]")).toHaveText("Contesta las preguntas para sacar el precio.");
  // The tape: 12 × 14 ft makes it a medium kitchen of 168 sq ft, with no size question left to answer.
  const room = page.getByTestId("est-room").first();
  await room.getByLabel("Largo").fill("doce");
  await next.click();
  await expect(page.locator(".est [role=alert]")).toHaveText(/Hay una medida que no entiendo/);
  await room.getByLabel("Largo").fill("12");
  await room.getByLabel("Ancho").fill("14");
  await expect(page.getByTestId("est-measure-total")).toHaveText("Total: 168 pies² de piso");
  await expect(page.getByTestId("est-fixed")).toContainText("Mediana · 168 pies²");
  await expect(page.getByRole("button", { name: "Mediana · 120–200 pies²" })).toHaveCount(0);
  await shot(page, "wide-measure");
  await page.locator(".est-pic", { hasText: "Remodelación completa" }).click();
  await expect(page.locator(".est-pic", { hasText: "Remodelación completa" }).locator("img")).toHaveAttribute("src", /fal\.media/);
  await page.getByRole("button", { name: "Dejar la distribución", exact: true }).click();
  await page.getByRole("button", { name: "Agregar una isla" }).click();
  await next.click();

  // 4. the look: one pick per question
  await expect(page.getByRole("heading", { name: "El estilo" })).toBeVisible();
  const questions = page.locator(".est-q");
  await expect(questions).toHaveCount(5);
  for (let i = 0; i < 5; i++) await questions.nth(i).locator(".est-pic").nth(1).click();
  await next.click();

  // 5. the preview, made from the photo, and similar products at Home Depot
  const products = page.getByTestId("est-products");
  await expect(products.getByText("Gabinetes tipo shaker")).toBeVisible();
  await expect(products.getByRole("link").first()).toHaveAttribute("href", "https://www.homedepot.com/s/navy%20shaker%20cabinets");
  const sent = await calls(page);
  const preview = sent.find((c) => c.url === "/fal-ai/nano-banana/edit")!;
  const prompt = JSON.parse(preview.body).prompt as string;
  expect(prompt).toMatch(/fully remodeled with new cabinets/);
  expect(prompt).toMatch(/a kitchen island/);
  expect(prompt).toMatch(/soft greige painted cabinets/);
  await next.click();

  // 6. where it is, the price range and time on site
  await expect(page.getByTestId("est-where")).toHaveText("Dirección del trabajo: 812 Maple Ave, Rockville, MD 20850");
  await expect(page.getByTestId("est-total")).toHaveText("$43,000–$82,000");
  await expect(page.getByTestId("est-time")).toHaveText("4 semanas–10 semanas");
  await page.getByTestId("est-make").click();

  // 7. Loro's own review: every line is a suggested price he has to confirm
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();
  const items = page.getByTestId("item");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0).getByText("Precio sugerido")).toBeVisible();
  await expect(items.nth(0).getByText(/Rango típico \$38,000–\$70,000/)).toBeVisible();
  const step = page.getByRole("button", { name: "Siguiente" });
  await expect(step).toBeDisabled();
  await items.nth(0).getByLabel("Confirmo este precio").check();
  await items.nth(1).getByLabel("Confirmo este precio").check();
  await page.getByLabel("Nombre del cliente").fill("Ana López");
  await step.click();

  await expect(page.getByRole("heading", { name: "¿A quién se la mandamos?" })).toBeVisible();
  await step.click();
  await page.getByLabel("Nombre de tu empresa").fill("Remodelaciones Hernández");
  await page.getByLabel("Tu nombre").fill("José Hernández");
  await page.getByLabel("Tu correo").fill("jose@example.com");
  await step.click();
  await page.getByLabel("¿En qué estado trabajas?").selectOption("MD");
  await page.getByRole("button", { name: "No", exact: true }).click();
  await step.click();
  await page.getByRole("button", { name: "En 15 días" }).click();
  await step.click();
  await page.getByLabel("Cheque").check();
  await page.getByRole("button", { name: "Crear" }).click();

  await expect(page).toHaveURL(/\/documents\//);
  await expect(page.getByRole("heading", { name: /Estimado P-/ })).toBeVisible();
  const doc = page.getByTestId("doc");
  await expect(doc.getByText("Cocina: Remodelación completa · mediana · 168 pies²")).toBeVisible();
  await expect(doc.getByText(/Tiempo de trabajo estimado: 4 semanas–10 semanas/)).toBeVisible();
  await expect(doc.getByText(/Medidas tomadas en la visita: Cocina: 12 × 14 pies \(168 pies²\)\./)).toBeVisible();
  await expect(doc.getByTestId("doc-job-address")).toContainText("812 Maple Ave, Rockville, MD 20850");
  await expect(doc.getByText(/Gabinetes tipo shaker/)).toBeVisible();
});

test("a room Loro can't see in the photo is never a dead end: it says what it sees, how to take a better one, and he carries on", async ({ page }) => {
  await signIn(page);
  await page.goto("/estimator");
  const next = page.getByTestId("est-next");
  await page.locator("[data-space=bathroom]").click();
  await next.click();
  await page.getByTestId("est-file").setInputFiles(await picture(page, "mano.jpg", "#222,#555"));
  await next.click();

  const unseen = page.getByTestId("est-unseen");
  await expect(unseen).toContainText("Loro no alcanzó a ver baño en la foto.");
  await expect(unseen).toContainText("Solo veo una mano frente a la cámara.");
  await expect(page.getByTestId("est-tips")).toHaveText("Para una mejor lectura: Da un paso atrás hasta una esquina del baño.");
  await shot(page, "wide-unseen");
  await expect(page.getByTestId("est-reading")).toHaveCount(0);
  // Back to the photos to take it off…
  await page.getByTestId("est-change-photos").click();
  await page.getByTestId("est-remove").click();
  await expect(page.getByTestId("est-thumbs")).toHaveCount(0);
  // …or carry on with it and pick the work himself: the bathroom's projects are all there.
  await page.getByTestId("est-file").setInputFiles(await picture(page, "mano.jpg", "#222,#555"));
  await next.click();
  await expect(unseen).toBeVisible();
  await expect(page.getByRole("heading", { name: "¿Remodelar este baño?" })).toBeVisible();
  await page.locator("[data-trade=bathroom]").click();
  await next.click();
  await expect(page.getByRole("heading", { name: "Baño", exact: true })).toBeVisible();
  // A bathroom is priced by its kind, so the tape's numbers are written down, not asked for.
  await expect(page.getByTestId("est-measure")).toContainText("Queda anotado en el estimado.");
});

test("floors are priced by the measured square feet, room by room", async ({ page }) => {
  await signIn(page);
  await page.goto("/estimator");
  const next = page.getByTestId("est-next");
  await page.locator("[data-space=none]").click();
  await next.click();
  await page.locator("[data-trade=flooring]").click();
  await next.click();

  const rooms = page.getByTestId("est-room");
  await rooms.nth(0).getByLabel("Cuarto o área").fill("Sala");
  await rooms.nth(0).getByLabel("Largo").fill("20");
  await rooms.nth(0).getByLabel("Ancho").fill("15");
  await page.getByRole("button", { name: "+ Agregar otra medida" }).click();
  await rooms.nth(1).getByLabel("Largo").fill("12' 6\"");
  await rooms.nth(1).getByLabel("Ancho").fill("4");
  await expect(page.getByTestId("est-measure-total")).toHaveText("Total: 350 pies² de piso");
  await expect(page.getByTestId("est-fixed")).toContainText("350 pies²");
  await page.getByRole("button", { name: /Vinil de lujo/ }).click();
  await next.click();
  // 350 sq ft × $5–$8.50, rounded out to $250.
  await expect(page.getByTestId("est-total")).toHaveText("$1,750–$3,000");
  await expect(page.locator(".est-break")).toContainText("Medidas: Sala 20 × 15 pies (300 pies²); 12' 6\" × 4 pies (50 pies²)");
  // Taking the second room off puts the first one's number back.
  await page.getByRole("button", { name: "← Atrás" }).click();
  await page.getByRole("button", { name: "Quitar la medida 2" }).click();
  await expect(page.getByTestId("est-fixed")).toContainText("300 pies²");
});

test("on a phone: the address, six photos and the measurements fit the screen, every control big enough to tap", async ({ browser }) => {
  test.setTimeout(180_000);
  for (const size of [{ width: 320, height: 568 }, { width: 393, height: 852 }]) {
    const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3100", locale: "es-US", storageState: "e2e/intro-seen.json", viewport: size, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const tag = `${size.width}`;
    const fits = async (where: string) => {
      const m = await page.evaluate(() => {
        const small: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>(".est button, .est label.btn, .est input:not(.sr):not([type=range]), .est select")) {
          const b = el.getBoundingClientRect();
          if (b.width && (b.height < 32 || b.right > window.innerWidth + 0.5 || b.left < 0)) small.push(`${el.tagName.toLowerCase()} "${el.getAttribute("aria-label") ?? el.textContent?.trim() ?? ""}" ${Math.round(b.width)}×${Math.round(b.height)} to ${Math.round(b.right)}`);
        }
        return { small, page: document.documentElement.scrollWidth, screen: window.innerWidth };
      });
      expect(m.small, `${where}: too small or cut off`).toEqual([]);
      expect(m.page, `${where}: the page scrolls sideways`).toBeLessThanOrEqual(m.screen);
    };
    await signIn(page);
    await page.goto("/estimator");
    const next = page.getByTestId("est-next");
    await page.locator("[data-space=room]").click();
    await page.getByTestId("est-address").fill("12345 Old Georgetown Road, Apartment 1204, North Bethesda, MD 20852");
    await fits(`start ${tag}`);
    await shot(page, `phone-${tag}-start`);
    await next.click();
    await fits(`photos, none ${tag}`);
    await shot(page, `phone-${tag}-photos-none`);
    const six = await Promise.all(["#c9b28a,#8a6d45", "#7d8f9b,#33414b", "#d9d2c5,#a89f8f", "#58705a,#243026", "#b5674d,#5a2f22", "#e8e2d4,#b9b09c"].map((c, i) => picture(page, `f${i}.jpg`, c)));
    await page.getByTestId("est-file").setInputFiles(six);
    await expect(page.getByTestId("est-thumbs").locator("li")).toHaveCount(6);
    await expect(page.getByTestId("est-count")).toContainText("6 de 6 fotos");
    await expect(page.getByTestId("est-file")).toHaveCount(0); // full: nothing more to add until one comes off
    await fits(`photos, six ${tag}`);
    await shot(page, `phone-${tag}-photos-six`);
    await next.click();
    await expect(page.getByTestId("est-reading")).toBeVisible();
    await fits(`look ${tag}`);
    await shot(page, `phone-${tag}-look`);
    await page.locator("[data-trade=kitchen]").click(); // Loro's own suggestion off: only the paint
    await page.locator("[data-trade=painting]").first().click();
    await next.click();
    // Painting inside: rooms with their ceiling.
    await page.getByRole("button", { name: "Interior", exact: true }).click();
    const rooms = page.getByTestId("est-room");
    await rooms.nth(0).getByLabel("Cuarto o área").fill("Sala");
    await rooms.nth(0).getByLabel("Largo").fill("24");
    await rooms.nth(0).getByLabel("Ancho").fill("12");
    await rooms.nth(0).getByLabel("Techo").fill("10");
    await page.getByRole("button", { name: "+ Agregar otra medida" }).click();
    await rooms.nth(1).getByLabel("Largo").fill("12");
    await rooms.nth(1).getByLabel("Ancho").fill("12");
    await expect(page.getByTestId("est-measure-total")).toHaveText("Total: 432 pies² de piso · 1,104 pies² de pared");
    await expect(page.getByTestId("est-fixed")).toContainText("2 cuartos");
    await fits(`measure ${tag}`);
    await shot(page, `phone-${tag}-measure`);
    await ctx.close();
  }
});
