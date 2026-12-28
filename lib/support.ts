import { layout } from "./account-emails";
import { sql } from "./db";
import type { Platform } from "./platform";
import { pushConfigured, sendPush } from "./push/apns";
import { emailConfigured, sendEmail } from "./send";
import type { Lang } from "./types";

// Support tickets: a signed-in person writes to the Loro team from Más → Soporte (the website and
// the apps), the team answers from /admin/support, and the answer shows under his message. The team
// hears about a new ticket and the person about an answer, by notification and by email when email is
// connected. Nothing is faked: without push or email keys nobody is told anything was sent.

export type TicketTopic = "problem" | "question" | "idea";
export type TicketStatus = "open" | "answered" | "closed";
export const TICKET_TOPICS: TicketTopic[] = ["problem", "question", "idea"];
export const TICKET_STATUSES: TicketStatus[] = ["open", "answered", "closed"];

export const MESSAGE_MIN = 5;
export const MESSAGE_MAX = 2000;
export const REPLY_MAX = 4000;
/** Tickets one person may send in 24 hours. */
export const TICKETS_PER_DAY = 10;
/** His own tickets, newest first. */
export const MY_TICKETS_MAX = 30;

export interface TicketInput {
  message: string;
  topic: TicketTopic;
  screen: string;
  appVersion: string;
  device: string;
}

export type TicketProblem = "message_missing" | "message_long";

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** What the app sent, checked. The message keeps its line breaks; everything else is one clipped line. */
export function readTicket(raw: unknown): { ok: true; value: TicketInput } | { ok: false; error: TicketProblem } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const message = typeof b.message === "string" ? b.message.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  if (message.length < MESSAGE_MIN) return { ok: false, error: "message_missing" };
  if (message.length > MESSAGE_MAX) return { ok: false, error: "message_long" };
  const topic = (TICKET_TOPICS as string[]).includes(b.topic as string) ? (b.topic as TicketTopic) : "problem";
  return { ok: true, value: { message, topic, screen: text(b.screen, 80), appVersion: text(b.appVersion, 40), device: text(b.device, 80) } };
}

/** "S-0012": the number he and the team both see. */
export const ticketNumber = (seq: number | string): string => `S-${String(seq).padStart(4, "0")}`;

/** What his app reads back (the contract's shape). */
export interface MyTicket {
  id: string;
  number: string;
  topic: TicketTopic;
  message: string;
  status: TicketStatus;
  reply: string;
  createdAt: string;
  answeredAt: string | null;
}

/** What the team sees: the ticket with who wrote it and from where. */
export interface AdminTicket extends MyTicket {
  accountId: string;
  business: string;
  person: string;
  email: string;
  phone: string;
  platform: Platform;
  appVersion: string;
  screen: string;
  device: string;
}

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString());

const toMine = (r: Record<string, unknown>): MyTicket => ({
  id: String(r.id),
  number: ticketNumber(String(r.seq)),
  topic: r.topic as TicketTopic,
  message: String(r.message),
  status: r.status as TicketStatus,
  reply: String(r.reply ?? ""),
  createdAt: iso(r.created_at)!,
  answeredAt: iso(r.answered_at),
});

/**
 * Saves his message. Refused past ten in 24 hours (`too_many`), which is counted on the server so a
 * stuck button or a script can't flood the team.
 */
export async function createTicket(
  who: { userId: string; accountId: string }, t: TicketInput, platform: Platform,
): Promise<{ ok: true; id: string; number: string } | { ok: false; error: "too_many" }> {
  const [n] = await sql()`select count(*)::int as n from support_tickets where user_id = ${who.userId} and created_at > now() - interval '24 hours'`;
  if (Number(n.n) >= TICKETS_PER_DAY) return { ok: false, error: "too_many" };
  const [r] = await sql()`insert into support_tickets (account_id, user_id, topic, message, screen, app_version, device, platform)
    values (${who.accountId}, ${who.userId}, ${t.topic}, ${t.message}, ${t.screen}, ${t.appVersion}, ${t.device}, ${platform}) returning id, seq`;
  return { ok: true, id: String(r.id), number: ticketNumber(String(r.seq)) };
}

/** His own tickets in this business, newest first. */
export async function myTickets(who: { userId: string; accountId: string }): Promise<MyTicket[]> {
  const rows = await sql()`select id, seq, topic, message, status, reply, created_at, answered_at from support_tickets
    where user_id = ${who.userId} and account_id = ${who.accountId} order by created_at desc limit ${MY_TICKETS_MAX}`;
  return rows.map(toMine);
}

async function adminRows(where: { id?: string; status?: TicketStatus; accountId?: string }, limit: number): Promise<AdminTicket[]> {
  const db = sql();
  const rows = await db`select t.id, t.seq, t.topic, t.message, t.status, t.reply, t.created_at, t.answered_at, t.account_id,
      t.platform, t.app_version, t.screen, t.device,
      coalesce(nullif(s.business_name, ''), nullif(a.name, ''), '') as business,
      u.name as person, coalesce(u.email, '') as email, u.phone
    from support_tickets t
    join accounts a on a.id = t.account_id
    left join settings s on s.account_id = t.account_id
    join users u on u.id = t.user_id
    where true
      ${where.id ? db`and t.id = ${where.id}` : db``}
      ${where.status ? db`and t.status = ${where.status}` : db``}
      ${where.accountId ? db`and t.account_id = ${where.accountId}` : db``}
    order by (t.status = 'open') desc, t.created_at desc limit ${limit}`;
  return rows.map((r) => ({
    ...toMine(r),
    accountId: String(r.account_id),
    business: String(r.business ?? ""),
    person: String(r.person ?? ""),
    email: String(r.email ?? ""),
    phone: String(r.phone ?? ""),
    platform: r.platform as Platform,
    appVersion: String(r.app_version ?? ""),
    screen: String(r.screen ?? ""),
    device: String(r.device ?? ""),
  }));
}

/** Every ticket for the team, the open ones first. */
export const listTickets = (filter: { status?: TicketStatus; accountId?: string } = {}, limit = 200): Promise<AdminTicket[]> => adminRows(filter, limit);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getTicket(id: string): Promise<AdminTicket | null> {
  if (!UUID.test(id)) return null;
  return (await adminRows({ id }, 1))[0] ?? null;
}

export async function ticketCounts(): Promise<Record<TicketStatus, number>> {
  const rows = await sql()`select status, count(*)::int as n from support_tickets group by status`;
  const out: Record<TicketStatus, number> = { open: 0, answered: 0, closed: 0 };
  for (const r of rows) if ((TICKET_STATUSES as string[]).includes(String(r.status))) out[r.status as TicketStatus] = Number(r.n);
  return out;
}

export type AnswerProblem = "reply_missing" | "reply_long" | "status_invalid" | "not_found";

/** An admin's change, checked: an answer (which marks the ticket answered), or only a new status. */
export function readAnswer(raw: unknown): { ok: true; value: { reply: string | null; status: TicketStatus | null } } | { ok: false; error: AnswerProblem } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const has = typeof b.reply === "string";
  const reply = has ? (b.reply as string).replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  if (has && !reply) return { ok: false, error: "reply_missing" };
  if (reply.length > REPLY_MAX) return { ok: false, error: "reply_long" };
  const status = b.status === undefined || b.status === null ? null : (TICKET_STATUSES as string[]).includes(b.status as string) ? (b.status as TicketStatus) : false;
  if (status === false) return { ok: false, error: "status_invalid" };
  if (!has && !status) return { ok: false, error: "reply_missing" };
  return { ok: true, value: { reply: has ? reply : null, status } };
}

/**
 * Stores the team's answer (status → answered, unless the admin chose another) or only a new status.
 * Returns the ticket as it now stands and whether a new answer was written (so the person is told
 * once per answer, not when a ticket is only closed).
 */
export async function answerTicket(
  id: string, change: { reply: string | null; status: TicketStatus | null }, adminId: string,
): Promise<{ ok: true; ticket: AdminTicket; answered: boolean } | { ok: false; error: "not_found" }> {
  if (!UUID.test(id)) return { ok: false, error: "not_found" };
  const rows = change.reply !== null
    ? await sql()`update support_tickets set reply = ${change.reply}, status = ${change.status ?? "answered"}, answered_by = ${adminId}, answered_at = now()
        where id = ${id} returning id`
    : await sql()`update support_tickets set status = ${change.status!} where id = ${id} returning id`;
  if (rows.length !== 1) return { ok: false, error: "not_found" };
  const ticket = await getTicket(id);
  if (!ticket) return { ok: false, error: "not_found" };
  return { ok: true, ticket, answered: change.reply !== null };
}

const TOPIC: Record<TicketTopic, Record<Lang, string>> = {
  problem: { es: "Problema", en: "Problem" },
  question: { es: "Pregunta", en: "Question" },
  idea: { es: "Idea", en: "Idea" },
};
export const topicLabel = (t: TicketTopic, lang: Lang): string => TOPIC[t][lang];

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** The line the team reads first: who, from where, about what. */
export function ticketSummary(t: AdminTicket): string {
  return [
    `${t.number} · ${TOPIC[t.topic].es} · ${t.business || "(sin nombre)"} — ${t.person}`,
    [t.platform, t.appVersion && `v${t.appVersion}`, t.screen && `en ${t.screen}`, t.device].filter(Boolean).join(" · "),
    [t.phone, t.email].filter(Boolean).join(" · "),
    "",
    t.message,
  ].filter((l, i) => l || i === 3).join("\n");
}

/** A new ticket: a notification on the admins' iPhones and an email to each, when those are set up. Never throws. */
export async function tellAdmins(t: AdminTicket, base: string): Promise<void> {
  try {
    const admins = await sql()`select id, email from users where is_admin`;
    if (!admins.length) return;
    const ids = admins.map((a) => String(a.id));
    const title = `🛟 Soporte ${t.number}: ${t.business || t.person || "un negocio"}`;
    const home = base.replace(/\/$/, "");
    const jobs: Promise<unknown>[] = [];
    if (pushConfigured()) {
      const devices = await sql()`select token from push_devices where user_id in ${sql()(ids)}`;
      jobs.push(sendPush(devices.map((d) => String(d.token)), { title, body: `${TOPIC[t.topic].es}: ${clip(oneLine(t.message), 200)}`, url: "/admin/support" }));
    }
    if (emailConfigured()) {
      const lines = ticketSummary(t).split("\n").filter(Boolean);
      for (const a of admins) {
        if (!a.email) continue;
        jobs.push(sendEmail({
          to: String(a.email), fromName: "Loro AI", subject: title, text: `${ticketSummary(t)}\n\n${home}/admin/support`,
          html: layout(lines, { label: "Responder en Admin", url: `${home}/admin/support` }, [], { base: home, title }),
        }).then((r) => { if (!r.ok) console.error("[support email]", r.detail); }));
      }
    }
    await Promise.allSettled(jobs);
  } catch (err) {
    console.error("[support]", err);
  }
}

/** The team answered: a notification on his phone, and an email if he has one. Never throws. */
export async function tellPerson(t: AdminTicket, base: string): Promise<void> {
  try {
    const [r] = await sql()`select u.id, coalesce(u.email, '') as email, u.name, s.lang from support_tickets k
      join users u on u.id = k.user_id left join settings s on s.account_id = k.account_id where k.id = ${t.id}`;
    if (!r) return;
    const es = r.lang !== "en";
    const home = base.replace(/\/$/, "");
    const first = String(r.name ?? "").split(" ")[0];
    const title = es ? `Loro te respondió (${t.number})` : `Loro answered you (${t.number})`;
    const jobs: Promise<unknown>[] = [];
    if (pushConfigured()) {
      const devices = await sql()`select token from push_devices where user_id = ${r.id}`;
      jobs.push(sendPush(devices.map((d) => String(d.token)), { title, body: clip(oneLine(t.reply), 300), url: "/support" }));
    }
    if (emailConfigured() && r.email) {
      const lines = es
        ? [`Hola${first ? ` ${first}` : ""},`, "El equipo de Loro respondió a tu mensaje:", `«${clip(oneLine(t.message), 300)}»`, "Respuesta:", t.reply]
        : [`Hi${first ? ` ${first}` : ""},`, "The Loro team answered your message:", `"${clip(oneLine(t.message), 300)}"`, "Answer:", t.reply];
      const label = es ? "Ver en Loro" : "See it in Loro";
      const after = es ? ["También lo ves en la app: Más → Soporte."] : ["You can also see it in the app: More → Support."];
      jobs.push(sendEmail({
        to: String(r.email), fromName: "Loro AI", subject: title,
        html: layout(lines, { label, url: `${home}/support` }, after, { base: home, lang: es ? "es" : "en" }), text: [...lines, "", `${label}: ${home}/support`, "", ...after].join("\n"),
      }).then((x) => { if (!x.ok) console.error("[support email]", x.detail); }));
    }
    await Promise.allSettled(jobs);
  } catch (err) {
    console.error("[support]", err);
  }
}
