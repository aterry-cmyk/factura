import { aiCost, NO_OTHER_USE, otherCostMicros, tokenCostMicros, type AiCost, type OtherUse, type TokenUse } from "./ai/prices";
import type { DraftLine } from "./ai/events";
import { sql } from "./db";
import type { Surface } from "./platform";

// How well Loro writes, for the console (/admin/quality). Two measures, both from real rows:
// the edit rate (what Loro wrote, line by line, against what the contractor finally kept) and the
// share of jobs an admin read and marked good. Nothing here is estimated or defaulted: a period with
// no rows gives zeros and a null rate, and the page says there is no data yet.

// ---------- Comparing a draft with the saved document (no database) ----------

export type Line = Pick<DraftLine, "description" | "quantity" | "unitPriceCents"> & { detail?: string; source?: string };

export interface LineDiff {
  /** The line as Loro wrote it; null for a line the contractor added. */
  drafted: Line | null;
  /** The line as it was saved; null for a line the contractor removed. */
  saved: Line | null;
  wording: boolean;
  price: boolean;
  quantity: boolean;
}

export interface DraftDiff {
  lines: LineDiff[];
  /** Lines Loro wrote. */
  drafted: number;
  /** Saved exactly as written: same title, detail, quantity and price. */
  exact: number;
  wording: number;
  price: number;
  quantity: number;
  removed: number;
  added: number;
  /** Every line kept as written, none added, none removed. */
  unchanged: boolean;
  /** Loro's suggested prices: kept at that amount, changed, or the line was taken out. */
  suggested: { accepted: number; changed: number; removed: number };
}

const norm = (s: string | undefined): string => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const sameAmount = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

/**
 * Pairs each line Loro wrote with the saved line it became: first the ones whose title is the same,
 * then the ones whose price and quantity are the same (only the wording moved), then what is left in
 * order. A drafted line with no partner was removed; a saved one with none was added.
 */
export function compareDraft(drafted: Line[], saved: Line[]): DraftDiff {
  const partner = new Array<number>(drafted.length).fill(-1);
  const used = new Set<number>();
  const pair = (match: (d: Line, s: Line) => boolean) => {
    drafted.forEach((d, i) => {
      if (partner[i] >= 0) return;
      const j = saved.findIndex((s, k) => !used.has(k) && match(d, s));
      if (j >= 0) {
        partner[i] = j;
        used.add(j);
      }
    });
  };
  pair((d, s) => norm(d.description) === norm(s.description));
  pair((d, s) => d.unitPriceCents === s.unitPriceCents && sameAmount(d.quantity, s.quantity));
  pair(() => true);

  const lines: LineDiff[] = drafted.map((d, i) => {
    const s = partner[i] >= 0 ? saved[partner[i]] : null;
    if (!s) return { drafted: d, saved: null, wording: false, price: false, quantity: false };
    return {
      drafted: d, saved: s,
      wording: norm(d.description) !== norm(s.description) || norm(d.detail) !== norm(s.detail),
      price: d.unitPriceCents !== s.unitPriceCents,
      quantity: !sameAmount(d.quantity, s.quantity),
    };
  });
  saved.forEach((s, k) => {
    if (!used.has(k)) lines.push({ drafted: null, saved: s, wording: false, price: false, quantity: false });
  });

  const out: DraftDiff = {
    lines, drafted: drafted.length, exact: 0, wording: 0, price: 0, quantity: 0, removed: 0, added: 0, unchanged: false,
    suggested: { accepted: 0, changed: 0, removed: 0 },
  };
  for (const l of lines) {
    if (!l.drafted) { out.added++; continue; }
    const wasSuggested = l.drafted.source === "suggested";
    if (!l.saved) {
      out.removed++;
      if (wasSuggested) out.suggested.removed++;
      continue;
    }
    if (l.wording) out.wording++;
    if (l.price) out.price++;
    if (l.quantity) out.quantity++;
    if (!l.wording && !l.price && !l.quantity) out.exact++;
    if (wasSuggested) out.suggested[l.price ? "changed" : "accepted"]++;
  }
  out.unchanged = out.drafted > 0 && out.exact === out.drafted && out.added === 0;
  return out;
}

export interface EditTotals {
  /** Drafts that became a document and were compared. */
  drafts: number;
  /** Of those, saved with no change at all. */
  unchanged: number;
  /** Of the drafts that became a document, the ones he then cancelled (not compared line by line). */
  cancelled: number;
  lines: number;
  exact: number;
  wording: number;
  price: number;
  quantity: number;
  removed: number;
  added: number;
  suggested: { accepted: number; changed: number; removed: number };
}

export const NO_EDITS: EditTotals = {
  drafts: 0, unchanged: 0, cancelled: 0, lines: 0, exact: 0, wording: 0, price: 0, quantity: 0, removed: 0, added: 0,
  suggested: { accepted: 0, changed: 0, removed: 0 },
};

/** Adds up the comparisons of many drafts. A cancelled (void) document counts as cancelled, not as lines. */
export function editTotals(pairs: { drafted: Line[]; saved: Line[]; cancelled?: boolean }[]): EditTotals {
  const t: EditTotals = { ...NO_EDITS, suggested: { accepted: 0, changed: 0, removed: 0 } };
  for (const p of pairs) {
    if (p.cancelled) { t.cancelled++; continue; }
    const d = compareDraft(p.drafted, p.saved);
    t.drafts++;
    if (d.unchanged) t.unchanged++;
    t.lines += d.drafted;
    t.exact += d.exact;
    t.wording += d.wording;
    t.price += d.price;
    t.quantity += d.quantity;
    t.removed += d.removed;
    t.added += d.added;
    t.suggested.accepted += d.suggested.accepted;
    t.suggested.changed += d.suggested.changed;
    t.suggested.removed += d.suggested.removed;
  }
  return t;
}

/** A share as a whole percent, or null when there is nothing to divide by (never shown as 0% or 100%). */
export const rate = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 100) : null);

// ---------- The numbers, from the database ----------

export interface TaskStats {
  task: string;
  calls: number;
  /** The model's answer passed the app's checks (a draft, or questions to ask first). */
  answered: number;
  /** …and it passed on the first try. */
  firstTry: number;
  /** The checks never passed: he was told "no te entendí". */
  failed: number;
  notAJob: number;
  cannot: number;
  /** The provider itself failed (no answer at all). */
  errors: number;
  /** Writing started early and not needed (talk, not work). Costs tokens; not a job. */
  unused: number;
  medianMs: number | null;
  p90Ms: number | null;
  cost: AiCost;
}

export interface QualitySummary {
  days: number;
  since: string;
  tasks: TaskStats[];
  /** Drafts Loro wrote (the writer answered with lines and nothing more to ask). */
  jobsWritten: number;
  /** Of every answer the writer gave that went through the checks. */
  firstTryRate: number | null;
  failureRate: number | null;
  /** Loro's spoken line: how many he wrote, and how many the amounts check threw away. */
  say: { written: number; dropped: number };
  /** Drafts written, and how many of them became a document. */
  saved: { written: number; saved: number };
  edits: EditTotals;
  reviews: { good: number; bad: number };
  /** All AI calls of the period, and the writer's alone (what a job costs). */
  cost: AiCost;
  writerCost: AiCost;
  costPerJobMicros: number | null;
}

const num = (v: unknown): number => Number(v ?? 0);
const lines = (v: unknown): Line[] =>
  (Array.isArray(v) ? v : []).map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    return {
      description: String(o.description ?? ""), ...(o.detail ? { detail: String(o.detail) } : {}),
      quantity: num(o.quantity), unitPriceCents: num(o.unitPriceCents), ...(o.source ? { source: String(o.source) } : {}),
    };
  });
const draftLines = (output: unknown): Line[] => lines((output as { items?: unknown } | null)?.items);

const sinceOf = (days: number, now: Date): Date => new Date(now.getTime() - days * 86_400_000);

/** Everything /admin/quality shows above the review list, for the last `days` days. */
export async function qualitySummary(days: number, now = new Date()): Promise<QualitySummary> {
  const since = sinceOf(days, now);
  const db = sql();
  const [stats, tokens, pairs, reviews] = await Promise.all([
    db`select task, count(*)::int as calls,
        count(*) filter (where result in ('ok','questions'))::int as answered,
        count(*) filter (where result in ('ok','questions') and attempts = 1)::int as first_try,
        count(*) filter (where result = 'failed')::int as failed,
        count(*) filter (where result = 'not_a_job')::int as not_a_job,
        count(*) filter (where result = 'cannot')::int as cannot,
        count(*) filter (where result = 'error')::int as errors,
        count(*) filter (where result = 'unused')::int as unused,
        count(*) filter (where result = 'ok')::int as ok,
        count(*) filter (where result = 'ok' and document_id is not null)::int as became,
        count(*) filter (where say_ok is not null)::int as say_written,
        count(*) filter (where say_ok = false)::int as say_dropped,
        percentile_cont(0.5) within group (order by ms) filter (where result not in ('error','unused')) as p50,
        percentile_cont(0.9) within group (order by ms) filter (where result not in ('error','unused')) as p90
      from ai_events where created_at >= ${since} group by task order by count(*) desc, task`,
    db`select task, model, sum(input_tokens)::bigint as tin, sum(output_tokens)::bigint as tout
      from ai_events where created_at >= ${since} group by task, model`,
    db`select e.output, d.items, d.status from ai_events e join documents d on d.id = e.document_id
      where e.task = 'parse' and e.result = 'ok' and e.created_at >= ${since}
      order by e.created_at desc limit 5000`,
    db`select r.verdict, count(*)::int as n from ai_reviews r join ai_events e on e.id = r.ai_event_id
      where e.created_at >= ${since} group by r.verdict`,
  ]);
  const use = (task?: string): TokenUse[] =>
    tokens.filter((t) => !task || t.task === task).map((t) => ({ model: String(t.model), inputTokens: num(t.tin), outputTokens: num(t.tout) }));
  const tasks: TaskStats[] = stats.map((r) => ({
    task: String(r.task), calls: num(r.calls), answered: num(r.answered), firstTry: num(r.first_try), failed: num(r.failed),
    notAJob: num(r.not_a_job), cannot: num(r.cannot), errors: num(r.errors), unused: num(r.unused),
    medianMs: r.p50 == null ? null : Math.round(num(r.p50)), p90Ms: r.p90 == null ? null : Math.round(num(r.p90)),
    cost: aiCost(use(String(r.task))),
  }));
  const parse = stats.find((r) => r.task === "parse");
  const writer = tasks.find((t) => t.task === "parse");
  const jobsWritten = num(parse?.ok);
  const checked = (writer?.answered ?? 0) + (writer?.failed ?? 0);
  const writerCost = aiCost(use("parse"));
  return {
    days, since: since.toISOString(), tasks, jobsWritten,
    firstTryRate: rate(writer?.firstTry ?? 0, checked),
    failureRate: rate(writer?.failed ?? 0, checked),
    say: { written: num(parse?.say_written), dropped: num(parse?.say_dropped) },
    saved: { written: jobsWritten, saved: num(parse?.became) },
    edits: editTotals(pairs.map((p) => ({ drafted: draftLines(p.output), saved: lines(p.items), cancelled: p.status === "void" }))),
    reviews: { good: num(reviews.find((r) => r.verdict === "good")?.n), bad: num(reviews.find((r) => r.verdict === "bad")?.n) },
    cost: aiCost(use()),
    writerCost,
    // What the writer used (first passes, retries and writing that wasn't needed included) for each draft that came out.
    costPerJobMicros: jobsWritten > 0 ? Math.round(writerCost.micros / jobsWritten) : null,
  };
}

/** AI cost per UTC day, oldest first, every day of the period present (zero when nothing ran). */
export async function costPerDay(days: number, now = new Date()): Promise<{ day: string; calls: number; cost: AiCost }[]> {
  const since = sinceOf(days, now);
  const rows = await sql()`select to_char((created_at at time zone 'utc')::date, 'YYYY-MM-DD') as day, model,
      count(*)::int as calls, sum(input_tokens)::bigint as tin, sum(output_tokens)::bigint as tout
    from ai_events where created_at >= ${since} group by 1, 2`;
  const out: { day: string; calls: number; cost: AiCost }[] = [];
  for (let t = Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate()); t <= now.getTime(); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    const mine = rows.filter((r) => r.day === day);
    out.push({ day, calls: mine.reduce((n, r) => n + num(r.calls), 0), cost: aiCost(mine.map((r) => ({ model: String(r.model), inputTokens: num(r.tin), outputTokens: num(r.tout) }))) });
  }
  return out;
}

export type Verdict = "good" | "bad";

export interface ReviewItem {
  id: string;
  at: string;
  task: string;
  surface: Surface;
  accountId: string;
  business: string;
  person: string;
  attempts: number;
  ms: number;
  costMicros: number | null;
  /** What he said (for a change to a draft: the change he asked for). */
  transcript: string;
  kind: string;
  customerName: string;
  say: string;
  /** What Loro wrote. */
  drafted: Line[];
  /** The document it became, with the lines as they stand now; null when it was never saved. */
  document: { id: string; number: string; status: string; kind: string } | null;
  diff: DraftDiff | null;
  review: { verdict: Verdict; note: string; by: string; at: string } | null;
}

export type ReviewFilter = "all" | "unreviewed" | "bad" | "edited";

/** Recent jobs for an admin to read: what he said, what Loro wrote, what was kept. Newest first. */
export async function reviewList(opts: { days: number; filter?: ReviewFilter; accountId?: string; limit?: number; now?: Date }): Promise<ReviewItem[]> {
  const now = opts.now ?? new Date();
  const since = sinceOf(opts.days, now);
  const db = sql();
  const filter = opts.filter ?? "all";
  const rows = await db`select e.id, e.created_at, e.task, e.surface, e.account_id, e.attempts, e.ms, e.model, e.input_tokens, e.output_tokens,
      e.transcript, e.output, coalesce(nullif(s.business_name, ''), nullif(a.name, ''), '') as business, coalesce(u.name, '') as person,
      d.id as doc_id, d.number, d.status, d.kind as doc_kind, d.items,
      r.verdict, r.note, r.reviewed_at, coalesce(ru.name, '') as reviewer
    from ai_events e
    join accounts a on a.id = e.account_id
    left join settings s on s.account_id = e.account_id
    left join users u on u.id = e.user_id
    left join documents d on d.id = e.document_id
    left join ai_reviews r on r.ai_event_id = e.id
    left join users ru on ru.id = r.reviewed_by
    where e.task in ('parse','revise') and e.result = 'ok' and e.created_at >= ${since}
      ${opts.accountId ? db`and e.account_id = ${opts.accountId}` : db``}
      ${filter === "unreviewed" ? db`and r.ai_event_id is null` : filter === "bad" ? db`and r.verdict = 'bad'` : db``}
    order by e.created_at desc limit ${filter === "edited" ? 500 : opts.limit ?? 50}`;
  const items = rows.map((r): ReviewItem => {
    const out = (r.output ?? {}) as { kind?: string; customerName?: string; say?: string; items?: unknown };
    const drafted = draftLines(r.output);
    const hasDoc = r.doc_id != null;
    return {
      id: String(r.id), at: new Date(r.created_at as string).toISOString(), task: String(r.task), surface: r.surface as Surface,
      accountId: String(r.account_id), business: String(r.business), person: String(r.person), attempts: num(r.attempts), ms: num(r.ms),
      costMicros: tokenCostMicros(String(r.model), num(r.input_tokens), num(r.output_tokens)),
      transcript: String(r.transcript ?? ""), kind: String(out.kind ?? ""), customerName: String(out.customerName ?? ""), say: String(out.say ?? ""),
      drafted,
      document: hasDoc ? { id: String(r.doc_id), number: String(r.number), status: String(r.status), kind: String(r.doc_kind) } : null,
      // A cancelled document was thrown away whole: there are no kept lines to compare with.
      diff: hasDoc && r.status !== "void" ? compareDraft(drafted, lines(r.items)) : null,
      review: r.verdict ? { verdict: r.verdict as Verdict, note: String(r.note ?? ""), by: String(r.reviewer), at: new Date(r.reviewed_at as string).toISOString() } : null,
    };
  });
  const kept = filter === "edited" ? items.filter((i) => i.diff && !i.diff.unchanged) : items;
  return kept.slice(0, opts.limit ?? 50);
}

/** An admin's verdict on one job; `null` takes it back. False when the job doesn't exist. */
export async function saveReview(eventId: string, verdict: Verdict | null, note: string, adminId: string): Promise<boolean> {
  if (!/^\d{1,18}$/.test(eventId)) return false;
  const [e] = await sql()`select id from ai_events where id = ${eventId} and task in ('parse','revise') and result = 'ok'`;
  if (!e) return false;
  if (verdict === null) {
    await sql()`delete from ai_reviews where ai_event_id = ${eventId}`;
    return true;
  }
  await sql()`insert into ai_reviews (ai_event_id, verdict, note, reviewed_by) values (${eventId}, ${verdict}, ${note.slice(0, 500)}, ${adminId})
    on conflict (ai_event_id) do update set verdict = excluded.verdict, note = excluded.note, reviewed_by = excluded.reviewed_by, reviewed_at = now()`;
  return true;
}

// ---------- One business ----------

export interface AccountAi {
  /** AI calls this month, by task. */
  tasks: { task: string; calls: number; failed: number }[];
  calls: number;
  cost: AiCost;
  /** Voice and messages this month, from usage: every line an estimate. */
  other: OtherUse;
  otherCost: ReturnType<typeof otherCostMicros>;
  /** AI cost per person (null = WhatsApp or a person since removed). */
  people: { userId: string | null; name: string; calls: number; cost: AiCost }[];
  recent: { id: string; at: string; task: string; surface: Surface; result: string; attempts: number; ms: number; person: string; costMicros: number | null }[];
}

/** One business's AI calls and what they cost since `since` (the first day of the month, for the account page). */
export async function accountAi(accountId: string, since: string): Promise<AccountAi> {
  const db = sql();
  const [byTask, byPerson, usage, recent] = await Promise.all([
    db`select task, model, count(*)::int as calls, count(*) filter (where result in ('failed','error'))::int as failed,
        sum(input_tokens)::bigint as tin, sum(output_tokens)::bigint as tout
      from ai_events where account_id = ${accountId} and created_at >= ${since} group by task, model`,
    db`select e.user_id, coalesce(u.name, '') as name, e.model, count(*)::int as calls, sum(e.input_tokens)::bigint as tin, sum(e.output_tokens)::bigint as tout
      from ai_events e left join users u on u.id = e.user_id
      where e.account_id = ${accountId} and e.created_at >= ${since} group by e.user_id, u.name, e.model`,
    db`select kind, sum(quantity)::bigint as q from usage_events
      where account_id = ${accountId} and created_at >= ${since}
        and kind in ('voice_chars','transcribe_seconds','sms','whatsapp','email') group by kind`,
    db`select e.id, e.created_at, e.task, e.surface, e.result, e.attempts, e.ms, e.model, e.input_tokens, e.output_tokens, coalesce(u.name, '') as person
      from ai_events e left join users u on u.id = e.user_id where e.account_id = ${accountId} order by e.created_at desc limit 25`,
  ]);
  const toUse = (r: Record<string, unknown>): TokenUse => ({ model: String(r.model), inputTokens: num(r.tin), outputTokens: num(r.tout) });
  const tasks = new Map<string, { task: string; calls: number; failed: number }>();
  for (const r of byTask) {
    const t = tasks.get(String(r.task)) ?? { task: String(r.task), calls: 0, failed: 0 };
    t.calls += num(r.calls);
    t.failed += num(r.failed);
    tasks.set(t.task, t);
  }
  const people = new Map<string, { userId: string | null; name: string; calls: number; use: TokenUse[] }>();
  for (const r of byPerson) {
    const key = r.user_id ? String(r.user_id) : "";
    const p = people.get(key) ?? { userId: r.user_id ? String(r.user_id) : null, name: String(r.name), calls: 0, use: [] };
    p.calls += num(r.calls);
    p.use.push(toUse(r));
    people.set(key, p);
  }
  const other: OtherUse = { ...NO_OTHER_USE };
  for (const r of usage) {
    const q = num(r.q);
    if (r.kind === "voice_chars") other.voiceChars = q;
    if (r.kind === "transcribe_seconds") other.transcribeSeconds = q;
    if (r.kind === "sms") other.sms = q;
    if (r.kind === "whatsapp") other.whatsapp = q;
    if (r.kind === "email") other.email = q;
  }
  const list = [...tasks.values()].sort((a, b) => b.calls - a.calls);
  return {
    tasks: list,
    calls: list.reduce((n, t) => n + t.calls, 0),
    cost: aiCost(byTask.map(toUse)),
    other,
    otherCost: otherCostMicros(other),
    people: [...people.values()].map((p) => ({ userId: p.userId, name: p.name, calls: p.calls, cost: aiCost(p.use) })).sort((a, b) => b.cost.micros - a.cost.micros),
    recent: recent.map((r) => ({
      id: String(r.id), at: new Date(r.created_at as string).toISOString(), task: String(r.task), surface: r.surface as Surface,
      result: String(r.result), attempts: num(r.attempts), ms: num(r.ms), person: String(r.person),
      costMicros: tokenCostMicros(String(r.model), num(r.input_tokens), num(r.output_tokens)),
    })),
  };
}

/** AI cost per business for a period, the most expensive first (the console's "what each business costs"). */
export async function costPerAccount(days: number, now = new Date(), limit = 15): Promise<{ accountId: string; business: string; calls: number; cost: AiCost }[]> {
  const since = sinceOf(days, now);
  const rows = await sql()`select e.account_id, coalesce(nullif(s.business_name, ''), nullif(a.name, ''), '') as business, e.model,
      count(*)::int as calls, sum(e.input_tokens)::bigint as tin, sum(e.output_tokens)::bigint as tout
    from ai_events e join accounts a on a.id = e.account_id left join settings s on s.account_id = e.account_id
    where e.created_at >= ${since} group by e.account_id, s.business_name, a.name, e.model`;
  const by = new Map<string, { accountId: string; business: string; calls: number; use: TokenUse[] }>();
  for (const r of rows) {
    const k = String(r.account_id);
    const x = by.get(k) ?? { accountId: k, business: String(r.business), calls: 0, use: [] };
    x.calls += num(r.calls);
    x.use.push({ model: String(r.model), inputTokens: num(r.tin), outputTokens: num(r.tout) });
    by.set(k, x);
  }
  return [...by.values()].map((x) => ({ accountId: x.accountId, business: x.business, calls: x.calls, cost: aiCost(x.use) }))
    .sort((a, b) => b.cost.micros - a.cost.micros).slice(0, limit);
}
