import { sql } from "./db";
import { later } from "./later";
import { clientOf, type Surface } from "./platform";

// What people do, for the console (/admin/activity). Only what isn't recorded elsewhere lands here:
// a document's own history (`events`) already says when it was made, sent, opened and paid, and
// `usage_events` counts what was used. The console reads all three; nothing is written twice.

export type ActivityKind =
  | "signed_up" | "signed_in" | "setup_done" | "app_open" | "prices_saved"
  | "whatsapp_linked" | "support_ticket" | "voice_turn" | "whatsapp_message";

export interface Activity {
  accountId: string;
  userId: string | null;
  kind: ActivityKind;
  platform: Surface;
  appVersion?: string;
  /** A short word about it: how he signed up, the ticket's number. Never his words or a client's name. */
  detail?: string;
}

/** Writes one row. "Opened the app" is kept to one a day per person and platform; setup counts once per business. */
export async function recordActivity(a: Activity): Promise<void> {
  const version = (a.appVersion ?? "").slice(0, 40);
  const detail = (a.detail ?? "").slice(0, 200);
  if (a.kind === "app_open") {
    if (!a.userId) return;
    await sql()`insert into activity_events (account_id, user_id, kind, platform, app_version, detail)
      values (${a.accountId}, ${a.userId}, 'app_open', ${a.platform}, ${version}, ${detail})
      on conflict (user_id, platform, day) where kind = 'app_open' do nothing`;
    return;
  }
  if (a.kind === "setup_done") {
    // The setup questions can be sent again to change an answer: only the first time is "finished setup".
    await sql()`insert into activity_events (account_id, user_id, kind, platform, app_version, detail)
      select ${a.accountId}, ${a.userId}, 'setup_done', ${a.platform}, ${version}, ${detail}
      where not exists (select 1 from activity_events where account_id = ${a.accountId} and kind = 'setup_done')`;
    return;
  }
  await sql()`insert into activity_events (account_id, user_id, kind, platform, app_version, detail)
    values (${a.accountId}, ${a.userId}, ${a.kind}, ${a.platform}, ${version}, ${detail})`;
}

/** Records it after the response, and never lets a failure reach the person. */
export const noteActivity = (a: Activity): Promise<void> => later("activity", () => recordActivity(a));

/** The same, for a route with the request in hand: the platform and app version come from its headers. */
export function noteRequestActivity(
  req: Request, who: { accountId: string; userId: string }, kind: ActivityKind, detail = "",
): Promise<void> {
  const c = clientOf(req);
  return noteActivity({ accountId: who.accountId, userId: who.userId, kind, platform: c.platform, appVersion: c.appVersion, detail });
}

/**
 * A document's history already has its "created" entry; this adds who made it and from where (the
 * iPhone app, Android, the website), which the history didn't keep. No new row is written.
 */
export function noteDocumentMade(req: Request, who: { userId: string }, documentId: string): Promise<void> {
  const { platform } = clientOf(req);
  return later("activity", () => sql()`update events set platform = ${platform}, user_id = ${who.userId}
    where document_id = ${documentId} and kind = 'created' and platform is null`);
}

// ---------- Reading it back, for the console ----------

const num = (v: unknown): number => Number(v ?? 0);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isAccountId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** The entries of a document's history the console shows as activity (made, sent, opened, accepted, paid). */
const DOC_KINDS = ["created", "sent_email", "sent_sms", "sent_whatsapp", "sent_scheduled", "shared_whatsapp", "viewed", "email_opened", "accepted_by_customer", "paid", "paid_online"];

export interface ActiveCounts {
  /** People who did anything in the last 24 hours, 7 days and 30 days. */
  day: number;
  week: number;
  month: number;
  byPlatform: { platform: Surface; day: number; week: number; month: number }[];
}

/**
 * Who was active: anyone with a row in `activity_events` (opened the app, signed in, talked to Loro,
 * wrote on WhatsApp, sent a ticket…) or who made a document. Counted since recording began; before
 * that there is nothing to count, and the page says so.
 */
export async function activeCounts(now = new Date(), accountId?: string): Promise<ActiveCounts> {
  const db = sql();
  const at = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const acts = db`(
      select user_id, platform, created_at from activity_events
        where user_id is not null and created_at >= ${at(30)} ${accountId ? db`and account_id = ${accountId}` : db``}
      union all
      select e.user_id, e.platform, e.created_at from events e join documents d on d.id = e.document_id
        where e.user_id is not null and e.platform is not null and e.created_at >= ${at(30)}
          ${accountId ? db`and d.account_id = ${accountId}` : db``}
    ) acts`;
  const [[all], rows] = await Promise.all([
    db`select count(distinct user_id) filter (where created_at >= ${at(1)})::int as d, count(distinct user_id) filter (where created_at >= ${at(7)})::int as w,
        count(distinct user_id)::int as m from ${acts}`,
    db`select platform, count(distinct user_id) filter (where created_at >= ${at(1)})::int as d, count(distinct user_id) filter (where created_at >= ${at(7)})::int as w,
        count(distinct user_id)::int as m from ${acts} group by platform`,
  ]);
  const order: Surface[] = ["ios", "android", "web", "whatsapp"];
  return {
    day: num(all?.d), week: num(all?.w), month: num(all?.m),
    byPlatform: order.map((platform) => {
      const r = rows.find((x) => x.platform === platform);
      return { platform, day: num(r?.d), week: num(r?.w), month: num(r?.m) };
    }),
  };
}

export interface Funnel {
  signedUp: number;
  setupDone: number;
  firstDocument: number;
  firstSent: number;
  firstPaid: number;
}

/**
 * How far the businesses that signed up in the last `days` days got (null = every business ever).
 * Read from what already exists: the account, its setup flag and its documents. Each step is
 * counted on its own, so a business that was paid without "sending" from the app still counts as paid.
 */
export async function funnel(days: number | null, now = new Date()): Promise<Funnel> {
  const db = sql();
  const since = days === null ? null : new Date(now.getTime() - days * 86_400_000);
  const [r] = await db`select count(*)::int as signed_up,
      count(*) filter (where s.onboarded)::int as setup_done,
      count(*) filter (where exists (select 1 from documents d where d.account_id = a.id))::int as first_document,
      count(*) filter (where exists (select 1 from documents d where d.account_id = a.id and d.sent_at is not null))::int as first_sent,
      count(*) filter (where exists (select 1 from documents d where d.account_id = a.id and d.paid_at is not null))::int as first_paid
    from accounts a left join settings s on s.account_id = a.id
    where exists (select 1 from memberships m where m.account_id = a.id)
      ${since ? db`and a.created_at >= ${since}` : db``}`;
  return { signedUp: num(r?.signed_up), setupDone: num(r?.setup_done), firstDocument: num(r?.first_document), firstSent: num(r?.first_sent), firstPaid: num(r?.first_paid) };
}

/** Invoices and estimates made per UTC day, oldest first, every day of the period present (zero when none). */
export async function documentsPerDay(days: number, now = new Date(), accountId?: string): Promise<{ day: string; invoices: number; estimates: number }[]> {
  const db = sql();
  const since = new Date(now.getTime() - days * 86_400_000);
  const rows = await db`select to_char((created_at at time zone 'utc')::date, 'YYYY-MM-DD') as day, kind, count(*)::int as n
    from documents where created_at >= ${since} ${accountId ? db`and account_id = ${accountId}` : db``} group by 1, 2`;
  const out: { day: string; invoices: number; estimates: number }[] = [];
  for (let t = Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate()); t <= now.getTime(); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    const n = (kind: string) => num(rows.find((r) => r.day === day && r.kind === kind)?.n);
    out.push({ day, invoices: n("invoice"), estimates: n("estimate") });
  }
  return out;
}

export interface FeedItem {
  at: string;
  /** An activity kind, or a document's history entry ("created", "sent_email", "viewed", "paid"…). */
  kind: string;
  platform: Surface | null;
  appVersion: string;
  detail: string;
  accountId: string;
  business: string;
  person: string;
  /** For a document's entry: which document. */
  document: { id: string; number: string; kind: string } | null;
}

/**
 * The latest things people did, newest first: their own activity and their documents' history, read
 * together. A document's entry never carries the client's email or phone here, only what happened.
 */
export async function activityFeed(opts: { accountId?: string; limit?: number } = {}): Promise<FeedItem[]> {
  const db = sql();
  const acct = opts.accountId;
  const rows = await db`select x.*, coalesce(nullif(s.business_name, ''), nullif(a.name, ''), '') as business, coalesce(u.name, '') as person
    from (
      select created_at as at, kind, platform, app_version, detail, account_id, user_id, null::uuid as doc_id, null::text as doc_number, null::text as doc_kind
        from activity_events where true ${acct ? db`and account_id = ${acct}` : db``}
      union all
      select e.created_at, e.kind, e.platform, '', '', d.account_id, e.user_id, d.id, d.number, d.kind
        from events e join documents d on d.id = e.document_id
        where e.kind in ${db(DOC_KINDS)} ${acct ? db`and d.account_id = ${acct}` : db``}
    ) x
    join accounts a on a.id = x.account_id
    left join settings s on s.account_id = x.account_id
    left join users u on u.id = x.user_id
    order by x.at desc limit ${opts.limit ?? 100}`;
  return rows.map((r) => ({
    at: new Date(r.at as string).toISOString(), kind: String(r.kind), platform: (r.platform as Surface | null) ?? null, appVersion: String(r.app_version ?? ""),
    detail: String(r.detail ?? ""), accountId: String(r.account_id), business: String(r.business), person: String(r.person),
    document: r.doc_id ? { id: String(r.doc_id), number: String(r.doc_number), kind: String(r.doc_kind) } : null,
  }));
}

/** For one business: when each of its people was last seen doing something, and from where. */
export async function peopleSeen(accountId: string): Promise<Map<string, { at: string; platform: Surface; appVersion: string }>> {
  const rows = await sql()`select distinct on (user_id) user_id, platform, app_version, created_at from activity_events
    where account_id = ${accountId} and user_id is not null order by user_id, created_at desc`;
  return new Map(rows.map((r) => [String(r.user_id), { at: new Date(r.created_at as string).toISOString(), platform: r.platform as Surface, appVersion: String(r.app_version ?? "") }]));
}

/** Business names for the console's "filter by business" list. */
export async function accountChoices(): Promise<{ id: string; name: string }[]> {
  const rows = await sql()`select a.id, coalesce(nullif(s.business_name, ''), nullif(a.name, ''), '') as name
    from accounts a left join settings s on s.account_id = a.id order by 2, a.created_at`;
  return rows.map((r) => ({ id: String(r.id), name: String(r.name) }));
}
