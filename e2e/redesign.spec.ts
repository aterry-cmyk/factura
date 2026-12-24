import { expect, test } from "@playwright/test";
import { db, resetDb, signIn, wizardSignup } from "./helpers";

// The new Loro (Dec 22): the front door, the step-by-step sign-up with a plan, Loro's first-time
// guide, the four icons at the bottom and the ☰ menu (like Claude's app), and estimates in Proyectos.
test.describe.configure({ mode: "serial" });

test("a new contractor sees the front door, signs up step by step onto the 14-day trial and meets Loro's guide", async ({ browser }) => {
  await resetDb();
  const sql = db();
  await sql`update platform set signups_open = true`;
  await sql.end();
  // A brand-new phone: nothing seen yet.
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3100", locale: "es-US", storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  // The door replaced the opening story (Dec 24): the collage, the headline and the two ways in.
  await page.goto("/login");
  await expect(page.getByTestId("intro")).toHaveCount(0);
  await expect(page.getByTestId("auth-collage")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tú hablas, Loro factura." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Continuar con teléfono" })).toBeVisible();
  // No Apple button on the website: that one is in the iPhone app.
  await expect(page.getByText(/Apple/)).toHaveCount(0);
  await page.getByRole("link", { name: "Continuar con correo" }).click();
  await page.getByRole("link", { name: "Crear cuenta" }).click();
  await expect(page).toHaveURL(/\/signup\?via=email/);

  await wizardSignup(page, { name: "Mario Vega", birthday: "1988-03-14", company: "Vega Drywall", phone: "(571) 555-0190", email: "mario@example.com", password: "Prueba2026x", plan: "invoicing", whatsapp: true });
  await expect(page).toHaveURL(/\/welcome$/);
  const s2 = db();
  const [r] = await s2`select a.plan, a.requested_plan, a.name, u.phone, u.birthday::text as birthday, u.whatsapp_wanted
    from users u join memberships m on m.user_id = u.id join accounts a on a.id = m.account_id where u.email = 'mario@example.com'`;
  // Finish setup in the database so the test reaches Home (the setup screens have their own test).
  await s2`update settings set onboarded = true, payment_methods = ${s2.json({ cash: { enabled: true } })} where business_name = 'Vega Drywall'`;
  await s2`update platform set signups_open = false`;
  await s2.end();
  expect(r).toMatchObject({ plan: "trial", requested_plan: "invoicing", name: "Vega Drywall", phone: "+15715550190", birthday: "1988-03-14", whatsapp_wanted: true });

  await page.goto("/");
  const tour = page.getByTestId("loro-tour");
  await expect(tour).toBeVisible();
  await expect(tour).toContainText("Soy Loro");
  for (let i = 0; i < 6; i++) await tour.getByTestId("tour-next").click();
  // Asked for WhatsApp → the last stop offers to connect it.
  await expect(tour).toContainText("WhatsApp");
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/account/tour") && r.request().method() === "POST");
  await tour.getByTestId("tour-next").click();
  await expect(tour).toHaveCount(0);
  await saved;
  await page.reload();
  await expect(page.getByTestId("loro-tour")).toHaveCount(0);
  await ctx.close();
});

test("like Claude's app: four icons at the bottom, the rest in the ☰ menu", async ({ page }) => {
  await resetDb({ settings: { business_name: "Pintura Hernández" } });
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  const rail = page.locator("nav.rail");
  await expect(rail.locator("a")).toHaveCount(4);
  for (const name of ["Loro", "Facturas", "Estimados", "Ajustes"]) await expect(rail.getByRole("link", { name, exact: true })).toBeVisible();
  // No words under the icons.
  await expect(rail).not.toContainText("Facturas");
  await expect(rail.getByRole("link", { name: "Loro", exact: true })).toHaveAttribute("aria-current", "page");

  await rail.getByRole("link", { name: "Estimados", exact: true }).click();
  await expect(page).toHaveURL(/\/documents\?kind=estimate/);
  await expect(rail.getByRole("link", { name: "Estimados", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(rail.getByRole("link", { name: "Facturas", exact: true })).not.toHaveAttribute("aria-current", "page");
  await rail.getByRole("link", { name: "Facturas", exact: true }).click();
  await expect(page).toHaveURL(/\/documents\?kind=invoice/);
  await expect(rail.getByRole("link", { name: "Facturas", exact: true })).toHaveAttribute("aria-current", "page");

  await rail.getByRole("link", { name: "Ajustes", exact: true }).click();
  await expect(page).toHaveURL(/\/more$/);
  await expect(page.getByTestId("more-plan")).toHaveText("Cortesía");
  await expect(rail.getByRole("link", { name: "Ajustes", exact: true })).toHaveAttribute("aria-current", "page");
  // "Ver el recorrido" brings Loro's guide back on Home; it points at each icon.
  await page.getByTestId("more-tour").click();
  const tour = page.getByTestId("loro-tour");
  await expect(tour).toBeVisible();
  await tour.getByTestId("tour-next").click();
  await expect(tour).toContainText("me hablas o me escribes");
  await tour.getByRole("button", { name: "Saltar" }).click();

  // ☰: clients, projects, prices, estimator and settings.
  await page.getByTestId("open-drawer").click();
  const drawer = page.getByTestId("drawer");
  for (const name of ["Clientes", "Proyectos", "Mis precios", "Estimador", "WhatsApp y mensajes", "La voz de Loro", "Mi cuenta"])
    await expect(drawer.getByRole("link", { name })).toBeVisible();
  await drawer.getByRole("link", { name: "Clientes" }).click();
  await expect(page).toHaveURL(/\/clients$/);
  await expect(page.getByTestId("drawer")).toHaveCount(0);

  // Home's voice button asks factura or estimado and says where each goes.
  await rail.getByRole("link", { name: "Loro", exact: true }).click();
  await page.getByTestId("mic").click();
  await page.getByRole("button", { name: "Estimado", exact: true }).click();
  await expect(page.getByTestId("kind-goes")).toContainText("Va a Proyectos");
  await page.getByRole("button", { name: "Factura", exact: true }).click();
  await expect(page.getByTestId("kind-goes")).toContainText("Va a Facturas");
});

test("estimates wait in Proyectos until they become a project", async ({ page }) => {
  await signIn(page);
  const r = await page.evaluate(async () => {
    const res = await fetch("/api/documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      kind: "estimate", lang: "es", customer: { name: "Lucía Ramírez" }, business: { name: "Pintura Hernández" },
      items: [{ description: "Cerca de madera", quantity: 1, unitPriceCents: 480000, source: "typed", confirmed: true }],
      state: "", taxEnabled: false, dueDays: 15, reminderDays: 0, paymentMethods: { cash: { enabled: true } }, notes: "", transcript: "",
    }) });
    return { status: res.status, json: await res.json() };
  });
  expect(r.status).toBe(200);
  await page.goto(`/projects?new=${r.json.id}`);
  const list = page.getByTestId("estimate-list");
  await expect(list).toContainText("Lucía Ramírez");
  await expect(list).toContainText("$4,800.00");
  await expect(list.locator("li.is-new")).toContainText("Revisar");
});

test("the new screens fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/login", "/login?via=phone", "/login?via=email", "/signup"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
  }
  await signIn(page);
  for (const path of ["/", "/more", "/projects", "/documents?kind=invoice"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
  }
});
