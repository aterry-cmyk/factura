import { expect, test } from "@playwright/test";
import { db, OWNER, resetDb, signIn, skipIntro, wizardSignup } from "./helpers";

// Emails about your own account: the forgot-password link, and the welcome on sign-up (plus the Loro
// team's heads-up). Email goes to the stand-in Resend in e2e/fake-services.mjs, which keeps each call.
test.use({ baseURL: "http://127.0.0.1:3101" });
test.describe.configure({ mode: "serial" });
const FAKE = "http://127.0.0.1:3199";

type Call = { url: string; body: string };
const emailsTo = async (to: string) =>
  ((await (await fetch(`${FAKE}/_calls`)).json()) as Call[])
    .filter((c) => c.url === "/emails")
    .map((c) => JSON.parse(c.body) as { to: string[]; subject: string; text: string; html: string })
    .filter((e) => e.to[0] === to);

test("forgot password: a link by email, a new password, and in", async ({ browser }) => {
  await resetDb();
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3101", storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  await skipIntro(page);
  await page.goto("/forgot");
  await page.getByLabel("Tu email").fill("nadie@example.com");
  await page.getByRole("button", { name: "Mandarme el enlace" }).click();
  // Same answer for an email with no account, and nothing is sent.
  await expect(page.getByTestId("forgot-sent")).toContainText("Si ese email tiene cuenta");
  expect(await emailsTo("nadie@example.com")).toHaveLength(0);

  await page.goto("/forgot");
  await page.getByLabel("Tu email").fill(OWNER.email.toUpperCase());
  await page.getByRole("button", { name: "Mandarme el enlace" }).click();
  await expect(page.getByTestId("forgot-sent")).toBeVisible();
  await expect.poll(async () => (await emailsTo(OWNER.email)).length).toBe(1);
  const [mail] = await emailsTo(OWNER.email);
  expect(mail.subject).toBe("Cambia tu contraseña de Loro AI");
  const link = /https?:\/\/\S+\/reset\?token=[\w-]+/.exec(mail.text)?.[0];
  expect(link).toBeTruthy();

  await page.goto(new URL(link!).pathname + new URL(link!).search);
  await page.getByLabel("Contraseña nueva").fill("NuevaClave2027");
  await page.getByRole("button", { name: /cambiar|guardar|change/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/reset"));
  await page.context().clearCookies();
  await signIn(page, { email: OWNER.email, password: "NuevaClave2027" });
  await expect(page.getByRole("heading", { name: "¿Qué hacemos hoy?" })).toBeVisible();
  // The link works once.
  await page.context().clearCookies();
  await page.goto(new URL(link!).pathname + new URL(link!).search);
  await expect(page.locator("main")).toContainText(/venció|ya se usó|no sirve|expired|used/i);
  await ctx.close();
});

test("a new business gets a welcome email, and the Loro team a heads-up", async ({ browser }) => {
  await resetDb({ admin: true });
  const sql = db();
  await sql`update platform set signups_open = true`;
  await sql.end();
  const ctx = await browser.newContext({ baseURL: "http://127.0.0.1:3101", locale: "es-US", storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  await skipIntro(page);
  await page.goto("/signup");
  await page.getByRole("link", { name: "Continuar con correo" }).click();
  await wizardSignup(page, { name: "Lucía Paredes", phone: "(571) 555-0177", company: "Paredes Painting", email: "lucia@example.com", password: "Prueba2026x", plan: "invoicing", whatsapp: false });
  await expect(page).toHaveURL(/\/welcome$/);
  await expect.poll(async () => (await emailsTo("lucia@example.com")).length).toBe(1);
  const [welcome] = await emailsTo("lucia@example.com");
  expect(welcome.subject).toBe("Bienvenido a Loro AI");
  expect(welcome.text).toContain("Nada le llega a tu cliente hasta que tú digas «Enviar».");
  await expect.poll(async () => (await emailsTo(OWNER.email)).filter((e) => e.subject.startsWith("🎉 Nueva cuenta")).length).toBe(1);
  const [alert] = (await emailsTo(OWNER.email)).filter((e) => e.subject.startsWith("🎉 Nueva cuenta"));
  expect(alert.subject).toBe("🎉 Nueva cuenta: Paredes Painting");
  expect(alert.text).toContain("pidió invoicing");
  const s2 = db();
  await s2`update platform set signups_open = false`;
  await s2.end();
  await ctx.close();
});
