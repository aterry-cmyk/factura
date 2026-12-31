// What the phone app reads as JSON: the same facts the pages show, shaped once here so the routes
// stay thin and the shapes can be tested without a database. The app's types (native/…/Models.swift)
// decode exactly these keys; a key that may be missing there is null here, never left out.
import { amountDueCents, lateFeeCents } from "./money";
import { PLANS, trialDaysLeft, type AccountStatus, type MonthUsage, type PlanId } from "./plans";
import type { Business, Customer, Doc, LateFee, LineItem, PaymentMethods, PriceSource, Settings } from "./types";

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// ---------- GET /api/me ----------

export interface MeBody {
  user: { id: string; name: string; email: string; isAdmin: boolean; role: "owner" | "member" };
  account: { id: string; name: string; plan: PlanId; planName: string; status: AccountStatus; trialDaysLeft: number | null };
  settings: Settings;
  flags: { ai: boolean; voice: boolean; transcribe: boolean; email: boolean; sms: boolean; demo: boolean };
  usage: { documents: number; ai: number; documentsLimit: number | null; aiLimit: number | null };
  counts: { clients: number; prices: number; whatsappLinked: boolean };
  tourDone: boolean;
}

/** Who is signed in and what their account can do. The session id never leaves the server. */
export function meBody(p: {
  ctx: { userId: string; name: string; email: string; isAdmin: boolean; role: "owner" | "member"; accountId: string; accountName: string; plan: PlanId; status: AccountStatus; trialEndsAt: string; tourDone: boolean };
  settings: Settings;
  usage: Pick<MonthUsage, "documents" | "ai">;
  counts: { clients: number; prices: number };
  whatsappLinked: boolean;
  flags: MeBody["flags"];
  now?: number;
}): MeBody {
  const { ctx } = p;
  const plan = PLANS[ctx.plan];
  return {
    user: { id: ctx.userId, name: ctx.name, email: ctx.email, isAdmin: ctx.isAdmin, role: ctx.role },
    account: {
      id: ctx.accountId,
      name: ctx.accountName,
      plan: ctx.plan,
      planName: plan ? plan.name[p.settings.lang] : ctx.plan,
      status: ctx.status,
      // Only a trial counts down; every other plan has no end date to show.
      trialDaysLeft: ctx.plan === "trial" ? trialDaysLeft(ctx.trialEndsAt, p.now) : null,
    },
    settings: p.settings,
    flags: p.flags,
    usage: { documents: p.usage.documents, ai: p.usage.ai, documentsLimit: plan?.documentsPerMonth ?? null, aiLimit: plan?.aiPerMonth ?? null },
    counts: { clients: p.counts.clients, prices: p.counts.prices, whatsappLinked: p.whatsappLinked },
    tourDone: ctx.tourDone,
  };
}

// ---------- GET /api/app/documents ----------

type Bucket = { count: number; cents: number };

export interface ListTotals {
  owed: Bucket;
  overdue: Bucket;
  collected: Bucket;
  drafts: number;
  estimatesOpen: Bucket;
  estimatesAccepted: Bucket;
}

/**
 * The numbers above the list, the ones the phone shows: owed and overdue as of today (late fees
 * included), collected and accepted in the chosen period, estimates still waiting for an answer.
 */
export function listTotals(
  totals: { owed: Bucket; overdue: Bucket; drafts: number },
  est: { open: Bucket },
  sum: { invoices: { collected: Bucket }; estimates: { accepted: Bucket } },
): ListTotals {
  const b = (x: Bucket): Bucket => ({ count: num(x.count), cents: num(x.cents) });
  return {
    owed: b(totals.owed),
    overdue: b(totals.overdue),
    collected: b(sum.invoices.collected),
    drafts: num(totals.drafts),
    estimatesOpen: b(est.open),
    estimatesAccepted: b(sum.estimates.accepted),
  };
}

// ---------- GET /api/app/documents/<id> ----------

export type AppDoc = Omit<Doc, "accountId" | "followUpsOn" | "followUpsSent">;

const SOURCES: PriceSource[] = ["said", "catalog", "suggested", "typed"];

function appItem(raw: unknown): LineItem {
  const r = obj(raw);
  const source = SOURCES.includes(r.source as PriceSource) ? (r.source as PriceSource) : "typed";
  const item: LineItem = { description: str(r.description), quantity: num(r.quantity), unitPriceCents: Math.round(num(r.unitPriceCents)), source };
  if (typeof r.basis === "string" && r.basis) item.basis = r.basis;
  return item;
}

function appLateFee(raw: unknown): LateFee {
  const r = obj(raw);
  if (r.type === "flat") return { type: "flat", amountCents: Math.round(num(r.amountCents)), graceDays: num(r.graceDays) };
  if (r.type === "percent") return { type: "percent", percent: num(r.percent), graceDays: num(r.graceDays) };
  return { type: "none" };
}

function appPayments(raw: unknown): PaymentMethods {
  const r = obj(raw);
  const out: PaymentMethods = {};
  const on = (k: string) => Boolean(obj(r[k]).enabled);
  if (r.check) out.check = { enabled: on("check"), payableTo: str(obj(r.check).payableTo) };
  if (r.zelle) out.zelle = { enabled: on("zelle"), handle: str(obj(r.zelle).handle) };
  if (r.venmo) out.venmo = { enabled: on("venmo"), handle: str(obj(r.venmo).handle) };
  if (r.bank) out.bank = { enabled: on("bank"), details: str(obj(r.bank).details) };
  if (r.cash) out.cash = { enabled: on("cash") };
  if (r.card) out.card = { enabled: on("card"), link: str(obj(r.card).link) };
  if (r.other) out.other = { enabled: on("other"), text: str(obj(r.other).text) };
  return out;
}

/**
 * A saved document for the app: the account id dropped, and the parts kept as JSON in the database
 * (client, business, items, late fee, ways to pay) filled in so every key the app expects is there,
 * even on a document saved before a field existed.
 */
export function appDoc(doc: Doc): AppDoc {
  // The follow-ups go beside the document, already worked out (followUpState), not inside it.
  const { accountId: _accountId, followUpsOn: _on, followUpsSent: _sent, ...rest } = doc;
  void _accountId; void _on; void _sent;
  const c = obj(doc.customer);
  const b = obj(doc.business);
  const customer: Customer = { name: str(c.name), company: str(c.company), email: str(c.email), phone: str(c.phone) };
  const business: Business = { name: str(b.name), ownerName: str(b.ownerName), address: str(b.address), phone: str(b.phone), email: str(b.email), website: str(b.website) };
  return {
    ...rest,
    customer,
    business,
    items: (Array.isArray(doc.items) ? doc.items : []).map(appItem),
    lateFee: appLateFee(doc.lateFee),
    paymentMethods: appPayments(doc.paymentMethods),
    // Always a string: "" when the document has no job address.
    jobAddress: str(doc.jobAddress),
    viewedAt: doc.viewedAt ?? null,
    lastViewedAt: doc.lastViewedAt ?? null,
    viewCount: doc.viewCount ?? 0,
    scheduledSendAt: doc.scheduledSendAt ?? null,
    scheduledChannel: doc.scheduledChannel ?? null,
  };
}

/**
 * What is owed on the document today. The late charge counts only on an invoice still open (as the
 * document itself shows it); an estimate is never owed, so its amount due is 0.
 */
export function dueToday(doc: Pick<Doc, "kind" | "status" | "totalCents" | "dueDate" | "lateFee">, today: string): { amountDueCents: number; lateFeeCents: number } {
  if (doc.kind !== "invoice") return { amountDueCents: 0, lateFeeCents: 0 };
  const open = doc.status !== "paid" && doc.status !== "void";
  return { amountDueCents: amountDueCents(doc, today), lateFeeCents: open ? lateFeeCents(doc, today) : 0 };
}

// ---------- GET /api/app/clients ----------

export interface AppClient {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  projects: number;
  documents: number;
  owedCents: number;
  paidCents: number;
}

/** A client's card as the list shows it; the address and notes stay on the client's own page. */
export const appClient = (c: AppClient): AppClient => ({
  id: c.id, name: c.name, company: c.company, email: c.email, phone: c.phone,
  projects: c.projects, documents: c.documents, owedCents: c.owedCents, paidCents: c.paidCents,
});
