import type { Lang } from "./types";
import { MAX_PROJECT_CENTS, type Result } from "./projects";

// Change orders: a priced change to a project. Pure logic only: what the owner may type, which
// status moves are allowed, and the words. Every amount is whole cents; negative means a credit.

export type ChangeOrderStatus = "draft" | "sent" | "approved" | "declined";

export interface ChangeOrder {
  id: string;
  projectId: string;
  number: number;
  title: string;
  description: string;
  amountCents: number;
  status: ChangeOrderStatus;
  /** The milestone invoice the approved amount was billed on, once it was. */
  invoiceId: string | null;
  sentAt: string | null;
  decidedAt: string | null;
  decidedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChangeOrderInput {
  title: string;
  description: string;
  amountCents: number;
}

export const MAX_CHANGE_ORDERS = 999;

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

/** "CO-3", the way it reads on the invoice and the customer's page. */
export const changeOrderLabel = (co: Pick<ChangeOrder, "number">): string => `CO-${co.number}`;

/** What the owner typed: a title, an optional description and a non-zero whole-cent amount. */
export function validateChangeOrderInput(raw: unknown): Result<ChangeOrderInput> {
  const errors: string[] = [];
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const title = str(r.title, 160);
  if (!title) errors.push("title: The change needs a title.");
  const description = typeof r.description === "string" ? r.description.trim().slice(0, 2000) : "";
  const amountCents = typeof r.amountCents === "number" ? r.amountCents : typeof r.amountCents === "string" && r.amountCents.trim() ? Number(r.amountCents) : NaN;
  if (!Number.isInteger(amountCents) || amountCents === 0 || Math.abs(amountCents) > MAX_PROJECT_CENTS) errors.push("amountCents: The amount must be a whole number of cents, not zero.");
  return errors.length ? { ok: false, errors } : { ok: true, value: { title, description, amountCents } };
}

export type ChangeOrderAction = "edit" | "send" | "approve" | "decline" | "delete";

/**
 * The status rules: a draft can be edited, deleted or sent; a sent one can only be approved or
 * declined, by the customer; an approved or declined one never changes again.
 */
export function canDo(status: ChangeOrderStatus, action: ChangeOrderAction): boolean {
  if (status === "draft") return action === "edit" || action === "send" || action === "delete";
  if (status === "sent") return action === "approve" || action === "decline";
  return false;
}

/** The sum of approved changes, positive or negative. */
export const approvedChangeCents = (list: Pick<ChangeOrder, "status" | "amountCents">[]): number =>
  list.filter((c) => c.status === "approved").reduce((a, c) => a + c.amountCents, 0);

/** What the customer sees: never a draft. */
export const visibleToCustomer = (list: ChangeOrder[]): ChangeOrder[] => list.filter((c) => c.status !== "draft");

/** The invoice line for an approved change, billed with the next milestone. */
export const changeOrderLine = (co: Pick<ChangeOrder, "number" | "title">, lang: Lang): string =>
  lang === "es" ? `Orden de cambio ${changeOrderLabel(co)}: ${co.title}` : `Change order ${changeOrderLabel(co)}: ${co.title}`;

/**
 * Which approved, unbilled changes join a milestone invoice: every addition, then each credit
 * (smallest first) that still leaves the invoice at zero or above. A credit that doesn't fit waits
 * for a later milestone, so an invoice is never for a negative amount.
 */
export function changesToBill<C extends Pick<ChangeOrder, "amountCents" | "invoiceId" | "status">>(milestoneCents: number, approved: C[]): C[] {
  const open = approved.filter((c) => c.status === "approved" && !c.invoiceId);
  const out = open.filter((c) => c.amountCents > 0);
  let running = milestoneCents + out.reduce((a, c) => a + c.amountCents, 0);
  for (const c of open.filter((c) => c.amountCents < 0).sort((a, b) => b.amountCents - a.amountCents)) {
    if (running + c.amountCents < 0) continue;
    running += c.amountCents;
    out.push(c);
  }
  return out;
}

export function statusLabel(status: ChangeOrderStatus, lang: Lang): string {
  const es = lang === "es";
  return status === "draft" ? (es ? "Borrador" : "Draft") : status === "sent" ? (es ? "Enviada" : "Sent") : status === "approved" ? (es ? "Aprobada" : "Approved") : es ? "Rechazada" : "Declined";
}
