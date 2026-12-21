import { expect, test } from "@playwright/test";
import { db, OWNER, resetDb, signIn } from "./helpers";

// The app stores require deleting the account inside the app.
test("an owner deletes their account from Mi cuenta, and the public privacy and support pages open", async ({ page }) => {
  await resetDb({ settings: { business_name: "Pintura Hernández" } });
  await signIn(page);
  await page.goto("/account");
  await page.getByTestId("delete-account").click();
  await expect(page.getByTestId("delete-account-form")).toContainText("Pintura Hernández");
  await expect(page.getByTestId("delete-confirm")).toBeDisabled();
  await page.getByTestId("delete-word").fill("eliminar");
  await page.getByTestId("delete-password").fill("wrong-password-1");
  await page.getByTestId("delete-confirm").click();
  await expect(page.getByRole("status")).toContainText("contraseña no es correcta");
  await page.getByTestId("delete-password").fill(OWNER.password);
  await page.getByTestId("delete-confirm").click();
  await expect(page).toHaveURL(/\/login/);
  const sql = db();
  expect((await sql`select count(*)::int as n from accounts`)[0].n).toBe(0);
  expect((await sql`select count(*)::int as n from users`)[0].n).toBe(0);
  await sql.end();

  // Signed out, the store pages still open.
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacidad" })).toBeVisible();
  await page.goto("/support?lang=en");
  await expect(page.getByRole("heading", { name: "Support" })).toBeVisible();
});
