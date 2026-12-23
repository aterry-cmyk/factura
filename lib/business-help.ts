import { sql } from "./db";
import { emailConfigured, sendEmail } from "./send";
import { pushConfigured, sendPush } from "./push/apns";
import { sendWhatsApp, whatsappConfigured } from "./whatsapp/telnyx";

// A business asked the Loro team for help during setup: a website ($300), or registering the business
// and getting its EIN (price on a call). Saved for the admin list, and the Loro admins hear about it on
// their iPhones, on WhatsApp (inside the 24 hours) and by email when email is connected.

export type HelpWant = "website" | "ein";
export const HELP_WANTS: HelpWant[] = ["website", "ein"];

export interface HelpRequest {
  id: string;
  wants: HelpWant;
  createdAt: string;
  handledAt: string | null;
  note: string;
  accountId: string;
  business: string;
  owner: string;
  phone: string;
  email: string;
  trade: string;
  state: string;
  legalEntity: string;
  hasEin: boolean | null;
}

const LABEL: Record<HelpWant, string> = { website: "Página web ($300)", ein: "Registrar negocio / EIN (precio por llamada)" };

/** Saves the request (one open request per business and kind) and tells the admins. false = already asked. */
export async function requestHelp(accountId: string, userId: string, wants: HelpWant): Promise<boolean> {
  const [row] = await sql()`insert into business_help_requests (account_id, user_id, wants) values (${accountId}, ${userId}, ${wants})
    on conflict (account_id, wants) where handled_at is null do nothing returning id`;
  if (!row) return false;
  const [r] = await requests(String(row.id));
  if (r) await tellAdmins(r).catch((err) => console.error("[business help]", err));
  return true;
}

async function requests(id?: string): Promise<HelpRequest[]> {
  const rows = await sql()`select h.id, h.wants, h.created_at, h.handled_at, h.note, h.account_id,
      s.business_name, s.owner_name, s.phone, s.email, s.trade, s.state, s.legal_entity, s.has_ein,
      u.email as user_email, u.phone as user_phone, u.name as user_name
    from business_help_requests h
    left join settings s on s.account_id = h.account_id
    left join users u on u.id = h.user_id
    ${id ? sql()`where h.id = ${id}` : sql()``}
    order by h.handled_at is not null, h.created_at desc limit 200`;
  return rows.map((r) => ({
    id: String(r.id),
    wants: r.wants === "ein" ? "ein" : "website",
    createdAt: new Date(r.created_at as string).toISOString(),
    handledAt: r.handled_at ? new Date(r.handled_at as string).toISOString() : null,
    note: String(r.note ?? ""),
    accountId: String(r.account_id),
    business: String(r.business_name ?? ""),
    owner: String(r.owner_name || r.user_name || ""),
    phone: String(r.phone || r.user_phone || ""),
    email: String(r.email || r.user_email || ""),
    trade: String(r.trade ?? ""),
    state: String(r.state ?? ""),
    legalEntity: String(r.legal_entity ?? ""),
    hasEin: r.has_ein == null ? null : Boolean(r.has_ein),
  }));
}

export const listHelpRequests = () => requests();

export async function markHelpHandled(id: string, done: boolean): Promise<void> {
  await sql()`update business_help_requests set handled_at = ${done ? sql()`now()` : null} where id = ${id}`;
}

const ENTITY: Record<string, string> = { llc: "LLC", corp: "Corporación", sole: "A su nombre", none: "No registrado" };

export function helpSummary(r: HelpRequest): string {
  return [
    `Pide: ${LABEL[r.wants]}`,
    `${r.business || "(sin nombre)"} — ${r.owner}`,
    r.phone && `Tel: ${r.phone}`,
    r.email && `Email: ${r.email}`,
    [r.trade, r.state].filter(Boolean).join(" · "),
    `Registro: ${ENTITY[r.legalEntity] ?? "—"} · EIN: ${r.hasEin == null ? "—" : r.hasEin ? "sí" : "no"}`,
  ].filter(Boolean).join("\n");
}

async function tellAdmins(r: HelpRequest): Promise<void> {
  const admins = await sql()`select u.id, u.email from users u where u.is_admin`;
  if (admins.length === 0) return;
  const ids = admins.map((a) => String(a.id));
  const title = `🧰 ${r.business || "Un negocio"} pide ayuda`;
  const body = helpSummary(r);
  const base = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  const jobs: Promise<unknown>[] = [];
  if (pushConfigured()) {
    const devices = await sql()`select token from push_devices where user_id in ${sql()(ids)}`;
    jobs.push(sendPush(devices.map((d) => String(d.token)), { title, body: `${LABEL[r.wants]} · ${r.phone || r.email}`, url: "/admin/help" }));
  }
  if (whatsappConfigured()) {
    const phones = await sql()`select phone from whatsapp_links where user_id in ${sql()(ids)} and verified_at is not null
      and last_inbound_at > now() - interval '23 hours 30 minutes'`;
    for (const p of phones) jobs.push(sendWhatsApp(String(p.phone), { body: `*${title}*\n${body}${base ? `\n\n${base}/admin/help` : ""}` }));
  }
  if (emailConfigured()) {
    for (const a of admins) {
      jobs.push(sendEmail({
        to: String(a.email), fromName: "Loro AI", subject: `${title}: ${LABEL[r.wants]}`, text: `${body}\n\n${base}/admin/help`,
        html: `<pre style="font-family:Arial,sans-serif;font-size:15px">${body.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</pre><p><a href="${base}/admin/help">Ver en Admin</a></p>`,
      }));
    }
  }
  await Promise.allSettled(jobs);
}
