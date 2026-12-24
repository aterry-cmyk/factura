import type { Lang } from "./types";

// What each plan allows per calendar month (UTC). Card billing isn't connected: an admin sets the
// plan, the trial's end and the monthly fee in /admin, and the app enforces the limits here.

export type PlanId = "trial" | "free" | "invoicing" | "crm" | "comped";
export type AccountStatus = "active" | "suspended";
export const PLAN_IDS: PlanId[] = ["free", "trial", "invoicing", "crm", "comped"];
/**
 * The plans a new business picks from when it signs up. Whichever it picks, it starts on a free
 * trial (TRIAL_DAYS) and the Loro team switches the plan on afterwards; "free" is no longer offered.
 */
export const SIGNUP_PLANS = ["invoicing", "crm"] as const;
export type SignupPlan = (typeof SIGNUP_PLANS)[number];
/** How long every new business's free trial lasts. */
export const TRIAL_DAYS = 14;
/** The paid plans, the ones that count toward monthly revenue. */
export const PAID_PLANS: PlanId[] = ["invoicing", "crm"];

export interface Plan {
  /** null = no limit. */
  documentsPerMonth: number | null;
  aiPerMonth: number | null;
  /** Logins the account may have, the owner included; null = no limit. */
  seats: number | null;
  /** The list price per month, a suggestion for the fee the admin sets (cards aren't connected yet). */
  priceCents: number;
  name: Record<Lang, string>;
}

// Documents and AI are fair-use ceilings, high enough that a busy contractor never meets them.
// "free" is kept only for the businesses that signed up on it before the trial replaced it.
// The trial lets a contractor really work for two weeks (talking to Loro doesn't count as a request).
export const PLANS: Record<PlanId, Plan> = {
  free: { documentsPerMonth: 5, aiPerMonth: 30, seats: 1, priceCents: 0, name: { es: "Gratis", en: "Free" } },
  trial: { documentsPerMonth: 150, aiPerMonth: 500, seats: 3, priceCents: 0, name: { es: "Prueba gratis", en: "Free trial" } },
  invoicing: { documentsPerMonth: 500, aiPerMonth: 1500, seats: 1, priceCents: 4_900, name: { es: "Loro Invoicing", en: "Loro Invoicing" } },
  crm: { documentsPerMonth: 2000, aiPerMonth: 5000, seats: 10, priceCents: 25_000, name: { es: "Loro CRM", en: "Loro CRM" } },
  comped: { documentsPerMonth: null, aiPerMonth: null, seats: null, priceCents: 0, name: { es: "Cortesía", en: "Courtesy" } },
};

export const isPlan = (v: unknown): v is PlanId => typeof v === "string" && (PLAN_IDS as string[]).includes(v);
export const isStatus = (v: unknown): v is AccountStatus => v === "active" || v === "suspended";

export interface MonthUsage {
  documents: number;
  ai: number;
  voiceChars: number;
  email: number;
  sms: number;
  inputTokens: number;
  outputTokens: number;
}
export const NO_USAGE: MonthUsage = { documents: 0, ai: 0, voiceChars: 0, email: 0, sms: 0, inputTokens: 0, outputTokens: 0 };

export type Block = "suspended" | "trial_over" | "limit_documents" | "limit_ai" | "demo_ai";

/** Whether the account may do one more of this; null = go ahead. */
export function blockFor(
  account: { plan: PlanId; status: AccountStatus; trialEndsAt: string },
  usage: MonthUsage,
  what: "document" | "ai",
  now = Date.now(),
): Block | null {
  if (account.status === "suspended") return "suspended";
  if (account.plan === "trial" && Date.parse(account.trialEndsAt) < now) return "trial_over";
  const plan = PLANS[account.plan];
  if (what === "document" && plan.documentsPerMonth !== null && usage.documents >= plan.documentsPerMonth) return "limit_documents";
  if (what === "ai" && plan.aiPerMonth !== null && usage.ai >= plan.aiPerMonth) return "limit_ai";
  return null;
}

/** Whole days left in the trial, never negative. */
export function trialDaysLeft(trialEndsAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((Date.parse(trialEndsAt) - now) / 86_400_000));
}

/** The first day of this month and of the next, in UTC, as ISO strings. */
export function monthRange(now = new Date()): { start: string; end: string } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start: start.toISOString(), end: end.toISOString() };
}

/** What the person sees when their plan stops them, or null if the error isn't a plan limit. */
export function blockMessage(code: string | undefined, lang: Lang): string | null {
  const es = lang === "es";
  switch (code) {
    case "suspended":
      return es ? "Tu cuenta está pausada. Puedes ver y descargar tus facturas, pero no crear nuevas." : "Your account is paused. You can see and download your invoices, but not make new ones.";
    case "trial_over":
      return es
        ? `Tu prueba gratis de ${TRIAL_DAYS} días terminó. Para seguir creando facturas, escríbenos desde Más → Soporte y activamos tu plan (Loro Invoicing o Loro CRM).`
        : `Your ${TRIAL_DAYS}-day free trial ended. To keep making invoices, write to us from More → Support and we'll switch your plan on (Loro Invoicing or Loro CRM).`;
    case "limit_documents":
      return es ? "Llegaste al límite de facturas de tu plan este mes. Mira tu uso en Mi cuenta." : "You've reached your plan's invoice limit this month. See your use in My account.";
    case "demo_ai":
      return es ? "En la demo, el asistente tiene un límite diario y ya se usó. Puedes seguir probando todo lo demás, o escribir la factura a mano." : "In the demo, the assistant has a daily limit and it's been used up. You can keep trying everything else, or type the invoice yourself.";
    case "limit_ai":
      return es ? "Llegaste al límite de pedidos al asistente de tu plan este mes. Puedes escribir la factura a mano." : "You've reached your plan's assistant limit this month. You can still type the invoice yourself.";
    default:
      return null;
  }
}

/** What the owner sees when Loro can't be reached at all: the key is missing or rejected. Null for any other code. */
export function aiSetupMessage(code: string | undefined, lang: Lang): string | null {
  const es = lang === "es";
  if (code === "ai_setup") return es ? "Loro no está conectado todavía (falta la clave de IA)." : "Loro isn't connected yet (the AI key is missing).";
  if (code === "ai_key") return es ? "La clave de IA de Loro fue rechazada por el proveedor. El administrador tiene que poner una clave válida en el servidor." : "Loro's AI key was rejected by the provider. The administrator has to set a valid key on the server.";
  return null;
}
