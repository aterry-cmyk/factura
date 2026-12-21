import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { resetDb, signIn } from "./helpers";

const call = (page: Page, url: string, method: string, data?: object) =>
  page.evaluate(async ([u, m, body]) => {
    const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, [url, method, data] as const);

// Screenshots of every signed-in screen, desktop and phone, for a design review. Runs only with
// SCREENS=1 and writes to test-results/screens/.

test.skip(!process.env.SCREENS, "set SCREENS=1 to take the screenshots");
test.describe.configure({ mode: "serial" });

const OUT = "test-results/screens";
let projectId = "";
let estimateId = "";

test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  await resetDb();
});

test("seed and shoot", async ({ page }) => {
  await signIn(page);
  const est = await call(page, "/api/documents", "POST", {
    kind: "estimate", lang: "es",
    customer: { name: "Ana López", company: "", email: "ana@example.com", phone: "3015550100" },
    business: { name: "Pintura Hernández", phone: "301-555-0199" },
    items: [{ description: "Remodelación de baño", quantity: 1, unitPriceCents: 2_500_000, source: "said" }, { description: "Azulejo porcelanato", quantity: 120, unitPriceCents: 1_200, source: "said" }],
    state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true } },
  });
  estimateId = est.json.id;
  await call(page, `/api/documents/${estimateId}/status`, "POST", { status: "sent" });
  const proj = await call(page, "/api/projects", "POST", {
    name: "Remodelación de baño", description: "Baño principal completo", customer: { name: "Ana López", company: "", email: "ana@example.com", phone: "3015550100" },
    totalCents: 2_500_000, lang: "es", estimateId: null, planSource: "template",
    plan: [
      { name: "Anticipo", sharePercent: 10, days: 1, steps: ["Estimado aceptado y fecha de inicio acordada"] },
      { name: "Inicio y preparación", sharePercent: 20, days: 3, steps: ["Proteger el área", "Demolición", "Retiro de escombros"] },
      { name: "Trabajo principal", sharePercent: 40, days: 7, steps: ["Plomería", "Azulejo"] },
      { name: "Acabados", sharePercent: 20, days: 3, steps: ["Muebles", "Pintura"] },
      { name: "Entrega final", sharePercent: 10, days: 1, steps: ["Recorrido final"] },
    ],
  });
  projectId = proj.json.id;
  await call(page, `/api/projects/${projectId}/change-orders`, "POST", { title: "Mampara de vidrio", description: "Cambio de cortina por mampara", amountCents: 85_000, send: true });

  const shots: [string, string][] = [
    ["home", "/"], ["documents", "/documents"], ["document", `/documents/${estimateId}`], ["estimator", "/estimator"],
    ["projects", "/projects"], ["project-new", "/projects/new"], ["project", `/projects/${projectId}`], ["project-proposal", `/projects/${projectId}?tab=propuesta`],
    ["project-timeline", `/projects/${projectId}?tab=cronograma`], ["project-progress", `/projects/${projectId}?tab=avance`], ["project-changes", `/projects/${projectId}?tab=cambios`],
    ["project-money", `/projects/${projectId}?tab=dinero`], ["project-pnl", `/projects/${projectId}/pnl`], ["clients", "/clients"], ["prices", "/prices"],
    ["settings", "/settings"], ["settings-crew", "/settings/crew"], ["account", "/account"],
  ];
  for (const [w, h, tag] of [[1440, 900, "desktop"], [390, 844, "phone"]] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const [name, url] of shots) {
      await page.goto(url);
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.screenshot({ path: `${OUT}/${tag}-${name}.png`, fullPage: true });
    }
    await page.goto(`/projects/${projectId}`);
    await page.getByTestId("loro-fab").click({ force: true }).catch(() => {});
    await page.screenshot({ path: `${OUT}/${tag}-loro-panel.png`, fullPage: false });
  }
  expect(projectId).toBeTruthy();
});
