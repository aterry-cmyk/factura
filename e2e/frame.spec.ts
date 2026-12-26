import { expect, test } from "@playwright/test";
import { resetDb, signIn } from "./helpers";

// The signed-in frame (top bar, icon rail) stays put while pages change. A page's entry animation
// once moved it a bar's height down and a rail's width in on every navigation.
test.beforeAll(async () => {
  await resetDb();
});

test("the top bar and the rail never leave their corner while a page comes in", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page);
  await expect(page.getByRole("heading", { name: "¿Qué hacemos hoy?" })).toBeVisible();
  // Every frame from here on: where the bar and the rail are.
  await page.evaluate(() => {
    const w = window as unknown as { __frame: number[][] };
    w.__frame = [];
    const tick = () => {
      const bar = document.querySelector(".topbar")?.getBoundingClientRect();
      const rail = document.querySelector(".rail")?.getBoundingClientRect();
      if (bar && rail) w.__frame.push([bar.left, bar.top, rail.left, rail.top]);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  for (const [tab, title] of [["invoices", "Facturas"], ["estimates", "Estimados"], ["/more", "Ajustes"], ["/", "Hola"]] as const) {
    await page.locator(`.rail a[data-tab="${tab}"]`).click();
    await expect(page.getByTestId("tb-who")).toContainText(title);
    await expect(page.locator(`.rail a[data-tab="${tab}"]`)).toHaveAttribute("aria-current", "page");
    await page.waitForTimeout(450);
  }
  const seen = await page.evaluate(() => (window as unknown as { __frame: number[][] }).__frame);
  expect(seen.length).toBeGreaterThan(40);
  const top = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--top-h")) || 64);
  for (const [barLeft, barTop, railLeft, railTop] of seen) {
    expect([barLeft, barTop, railLeft]).toEqual([0, 0, 0]);
    expect(railTop).toBe(top);
  }
});

test("each rail icon says its name when the pointer rests on it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page);
  for (const [tab, name] of [["/", "Loro"], ["invoices", "Facturas"], ["estimates", "Estimados"], ["/more", "Ajustes"]] as const) {
    const link = page.locator(`.rail a[data-tab="${tab}"]`);
    await expect(link).toHaveAttribute("aria-label", name);
    await link.hover();
    await expect.poll(() => link.evaluate((el) => getComputedStyle(el, "::after").visibility)).toBe("visible");
    expect(await link.evaluate((el) => getComputedStyle(el, "::after").content)).toContain(name);
  }
});
