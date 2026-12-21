import { canDo, changeOrderLabel, type ChangeOrder, type ChangeOrderInput, type ChangeOrderStatus } from "./change-orders";
import { sql } from "./db";
import { recordProjectEvent } from "./projects-store";

// Change orders in the database. Owner functions take the account id first and check it in the
// query; the customer's decision goes by the project's link token, like accepting an estimate.

type Row = Record<string, unknown>;
const n = (v: unknown): number => Number(v ?? 0);
const s = (v: unknown): string => (v == null ? "" : String(v));
const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

function toChangeOrder(r: Row): ChangeOrder {
  return {
    id: s(r.id),
    projectId: s(r.project_id),
    number: n(r.number),
    title: s(r.title),
    description: s(r.description),
    amountCents: n(r.amount_cents),
    status: r.status as ChangeOrderStatus,
    invoiceId: r.invoice_id ? s(r.invoice_id) : null,
    sentAt: iso(r.sent_at),
    decidedAt: iso(r.decided_at),
    decidedByName: s(r.decided_by_name),
    createdAt: iso(r.created_at) ?? "",
    updatedAt: iso(r.updated_at) ?? "",
  };
}

/** Every change order of a project, in number order. The project was already looked up by account or token. */
export async function listChangeOrders(projectId: string): Promise<ChangeOrder[]> {
  if (!isId(projectId)) return [];
  const rows = await sql()`select * from change_orders where project_id = ${projectId} order by number`;
  return rows.map(toChangeOrder);
}

/** A new draft, numbered after the project's last one (CO-1, CO-2…), in one transaction so two can't share a number. */
export async function createChangeOrder(acct: string, projectId: string, d: ChangeOrderInput): Promise<ChangeOrder | null> {
  if (!isId(projectId)) return null;
  const row = await sql().begin(async (tx) => {
    const [p] = await tx`select id from projects where account_id = ${acct} and id = ${projectId} for update`;
    if (!p) return null;
    const [last] = await tx`select coalesce(max(number), 0)::int as last from change_orders where project_id = ${projectId}`;
    const [r] = await tx`insert into change_orders (project_id, account_id, number, title, description, amount_cents)
      values (${projectId}, ${acct}, ${n(last.last) + 1}, ${d.title}, ${d.description}, ${d.amountCents}) returning *`;
    return r;
  });
  if (!row) return null;
  const co = toChangeOrder(row);
  await recordProjectEvent(projectId, "change_order_created", `${changeOrderLabel(co)} · ${co.title}`);
  return co;
}

/** Edits a draft. Anything already sent or decided is left exactly as it is (null). */
export async function updateChangeOrder(acct: string, projectId: string, id: string, d: ChangeOrderInput): Promise<ChangeOrder | null> {
  if (!isId(projectId) || !isId(id)) return null;
  const [row] = await sql()`update change_orders set title = ${d.title}, description = ${d.description}, amount_cents = ${d.amountCents}, updated_at = now()
    where account_id = ${acct} and project_id = ${projectId} and id = ${id} and status = 'draft' returning *`;
  return row ? toChangeOrder(row) : null;
}

export async function deleteChangeOrder(acct: string, projectId: string, id: string): Promise<boolean> {
  if (!isId(projectId) || !isId(id)) return false;
  const rows = await sql()`delete from change_orders where account_id = ${acct} and project_id = ${projectId} and id = ${id} and status = 'draft' returning id`;
  return rows.length === 1;
}

/** The owner sends a draft to the customer: it appears on their link, waiting for a decision. */
export async function sendChangeOrder(acct: string, projectId: string, id: string): Promise<ChangeOrder | null> {
  if (!isId(projectId) || !isId(id)) return null;
  const [row] = await sql()`update change_orders set status = 'sent', sent_at = now(), updated_at = now()
    where account_id = ${acct} and project_id = ${projectId} and id = ${id} and status = 'draft' returning *`;
  if (!row) return null;
  const co = toChangeOrder(row);
  await sql()`update projects set updated_at = now() where id = ${projectId}`;
  await recordProjectEvent(projectId, "change_order_sent", `${changeOrderLabel(co)} · ${co.title}`);
  return co;
}

/**
 * The customer approves or declines from their link, with their name as the signature. Only a sent
 * one, only once: the time and name are recorded and the row never changes again.
 */
export async function decideChangeOrderByToken(token: string, id: string, decision: "approve" | "decline", name: string): Promise<ChangeOrder | null> {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token) || !isId(id)) return null;
  const status: ChangeOrderStatus = decision === "approve" ? "approved" : "declined";
  if (!canDo("sent", decision)) return null;
  const [row] = await sql()`update change_orders c set status = ${status}, decided_at = now(), decided_by_name = ${name.slice(0, 120)}, updated_at = now()
    from projects p where p.id = c.project_id and p.public_token = ${token} and c.id = ${id} and c.status = 'sent' returning c.*`;
  if (!row) return null;
  const co = toChangeOrder(row);
  await sql()`update projects set updated_at = now() where id = ${co.projectId}`;
  await recordProjectEvent(co.projectId, decision === "approve" ? "change_order_approved" : "change_order_declined", `${changeOrderLabel(co)} · ${name}`);
  return co;
}

/** Marks approved changes as billed on a milestone invoice (called inside invoiceMilestone's flow). */
export async function attachChangeOrdersToInvoice(ids: string[], invoiceId: string): Promise<void> {
  if (!ids.length) return;
  const db = sql();
  await db`update change_orders set invoice_id = ${invoiceId}, updated_at = now() where id in ${db(ids)} and status = 'approved' and invoice_id is null`;
}
