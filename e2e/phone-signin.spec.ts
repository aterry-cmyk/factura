import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { db, OWNER, resetDb } from "./helpers";

// The front door and "Continuar con teléfono", end to end: the number, the texted code (caught by
// the stand-in Telnyx in e2e/fake-services.mjs), and the three things the server can answer: he's
// in, he's new (the sign-up questions, no password), or an account has the number on file and he
// signs in with his email once to connect it. Runs on 3101: the copy that has Loro's texting number.
test.use({ baseURL: "http://127.0.0.1:3101" });
test.describe.configure({ mode: "serial" });

const FAKE = "http://127.0.0.1:3199";
const NEW = { typed: "7035550142", shown: "(703) 555-0142", e164: "+17035550142" };
const ON_FILE = { typed: "7035550199", shown: "(703) 555-0199", e164: "+17035550199" };

/** Every text Loro's number sent to this phone, oldest first. */
async function textsTo(request: APIRequestContext, to: string): Promise<string[]> {
  const calls = (await (await request.get(`${FAKE}/_calls`)).json()) as { url: string; body: string }[];
  return calls.filter((c) => c.url === "/v2/messages").map((c) => JSON.parse(c.body) as { to: string; text: string }).filter((m) => m.to === to).map((m) => m.text);
}
/** The code in the newest text to this phone: its first six digits. */
async function lastCode(request: APIRequestContext, to: string): Promise<string> {
  const texts = await textsTo(request, to);
  const code = /^\d{6}/.exec(texts[texts.length - 1] ?? "")?.[0];
  expect(code, `a code was texted to ${to}`).toBeTruthy();
  return code!;
}

async function run(query: (sql: ReturnType<typeof db>) => Promise<unknown>) {
  const sql = db();
  try {
    return await query(sql);
  } finally {
    await sql.end();
  }
}
/** The limits count texts per number and per address for an hour: each test starts with none. */
const forgetAttempts = () => run((sql) => sql`delete from auth_attempts`);

/** From the front door to the code screen for this number. */
async function askForCode(page: Page, typed: string, shown: string, start = "/login") {
  await page.goto(start);
  await page.getByRole("link", { name: "Continuar con teléfono" }).click();
  await expect(page.getByRole("heading", { name: "¿Cuál es tu celular?" })).toBeVisible();
  const send = page.getByRole("button", { name: "Enviar código" });
  await expect(send).toBeDisabled();
  await page.getByLabel("Celular").pressSequentially(typed);
  await expect(page.getByLabel("Celular")).toHaveValue(shown);
  await send.click();
  await expect(page.getByRole("heading", { name: "Escribe el código" })).toBeVisible();
  await expect(page.getByTestId("phone-code")).toContainText(`Lo enviamos al ${shown}`);
}
const codeField = (page: Page) => page.getByLabel("Código de 6 dígitos");

test.beforeAll(async () => {
  await resetDb({ settings: { business_name: "Pintura Hernández" } });
  await run((sql) => sql`update platform set signups_open = true`);
});
test.beforeEach(forgetAttempts);
test.afterAll(async () => {
  await run((sql) => sql`update platform set signups_open = false`);
});

test("the door: a moving collage, the headline, phone and email, and no Apple button", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByTestId("auth-collage")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tú hablas, Loro factura." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Continuar con teléfono" })).toHaveAttribute("href", "/login?via=phone");
  await expect(page.getByRole("link", { name: "Continuar con correo" })).toHaveAttribute("href", "/login?via=email");
  await expect(page.getByText(/Apple/)).toHaveCount(0);
  // "Al continuar aceptas los Términos y la Política de privacidad", each a link.
  await expect(page.getByTestId("door-legal")).toHaveText("Al continuar aceptas los Términos y la Política de privacidad.");
  await expect(page.getByRole("link", { name: "Términos" })).toHaveAttribute("href", "/terms");
  await expect(page.getByRole("link", { name: "Política de privacidad" })).toHaveAttribute("href", "/privacy");
  // The opening story no longer plays here, and Loro is never one of the files with a white background.
  await expect(page.getByTestId("intro")).toHaveCount(0);
  const pictures = await page.locator("main.auth img, main.auth video").evaluateAll((els) => els.map((el) => el.getAttribute("src") ?? ""));
  expect(pictures.filter((src) => /\.(jpg|mp4)$/.test(src) || src.includes("/brand/intro/"))).toEqual([]);
  expect(pictures.filter((src) => /\/brand\/loro-(hola|habla|escribe|pagada)\.png$/.test(src)).length).toBeGreaterThan(3);
  // It drifts; with Reduce Motion it is a still picture.
  const drift = () => page.locator(".clg-track").first().evaluate((el) => getComputedStyle(el).animationName);
  expect(await drift()).toBe("clg-drift");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await drift()).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // English, and back to the door from the email screen.
  await page.getByRole("link", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: "You talk, Loro invoices." })).toBeVisible();
  await page.getByRole("link", { name: "Continue with email" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back!" })).toBeVisible();
  await page.getByRole("link", { name: "← Back" }).click();
  await expect(page.getByRole("link", { name: "Continue with phone" })).toHaveAttribute("href", "/login?via=phone&lang=en");
});

test("a new number: the code, a wrong code first, then the sign-up questions and he's in with no password", async ({ page, request }) => {
  await askForCode(page, NEW.typed, NEW.shown);
  // The field the phone fills from the text message.
  await expect(codeField(page)).toHaveAttribute("autocomplete", "one-time-code");
  await expect(codeField(page)).toHaveAttribute("inputmode", "numeric");
  await expect(page.getByTestId("otp-boxes").locator(".otp-box")).toHaveCount(6);
  // Another code can't be asked for right away.
  await expect(page.getByTestId("resend")).toBeDisabled();
  await expect(page.getByTestId("resend")).toHaveText(/^Reenviar código en \d+ s$/);

  const code = await lastCode(request, NEW.e164);
  expect((await textsTo(request, NEW.e164)).at(-1)).toBe(`${code} es tu código de Loro AI. No lo compartas con nadie.`);
  // A wrong code checks itself at six digits, is refused, and the boxes shake and empty.
  await codeField(page).pressSequentially(code === "000000" ? "111111" : "000000");
  await expect(page.getByTestId("phone-error")).toHaveText("Ese código no es. Revísalo e intenta otra vez.");
  await expect(codeField(page)).toHaveValue("");
  await expect(page.getByTestId("otp-boxes")).toHaveClass(/shake/);
  await expect(page.getByTestId("otp-boxes")).toHaveText("");
  await expect(page).toHaveURL(/\/login\?via=phone$/);

  // The right one: no button to press, and the questions start at his name (no language, cell, email or password).
  await codeField(page).pressSequentially(code);
  const wizard = page.getByTestId("signup-wizard");
  await expect(wizard).toHaveAttribute("data-step", "name");
  await expect(wizard).toContainText("3 / 7");
  const next = page.getByRole("button", { name: /^(Siguiente|Saltar)$/ });
  await page.getByLabel("Tu nombre").fill("Ana Torres");
  await next.click();
  await expect(wizard).toHaveAttribute("data-step", "birthday");
  await next.click();
  await expect(wizard).toHaveAttribute("data-step", "company");
  await page.getByLabel("Negocio").fill("Torres Roofing");
  await next.click();
  await expect(wizard).toHaveAttribute("data-step", "plan");
  // No free plan to pick any more: two plans, each after the 14-day trial.
  await expect(page.getByTestId("plan-free")).toHaveCount(0);
  await page.getByTestId("plan-crm").click();
  await next.click();
  await expect(wizard).toHaveAttribute("data-step", "whatsapp");
  await expect(page.locator("input[type=password], input[type=email], input[type=tel]")).toHaveCount(0);
  await page.getByTestId("wz-whatsapp-no").click();
  await expect(page).toHaveURL(/\/welcome$/);

  const [row] = (await run((sql) => sql`select u.email, u.phone, u.phone_verified_at is not null as proven, a.plan, a.requested_plan, a.name, s.lang
    from users u join memberships m on m.user_id = u.id join accounts a on a.id = m.account_id join settings s on s.account_id = a.id where u.name = 'Ana Torres'`)) as Record<string, unknown>[];
  expect(row).toMatchObject({ email: null, phone: NEW.e164, proven: true, plan: "trial", requested_plan: "crm", name: "Torres Roofing", lang: "es" });
});

test("the same number later signs in with a code, after waiting out the countdown for a new one", async ({ page, request }) => {
  // The page's clock can be moved, so the 30 seconds don't have to be sat through.
  await page.clock.install();
  await askForCode(page, NEW.typed, NEW.shown);
  const first = await lastCode(request, NEW.e164);
  const sent = (await textsTo(request, NEW.e164)).length;
  await expect(page.getByTestId("resend")).toBeDisabled();
  await expect(page.getByTestId("resend")).toHaveText(/^Reenviar código en \d+ s$/);
  await page.clock.fastForward(31_000);
  // The server keeps its own 30 seconds: move its clock for this number too.
  await run((sql) => sql`update phone_codes set sent_at = sent_at - interval '31 seconds' where phone = ${NEW.e164}`);
  await expect(page.getByTestId("resend")).toHaveText("Reenviar código");
  await page.getByTestId("resend").click();
  await expect(page.getByTestId("phone-code").getByRole("status")).toHaveText("Listo, te mandamos un código nuevo.");
  await expect.poll(async () => (await textsTo(request, NEW.e164)).length).toBe(sent + 1);
  await expect(page.getByTestId("resend")).toBeDisabled();
  const second = await lastCode(request, NEW.e164);
  // The new code replaced the old one.
  if (first !== second) {
    await codeField(page).pressSequentially(first);
    await expect(page.getByTestId("phone-error")).toHaveText("Ese código no es. Revísalo e intenta otra vez.");
  }
  await codeField(page).pressSequentially(second);
  // In, with no questions: her account from the test before (still on its setup screens).
  await expect(page).toHaveURL(/\/welcome$/);
  const [who] = (await run((sql) => sql`select u.name from sessions s join users u on u.id = s.user_id order by s.created_at desc limit 1`)) as { name: string }[];
  expect(who.name).toBe("Ana Torres");
});

test("a number an account typed at email sign-up: sign in with the email once, and from then on the number signs in", async ({ page, request }) => {
  // What an email sign-up leaves: the cell he typed, never proven.
  await run((sql) => sql`update users set phone = ${ON_FILE.e164}, phone_verified_at = null where email = ${OWNER.email}`);
  await askForCode(page, ON_FILE.typed, ON_FILE.shown);
  await codeField(page).pressSequentially(await lastCode(request, ON_FILE.e164));
  const link = page.getByTestId("phone-link");
  await expect(link.getByRole("heading", { name: "Conecta tu teléfono" })).toBeVisible();
  // Enough of the email for him to recognise it, and one sentence saying why.
  await expect(link).toContainText("Este número ya está en una cuenta de Loro (j•••@example.com).");
  await expect(link).toContainText("Entra una vez con tu email y tu contraseña y, desde ahora, entras con tu teléfono.");
  await page.getByLabel("Tu email").fill(OWNER.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("Equivocada1");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator(".note.bad[role=alert]")).toHaveText("El email o la contraseña no coinciden.");
  await page.getByLabel("Contraseña", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "¿Qué hacemos hoy?" })).toBeVisible();
  const [u] = (await run((sql) => sql`select phone, phone_verified_at is not null as proven from users where email = ${OWNER.email}`)) as Record<string, unknown>[];
  expect(u).toMatchObject({ phone: ON_FILE.e164, proven: true });

  // Signed out: now the number alone is enough.
  await page.context().clearCookies();
  await forgetAttempts();
  await askForCode(page, ON_FILE.typed, ON_FILE.shown);
  await codeField(page).pressSequentially(await lastCode(request, ON_FILE.e164));
  await expect(page.getByRole("heading", { name: "¿Qué hacemos hoy?" })).toBeVisible();
});

test("/signup opens the same door; its email link goes to the email questions, and Back returns", async ({ page }) => {
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Tú hablas, Loro factura." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Continuar con teléfono" })).toHaveAttribute("href", "/signup?via=phone");
  await page.getByRole("link", { name: "Continuar con correo" }).click();
  await expect(page.getByTestId("signup-wizard")).toHaveAttribute("data-step", "lang");
  await page.getByRole("link", { name: "← Atrás" }).click();
  await page.getByRole("link", { name: "Continuar con teléfono" }).click();
  await expect(page.getByRole("heading", { name: "¿Cuál es tu celular?" })).toBeVisible();
  // "Cambiar número" on the code screen is covered below; here, Back leads to the door he came from.
  await page.getByRole("link", { name: "← Atrás" }).click();
  await expect(page).toHaveURL(/\/signup$/);
});

test("with sign-ups closed, a new number hears about the waiting list right after the code, not after the questions", async ({ page, request }) => {
  await run((sql) => sql`update platform set signups_open = false`);
  const other = { typed: "5715550166", shown: "(571) 555-0166", e164: "+15715550166" };
  await askForCode(page, other.typed, other.shown);
  // He mistyped: "Cambiar número" goes back with the number still there.
  await page.getByTestId("change-number").click();
  await expect(page.getByLabel("Celular")).toHaveValue(other.shown);
  await page.getByRole("button", { name: "Enviar código" }).click();
  await expect(page.getByRole("heading", { name: "Escribe el código" })).toBeVisible();
  await codeField(page).pressSequentially(await lastCode(request, other.e164));
  const closed = page.getByTestId("phone-closed");
  await expect(closed.getByRole("heading", { name: "Loro AI es por invitación, por ahora" })).toBeVisible();
  await expect(closed).toContainText("Todavía no hay una cuenta con este número.");
  await expect(closed.getByRole("link", { name: "Unirme a la lista de espera" })).toHaveAttribute("href", /#lista$/);
  expect(await run((sql) => sql`select 1 from users where phone = ${other.e164}`)).toHaveLength(0);
  await run((sql) => sql`update platform set signups_open = true`);
});

test("a number that isn't a US or Canada cell is refused with the reason", async ({ page }) => {
  await page.goto("/login?via=phone");
  await page.getByLabel("Celular").fill("1035550123");
  await page.getByRole("button", { name: "Enviar código" }).click();
  await expect(page.getByTestId("phone-error")).toHaveText("Escribe tu celular de 10 dígitos.");
  // Pasted with its country code, it is read as the ten digits.
  await page.getByLabel("Celular").fill("+1 (703) 555-0142");
  await expect(page.getByLabel("Celular")).toHaveValue("(703) 555-0142");
});

test("at 320 px wide nothing runs off the side, nothing is cut off and the buttons are big enough to tap", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const fits = async (what: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth), what).toBeLessThanOrEqual(320);
  for (const path of ["/login", "/login?lang=en", "/signup"]) {
    await page.goto(path);
    await fits(path);
    // The whole door is on the first screen: no scrolling to find the buttons.
    for (const id of ["door-phone", "door-email"]) {
      await expect(page.getByTestId(id), `${id} on ${path}`).toBeInViewport({ ratio: 1 });
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.height, `${id} on ${path}`).toBeGreaterThanOrEqual(44);
    }
    const head = (await page.locator(".door-h").boundingBox())!;
    expect(head.x).toBeGreaterThanOrEqual(0);
    expect(head.x + head.width).toBeLessThanOrEqual(320);
  }
  await page.goto("/login?via=email");
  await fits("email");
  await askForCode(page, "5715550167", "(571) 555-0167");
  await fits("code");
  for (const id of ["resend", "change-number"]) expect((await page.getByTestId(id).boundingBox())!.height, id).toBeGreaterThanOrEqual(44);
  // Measured once the screen has finished sliding in.
  await page.getByTestId("phone-code").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const boxes = (await page.getByTestId("otp-boxes").boundingBox())!;
  expect(boxes.x).toBeGreaterThanOrEqual(0);
  expect(boxes.x + boxes.width).toBeLessThanOrEqual(320);
  await page.getByTestId("change-number").click();
  await fits("phone");
  expect((await page.getByRole("button", { name: "Enviar código" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

// Pictures for a design review: SIGNIN_SHOTS=1 writes them to test-results/signin-shots/.
test("screenshots of the door, the phone, the code and the link screen", async ({ browser, request }) => {
  test.skip(!process.env.SIGNIN_SHOTS, "set SIGNIN_SHOTS=1 to take the pictures");
  test.setTimeout(240_000);
  const OUT = "test-results/signin-shots";
  mkdirSync(OUT, { recursive: true });
  await run((sql) => sql`update users set phone = ${ON_FILE.e164}, phone_verified_at = null where email = ${OWNER.email}`);
  const sizes = [
    { tag: "393-light", width: 393, height: 852, dark: false },
    { tag: "393-dark", width: 393, height: 852, dark: true },
    { tag: "320-light", width: 320, height: 568, dark: false },
    { tag: "430-light", width: 430, height: 932, dark: false },
    { tag: "desktop-light", width: 1440, height: 900, dark: false },
    { tag: "desktop-dark", width: 1440, height: 900, dark: true },
  ];
  for (const s of sizes) {
    await forgetAttempts();
    await run((sql) => sql`delete from phone_codes`);
    const ctx = await browser.newContext({
      baseURL: "http://127.0.0.1:3101", locale: "es-US", viewport: { width: s.width, height: s.height },
      deviceScaleFactor: 2, colorScheme: s.dark ? "dark" : "light", storageState: "e2e/intro-seen.json",
    });
    const page = await ctx.newPage();
    const shot = async (name: string) => {
      await page.waitForTimeout(1300); // the entrance animations
      await page.screenshot({ path: `${OUT}/${name}--${s.tag}.png` });
    };
    await page.goto("/login");
    await shot("1-door");
    await page.goto("/login?lang=en");
    await shot("1-door-en");
    await page.goto("/login?via=email");
    await shot("5-email");
    await askForCode(page, ON_FILE.typed, ON_FILE.shown);
    await page.getByTestId("change-number").click();
    await shot("2-phone");
    await page.getByRole("button", { name: "Enviar código" }).click();
    const code = await lastCode(request, ON_FILE.e164);
    await codeField(page).pressSequentially(code.slice(0, 3));
    await shot("3-code");
    await codeField(page).fill("");
    await codeField(page).pressSequentially(code === "000000" ? "111111" : "000000");
    await expect(page.getByTestId("phone-error")).toBeVisible();
    await shot("3-code-wrong");
    await codeField(page).pressSequentially(code);
    await expect(page.getByTestId("phone-link")).toBeVisible();
    await shot("4-link");
    await ctx.close();
  }
});
