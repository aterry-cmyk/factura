import { randomBytes } from "node:crypto";
import { hashPassword } from "./auth";
import { decideChangeOrderByToken, createChangeOrder, sendChangeOrder } from "./change-orders-store";
import { validateChangeOrderInput } from "./change-orders";
import { validateBudgets, validateCost } from "./costs";
import { addCost, setBudgets } from "./costs-store";
import { sql } from "./db";
import { DEMO_EMAIL_DOMAIN, DEMO_KEEP_HOURS } from "./demo";
import type { Lang } from "./types";
import { todayIso } from "./money";
import { validateProjectInput } from "./projects";
import { createProject, getProject, invoiceMilestone, setItemDone } from "./projects-store";
import { createDocument, getSettings, setStatus } from "./store";
import { validateCustomer, validateDraft } from "./validate";

// A private copy of the sample business for one demo visitor: Pintura Hernández, five clients, invoices
// paid and owed, estimates, and a bathroom remodel under way with a change order waiting for the
// client. Everything goes through the same validation and storage the app uses, so the demo shows the
// real product, not a mock-up. The sample names, numbers and addresses are made up.

const BUSINESS = { name: "Pintura Hernández", ownerName: "José Hernández", address: "", phone: "(301) 555-0199", email: "", website: "" };

type Who = { name: string; company: string; email: string; phone: string };
const person = (name: string, email: string, phone: string): Who => ({ name, company: "", email, phone });
const ANA = person("Ana López", "ana@example.com", "3015550100");

function draft(kind: "invoice" | "estimate", lang: Lang, customer: Who, items: { description: string; quantity: number; unitPriceCents: number }[], notes = "", jobAddress = "") {
  return {
    kind, lang, customer, jobAddress, business: BUSINESS, state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7,
    lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true }, zelle: { enabled: true, handle: "(301) 555-0199" } },
    items: items.map((i) => ({ ...i, source: "said" })), notes, transcript: "",
  };
}

/** Deletes demo copies older than DEMO_KEEP_HOURS (their account, and everything in it, cascades). */
export async function sweepOldDemos(): Promise<number> {
  const rows = await sql()`
    delete from accounts a using memberships m, users u
    where m.account_id = a.id and u.id = m.user_id and u.email like ${`%@${DEMO_EMAIL_DOMAIN}`}
      and a.created_at < now() - ${`${DEMO_KEEP_HOURS} hours`}::interval
    returning a.id`;
  await sql()`delete from users u where u.email like ${`%@${DEMO_EMAIL_DOMAIN}`}
    and not exists (select 1 from memberships m where m.user_id = u.id)`;
  return rows.length;
}

/** Demo copies started in the last hour, every visitor together. */
export async function demosLastHour(): Promise<number> {
  const [r] = await sql()`select count(*)::int as n from users where email like ${`%@${DEMO_EMAIL_DOMAIN}`} and created_at > now() - interval '1 hour'`;
  return Number(r?.n ?? 0);
}

/** Removes one visitor's copy (their Reset button). Only ever touches a demo sign-in's account. */
export async function deleteDemoAccount(accountId: string): Promise<void> {
  await sql()`delete from accounts a using memberships m, users u
    where a.id = ${accountId} and m.account_id = a.id and u.id = m.user_id and u.email like ${`%@${DEMO_EMAIL_DOMAIN}`}`;
  await sql()`delete from users u where u.email like ${`%@${DEMO_EMAIL_DOMAIN}`}
    and not exists (select 1 from memberships m where m.user_id = u.id)`;
}

/** A new visitor's copy of the sample business; returns who to sign in. */
export async function createDemoAccount(lang: Lang): Promise<{ userId: string; accountId: string }> {
  const email = `visit-${randomBytes(8).toString("hex")}@${DEMO_EMAIL_DOMAIN}`;
  // Nobody signs in with a password here: the hash is of a random value nobody knows.
  const hash = await hashPassword(randomBytes(24).toString("hex"));
  const { userId, accountId } = await sql().begin(async (tx) => {
    const [u] = await tx`insert into users (email, name, password_hash) values (${email}, ${BUSINESS.ownerName}, ${hash}) returning id`;
    const [a] = await tx`insert into accounts (name, plan, trial_ends_at) values (${BUSINESS.name}, 'trial', now() + interval '3 days') returning id`;
    await tx`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
    await tx`insert into settings (account_id, business_name, owner_name, phone, state, lang, onboarded, voice_on)
      values (${a.id}, ${BUSINESS.name}, ${BUSINESS.ownerName}, ${BUSINESS.phone}, 'MD', ${lang}, true, false)`;
    return { userId: String(u.id), accountId: String(a.id) };
  });
  await seed(accountId, lang);
  return { userId, accountId };
}

async function doc(acct: string, d: ReturnType<typeof draft>, statuses: ("sent" | "paid" | "accepted")[] = []): Promise<string> {
  const checked = validateDraft(d);
  if (!checked.ok) throw new Error(`demo seed: ${checked.errors.join("; ")}`);
  const created = await createDocument(acct, checked.value, { today: todayIso() });
  for (const s of statuses) await setStatus(acct, created.id, s);
  return created.id;
}

async function seed(acct: string, lang: Lang): Promise<void> {
  const es = lang === "es";
  const L = (a: string, b: string) => (es ? a : b);

  await doc(acct, draft("invoice", lang, person("Jorge Torres", "jorge@example.com", "3015550111"),
    [{ description: L("Pintura exterior, casa de dos pisos", "Exterior paint, two-story house"), quantity: 1, unitPriceCents: 315_000 }], "", "812 Cedar Lane, Rockville, MD 20850"), ["sent", "paid"]);
  await doc(acct, draft("invoice", lang, ANA,
    [{ description: L("Pintura de cocina, dos manos, con material", "Kitchen paint, two coats, with materials"), quantity: 1, unitPriceCents: 120_000 }]), ["sent", "paid"]);
  await doc(acct, draft("invoice", lang, person("Carlos Ruiz", "carlos@example.com", "3015550122"),
    [{ description: L("Reparación de drywall en sala", "Living room drywall repair"), quantity: 1, unitPriceCents: 64_000 }], "", "2305 Elm Street, Hyattsville, MD 20782"), ["sent"]);
  await doc(acct, draft("invoice", lang, person("Familia Soto", "soto@example.com", "3015550133"),
    [{ description: L("Pintura de recámara", "Bedroom paint"), quantity: 3, unitPriceCents: 36_700 }]), ["sent"]);
  await doc(acct, draft("estimate", lang, person("Lucía Ramírez", "lucia@example.com", "3015550144"),
    [{ description: L("Cerca de madera, 60 pies lineales", "Wood fence, 60 linear feet"), quantity: 60, unitPriceCents: 6_500 },
     { description: L("Puerta de jardín", "Garden gate"), quantity: 1, unitPriceCents: 90_000 }], "", "67 Birch Court, Bethesda, MD 20814"), ["sent"]);
  await doc(acct, draft("estimate", lang, person("Pedro Martínez", "pedro@example.com", "3015550155"),
    [{ description: L("Pintura de oficina, 1,200 pies cuadrados", "Office paint, 1,200 square feet"), quantity: 1, unitPriceCents: 280_000 }]));

  const plan = es
    ? [
        { name: "Anticipo", sharePercent: 10, days: 1, steps: ["Estimado aceptado y fecha de inicio acordada"] },
        { name: "Inicio y preparación", sharePercent: 20, days: 3, steps: ["Proteger el área", "Demolición", "Retiro de escombros"] },
        { name: "Trabajo principal", sharePercent: 40, days: 7, steps: ["Plomería", "Azulejo"] },
        { name: "Acabados", sharePercent: 20, days: 3, steps: ["Muebles", "Pintura"] },
        { name: "Entrega final", sharePercent: 10, days: 1, steps: ["Recorrido final"] },
      ]
    : [
        { name: "Deposit", sharePercent: 10, days: 1, steps: ["Estimate accepted and start date agreed"] },
        { name: "Start and prep", sharePercent: 20, days: 3, steps: ["Protect the area", "Demolition", "Haul away debris"] },
        { name: "Main work", sharePercent: 40, days: 7, steps: ["Plumbing", "Tile"] },
        { name: "Finishes", sharePercent: 20, days: 3, steps: ["Vanity", "Paint"] },
        { name: "Final walkthrough", sharePercent: 10, days: 1, steps: ["Final walkthrough"] },
      ];
  const checked = validateProjectInput({
    name: L("Remodelación de baño", "Bathroom remodel"), description: L("Baño principal completo", "Full main bathroom"),
    address: "1420 Maple Avenue, Silver Spring, MD 20910",
    customer: ANA, totalCents: 2_500_000, lang, estimateId: null, planSource: "template", plan,
  }, validateCustomer);
  if (!checked.ok) throw new Error(`demo seed: ${checked.errors.join("; ")}`);
  const project = await createProject(acct, checked.value);

  // The deposit is billed and paid, and prep is under way: two of its three steps done.
  let view = await getProject(acct, project.id);
  if (!view) return;
  const [deposit, prep] = view.milestones;
  for (const item of view.items.filter((i) => i.milestoneId === deposit.id)) await setItemDone(acct, project.id, item.id, true);
  for (const item of view.items.filter((i) => i.milestoneId === prep.id).slice(0, 2)) await setItemDone(acct, project.id, item.id, true);
  view = await getProject(acct, project.id);
  if (view) {
    const invoice = await invoiceMilestone(acct, view, deposit.id, await getSettings(acct), todayIso());
    if (invoice) await setStatus(acct, invoice.id, "paid");
  }

  // One change the client already approved, and one waiting for their signature.
  const approved = validateChangeOrderInput({ title: L("Nicho en la ducha", "Shower niche"), description: L("Nicho empotrado para champú", "Built-in shampoo niche"), amountCents: 35_000 });
  const waiting = validateChangeOrderInput({ title: L("Mampara de vidrio", "Glass shower door"), description: L("Cambio de cortina por mampara", "Curtain replaced by a glass door"), amountCents: 85_000 });
  if (approved.ok) {
    const co = await createChangeOrder(acct, project.id, approved.value);
    if (co && (await sendChangeOrder(acct, project.id, co.id))) await decideChangeOrderByToken(project.publicToken, co.id, "approve", ANA.name);
  }
  if (waiting.ok) {
    const co = await createChangeOrder(acct, project.id, waiting.value);
    if (co) await sendChangeOrder(acct, project.id, co.id);
  }

  // What the job should cost and what has been spent so far, so the profit view has something to show.
  const budgets = validateBudgets({ labor: 900_000, materials: 600_000, subs: 250_000, other: 50_000 });
  if (budgets.ok) await setBudgets(acct, project.id, budgets.value);
  for (const c of [
    { code: "materials", amountCents: 86_000, description: L("Azulejo y adhesivo", "Tile and thinset"), vendor: "Home Depot" },
    { code: "labor", amountCents: 60_000, description: L("Demolición, 1 día", "Demolition, 1 day"), vendor: "" },
    { code: "other", amountCents: 15_000, description: L("Contenedor de escombros", "Dumpster"), vendor: "" },
  ]) {
    const cost = validateCost(c, todayIso());
    if (cost.ok) await addCost(acct, project.id, cost.value);
  }
}
