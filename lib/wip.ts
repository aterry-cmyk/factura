import { sql } from "./db";

// An invoice or estimate someone started and hasn't saved: kept on the server (one per person), so
// closing the app or switching screens doesn't lose it. Home offers to pick it up.
export const WIP_MAX_BYTES = 60_000;

export interface Wip {
  /** What Home shows: "Factura para Juan · $2,200". */
  label: string;
  data: Record<string, unknown>;
  updatedAt: string;
}

/** A saved snapshot as the browser sent it, or null if it isn't one. */
export function readWip(body: unknown): { label: string; data: Record<string, unknown> } | null {
  const b = body as { label?: unknown; data?: unknown } | null;
  if (!b || typeof b.data !== "object" || b.data === null || Array.isArray(b.data)) return null;
  if (JSON.stringify(b.data).length > WIP_MAX_BYTES) return null;
  const label = typeof b.label === "string" ? b.label.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  return { label, data: b.data as Record<string, unknown> };
}

export async function getWip(userId: string, accountId: string): Promise<Wip | null> {
  const [r] = await sql()`select data, updated_at from work_in_progress where user_id = ${userId} and account_id = ${accountId}
    and updated_at > now() - interval '30 days'`;
  if (!r) return null;
  const d = r.data as { label?: string; data?: Record<string, unknown> };
  if (!d?.data) return null;
  return { label: d.label ?? "", data: d.data, updatedAt: new Date(r.updated_at as string).toISOString() };
}

export async function saveWip(userId: string, accountId: string, w: { label: string; data: Record<string, unknown> }): Promise<void> {
  const value = { label: w.label, data: w.data };
  await sql()`insert into work_in_progress (user_id, account_id, data) values (${userId}, ${accountId}, ${sql().json(value as never)})
    on conflict (user_id) do update set account_id = excluded.account_id, data = excluded.data, updated_at = now()`;
}

export async function clearWip(userId: string): Promise<void> {
  await sql()`delete from work_in_progress where user_id = ${userId}`;
}
