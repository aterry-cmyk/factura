import { sql } from "./db";
import { createResetLink, RESET_HOURS } from "./accounts";
import { accountEmail } from "./email/template";
import { emailConfigured, sendEmail } from "./send";
import { pushConfigured, sendPush } from "./push/apns";
import { loroNumber, whatsappConfigured } from "./whatsapp/telnyx";
import type { Lang } from "./types";

// The emails Loro sends people about their own account: a link to change a forgotten password, and a
// welcome when they sign up (which also tells the Loro team someone new joined). Never about a client.

export { esc } from "./email/template";

/** Where the emails' pictures and links live: the address given, else the app's own. */
const siteOf = (base?: string): string =>
  (base || process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "")).replace(/\/$/, "");

/**
 * The Loro email (lib/email/template.ts): Loro's icon and name on top, a title, a few lines, one
 * button, small print, and the links at the bottom. The first line is the title unless one is
 * given. Shared with the other emails the team sends (lib/support.ts).
 */
export function layout(
  lines: string[],
  button?: { label: string; url: string },
  after: string[] = [],
  opts: { base?: string; lang?: Lang; title?: string; picture?: boolean } = {},
): string {
  const site = siteOf(opts.base);
  const es = opts.lang !== "en";
  const title = opts.title ?? lines[0] ?? "";
  const rest = opts.title ? lines : lines.slice(1);
  return accountEmail({
    lang: es ? "es" : "en",
    preheader: rest[0] ?? title,
    brand: { icon: `${site}/brand/icon-192.png`, name: "Loro AI" },
    picture: opts.picture ? { src: `${site}/brand/loro-hola-336.png`, alt: "Loro" } : undefined,
    title,
    lines: rest,
    button,
    after,
    footer: {
      line: es ? "Loro AI · Facturas y estimados con tu voz" : "Loro AI · Invoices and estimates with your voice",
      links: [[es ? "Soporte" : "Support", `${site}/support`], [es ? "Términos" : "Terms", `${site}/terms${es ? "" : "?lang=en"}`], [es ? "Privacidad" : "Privacy", `${site}/privacy`]],
    },
  });
}

const RESET_PER_EMAIL = 3;
const RESET_PER_IP = 10;

/**
 * "Forgot your password?": emails a one-time link if the address has an account. The answer is the
 * same either way, so nobody can use it to learn who has an account; a few tries an hour at most.
 */
export async function sendResetEmail(emailRaw: unknown, base: string, ip: string, lang: Lang): Promise<"sent" | "setup"> {
  if (!emailConfigured()) return "setup";
  const email = typeof emailRaw === "string" ? emailRaw.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return "sent";
  const [ipN] = await sql()`select count(*)::int as n from auth_attempts where key = ${`forgot-ip:${ip}`} and created_at > now() - interval '1 hour'`;
  const [emN] = await sql()`select count(*)::int as n from auth_attempts where key = ${`forgot:${email}`} and created_at > now() - interval '1 hour'`;
  if (Number(ipN.n) >= RESET_PER_IP || Number(emN.n) >= RESET_PER_EMAIL) return "sent";
  await sql()`insert into auth_attempts (key) values (${`forgot-ip:${ip}`}), (${`forgot:${email}`})`;
  const [u] = await sql()`select u.id, u.name, coalesce(s.lang, ${lang}) as lang from users u
    left join memberships m on m.user_id = u.id left join settings s on s.account_id = m.account_id
    where u.email = ${email} limit 1`;
  if (!u) return "sent";
  const token = await createResetLink(String(u.id), String(u.id));
  const url = `${base.replace(/\/$/, "")}/reset?token=${token}`;
  const es = u.lang !== "en";
  const first = String(u.name ?? "").split(" ")[0];
  const lines = es
    ? [`Hola${first ? ` ${first}` : ""},`, "Pediste cambiar tu contraseña de Loro AI. Toca el botón para poner una nueva."]
    : [`Hi${first ? ` ${first}` : ""},`, "You asked to change your Loro AI password. Tap the button to set a new one."];
  const after = es
    ? [`El enlace dura ${RESET_HOURS} horas y sirve una sola vez.`, "Si no fuiste tú, ignora este correo: tu contraseña no cambia."]
    : [`The link lasts ${RESET_HOURS} hours and works once.`, "If this wasn't you, ignore this email: your password stays the same."];
  const label = es ? "Cambiar mi contraseña" : "Change my password";
  const r = await sendEmail({
    to: email, fromName: "Loro AI", subject: es ? "Cambia tu contraseña de Loro AI" : "Change your Loro AI password",
    html: layout(lines, { label, url }, after, { base, lang: es ? "es" : "en" }), text: [...lines, "", `${label}: ${url}`, "", ...after].join("\n"),
  });
  if (!r.ok) console.error("[reset email]", r.detail);
  return "sent";
}

/** A new business signed up: a welcome to them, and a heads-up to the Loro team. Never throws. */
export async function sendWelcome(userId: string, accountId: string, base: string): Promise<void> {
  try {
    const [r] = await sql()`select coalesce(u.email, '') as email, u.name, u.phone, u.whatsapp_wanted, m.role, a.name as business, a.plan, a.requested_plan, s.lang
      from users u join memberships m on m.user_id = u.id and m.account_id = ${accountId}
      join accounts a on a.id = m.account_id left join settings s on s.account_id = a.id where u.id = ${userId}`;
    if (!r) return;
    const es = r.lang !== "en";
    const first = String(r.name ?? "").split(" ")[0];
    const home = base.replace(/\/$/, "");
    const wa = whatsappConfigured() && r.whatsapp_wanted ? loroNumber() : "";
    // Someone who signed up with only a phone number has no email to welcome.
    if (emailConfigured() && r.email) {
      const lines = es
        ? [`¡Hola${first ? ` ${first}` : ""}! Bienvenido a Loro AI.`, "Dime el trabajo con tu voz y te hago la factura o el estimado. Nada le llega a tu cliente hasta que tú digas «Enviar».",
           "Para empezar: termina tus datos del negocio (2 minutos) y haz tu primera factura."]
        : [`Hi${first ? ` ${first}` : ""}! Welcome to Loro AI.`, "Tell me the job out loud and I'll write the invoice or estimate. Nothing reaches your customer until you say \"Send\".",
           "To start: finish your business details (2 minutes) and make your first invoice."];
      if (wa) lines.push(es ? `También puedes escribirme por WhatsApp al ${wa}. Conéctalo en Ajustes → WhatsApp.` : `You can also message me on WhatsApp at ${wa}. Connect it in Settings → WhatsApp.`);
      const label = es ? "Abrir Loro" : "Open Loro";
      const after = es ? [`¿Preguntas? Escríbenos desde ${home}/support`] : [`Questions? Reach us at ${home}/support`];
      const sent = await sendEmail({
        to: String(r.email), fromName: "Loro AI", subject: es ? "Bienvenido a Loro AI" : "Welcome to Loro AI",
        html: layout(lines, { label, url: home }, after, { base: home, lang: es ? "es" : "en", picture: true }), text: [...lines, "", `${label}: ${home}`, "", ...after].join("\n"),
      });
      if (!sent.ok) console.error("[welcome email]", sent.detail);
    }
    // The Loro team hears about each new business (not about people joining a team).
    if (r.role !== "owner") return;
    const plan = r.requested_plan ? `${r.plan} → pidió ${r.requested_plan}` : String(r.plan);
    const title = `🎉 Nueva cuenta: ${r.business || r.name}`;
    const body = `${[r.name, r.email, r.phone].filter(Boolean).join(" · ")} · plan ${plan}`;
    const admins = await sql()`select id, email from users where is_admin and email is not null`;
    const ids = admins.map((a) => String(a.id));
    const jobs: Promise<unknown>[] = [];
    if (ids.length && pushConfigured()) {
      const devices = await sql()`select token from push_devices where user_id in ${sql()(ids)}`;
      jobs.push(sendPush(devices.map((d) => String(d.token)), { title, body, url: "/admin" }));
    }
    if (emailConfigured())
      for (const a of admins)
        jobs.push(sendEmail({ to: String(a.email), fromName: "Loro AI", subject: title, text: `${body}\n\n${home}/admin`, html: layout([body], { label: "Ver en Admin", url: `${home}/admin` }, [], { base: home, title }) }));
    await Promise.allSettled(jobs);
  } catch (err) {
    console.error("[welcome]", err);
  }
}
