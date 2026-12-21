import { expect, test } from "@playwright/test";
import { db, resetDb, signIn } from "./helpers";

// Team logins end to end: the owner invites someone from Settings → Team, the link joins the owner's
// account (no new business), the member works in the same account but can't manage the team or the
// business settings, and removing them signs them out.
test.describe.configure({ mode: "serial" });

test("an owner invites a team member who joins the same account", async ({ page, browser }) => {
  const accountId = await resetDb({ settings: { business_name: "Pintura Hernández" } });
  await signIn(page);
  await page.goto("/settings");
  await page.locator('a[href="/settings/team"]').click();
  await expect(page).toHaveURL(/\/settings\/team$/);
  await page.getByLabel("Email").fill("luis@example.com");
  await page.getByRole("button", { name: /Crear invitación|Create invitation/ }).click();
  const link = (await page.getByTestId("one-time-link").textContent()) ?? "";
  expect(link).toMatch(/\/signup\?invite=/);
  await expect(page.locator('[data-invite="luis@example.com"]')).toBeVisible();

  // The invited person signs up from the link, in their own browser.
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3100", locale: "es-US" });
  const member = await ctx.newPage();
  await member.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await expect(member.getByText("Pintura Hernández")).toBeVisible();
  await expect(member.getByLabel("Tu email")).toHaveValue("luis@example.com");
  await member.getByLabel("Tu nombre").fill("Luis Gómez");
  await member.locator("#password").fill("Prueba2026x");
  await member.locator("form button.btn.primary").click();
  await expect(member).not.toHaveURL(/\/signup/);

  // No second business was made: Luis is a member of José's account.
  const sql = db();
  const accounts = await sql`select count(*)::int as n from accounts`;
  const [m] = await sql`select m.account_id, m.role from memberships m join users u on u.id = m.user_id where u.email = 'luis@example.com'`;
  await sql.end();
  expect(accounts[0].n).toBe(1);
  expect([String(m.account_id), m.role]).toEqual([accountId, "member"]);

  // A member can't manage the team or the business.
  expect((await member.goto("/settings/team"))?.status()).toBe(404);
  await member.goto("/settings");
  await expect(member.getByTestId("member-settings")).toBeVisible();
  const r = await member.evaluate(async () => (await fetch("/api/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "x@example.com" }) })).status);
  expect(r).toBe(403);
  const s = await member.evaluate(async () => (await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business: { name: "Hacked" } }) })).status);
  expect(s).toBe(403);

  // The owner removes Luis; his session ends.
  await page.reload();
  page.once("dialog", (d) => d.accept());
  await page.locator('[data-member="luis@example.com"]').getByRole("button").click();
  await expect(page.locator('[data-member="luis@example.com"]')).toHaveCount(0);
  await member.goto("/");
  await expect(member).toHaveURL(/\/login/);
  await ctx.close();
});
