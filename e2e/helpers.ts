import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { hashPassword } from "../lib/auth";

// Shared by the browser tests: a fresh test database with one business owner, and signing in.

export const OWNER = { email: "jose@example.com", password: "Prueba2026", name: "José Hernández" };

export const db = () => postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} });

/**
 * Wipes the test database and makes one account with its owner. `onboarded` false sends them to
 * the setup questions first; `admin` makes the owner a platform admin.
 */
export async function resetDb(opts: { onboarded?: boolean; admin?: boolean; settings?: Record<string, unknown> } = {}): Promise<string> {
  const sql = db();
  // The schema re-adds older usage checks before the newest one: clear kinds they don't know first.
  await sql.unsafe(`do $$ begin if to_regclass('usage_events') is not null then delete from usage_events where kind in ('whatsapp','transcribe_seconds'); end if; if to_regclass('accounts') is not null then delete from accounts where plan = 'free'; end if; end $$`);
  await sql.unsafe(readFileSync("db/schema.sql", "utf8"));
  await sql`truncate price_items, price_lookups, project_costs, project_budgets, workers, project_events, project_photos, checklist_items, milestones, projects, events, documents, customers, usage_events, sessions, auth_tokens, auth_attempts, phone_codes, memberships, users, accounts, waitlist, stripe_events, whatsapp_inbound restart identity cascade`;
  await sql`delete from settings`;
  await sql`update platform set signups_open = false`;
  const [a] = await sql`insert into accounts (name, plan) values ('', 'comped') returning id`;
  const [u] = await sql`insert into users (email, name, password_hash, is_admin, tour_done_at)
    values (${OWNER.email}, ${OWNER.name}, ${await hashPassword(OWNER.password)}, ${opts.admin ?? false}, now()) returning id`;
  await sql`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
  await sql`insert into settings (account_id, onboarded, voice_on, lang) values (${a.id}, ${opts.onboarded ?? true}, false, 'es')`;
  if (opts.settings) await sql`update settings set ${sql(opts.settings)} where account_id = ${a.id}`;
  await sql.end();
  return String(a.id);
}

/** The opening story plays once per device; tests that aren't about it start with it seen. */
export async function skipIntro(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("loro-intro-seen", "1");
    } catch {}
  });
}

/** Signs in with email and password: the front door, "Continuar con correo", then the form. */
export async function signIn(page: Page, who: { email: string; password: string } = OWNER) {
  await skipIntro(page);
  await page.goto("/login");
  await page.getByRole("link", { name: "Continuar con correo" }).click();
  await page.getByLabel("Tu email").fill(who.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(who.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/**
 * Goes through the step-by-step email sign-up in Spanish. A team invite skips the business and the
 * plan (a new business picks Loro Invoicing or Loro CRM; both start on the 14-day trial). Without an invitation, /signup opens on the front door: tap "Continuar con correo" first.
 */
export async function wizardSignup(
  page: Page,
  v: { name: string; phone: string; company?: string; email?: string; password: string; plan?: "invoicing" | "crm"; birthday?: string; whatsapp?: boolean },
) {
  const next = page.getByRole("button", { name: /^(Siguiente|Saltar)$/ });
  await page.getByTestId("lang-es").click();
  await page.getByLabel("Tu nombre").fill(v.name);
  await next.click();
  if (v.birthday) await page.getByLabel("Fecha").fill(v.birthday);
  await next.click();
  if (v.company !== undefined) {
    await page.getByLabel("Negocio").fill(v.company);
    await next.click();
  }
  await page.getByLabel("Celular").fill(v.phone);
  await next.click();
  if (v.email) await page.getByLabel("Tu email").fill(v.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(v.password);
  await next.click();
  if (v.company !== undefined) {
    await page.getByTestId(`plan-${v.plan ?? "invoicing"}`).click();
    await next.click();
  }
  await page.getByTestId(v.whatsapp ? "wz-whatsapp-yes" : "wz-whatsapp-no").click();
}
