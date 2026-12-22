import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/Header";
import { MoreActions } from "@/components/MoreActions";
import { sql } from "@/lib/db";
import { PLANS } from "@/lib/plans";
import { headerUser, pageCtx } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { getTeam } from "@/lib/team";
import { countryName } from "@/lib/voice";
import { linkStatus } from "@/lib/whatsapp/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Más" };

const P = {
  clients: "M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5 M16 4.5a3.5 3.5 0 0 1 0 7 M18.5 14.7c1.6.9 2.6 2.6 3 5.3",
  est: "M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
  price: "M3 12V4h8l10 10-8 8z M7.5 8.5h.01",
  team: "M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M5 20c1-3.5 3.8-5.5 7-5.5s6 2 7 5.5",
  pay: "M2.5 5.5h19v13h-19z M2.5 10h19 M6 15h4",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 13a7.6 7.6 0 0 0 0-2l2-1.5-2-3.4-2.3.9a7.5 7.5 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.5 7.5 0 0 0-1.7 1l-2.3-.9-2 3.4 2 1.5a7.6 7.6 0 0 0 0 2l-2 1.5 2 3.4 2.3-.9a7.5 7.5 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 1.7-1l2.3.9 2-3.4z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c1.2-4 4.3-6 8-6s6.8 2 8 6",
  voice: "M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3z M19 11a7 7 0 0 1-14 0 M12 18v3",
  wa: "M4 20l1.3-3.9A8 8 0 1 1 8 18.8z M9 9.5c.3 2 2 4 4.5 4.8l1.3-1.2 1.8.9-.4 1.6c-3.6.4-7.2-3.2-7.1-6.9l1.6-.4.9 1.8z",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14 M12 17.5h.01",
  admin: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4",
  chev: "M9 6l6 6-6 6",
};
const Ic = ({ d, bg, fg }: { d: string; bg: string; fg: string }) => (
  <span className="mo-ic" style={{ background: bg }}>
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke={fg} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
  </span>
);

/** "Más": everything that isn't one of the four tabs, grouped, each with a line saying what's inside. */
export default async function MorePage() {
  const ctx = await pageCtx();
  const s = await getSettings(ctx.accountId);
  const es = s.lang === "es";
  const L = (a: string, b: string) => (es ? a : b);
  const [[c], [p], team, wa] = await Promise.all([
    sql()`select count(*)::int as n from customers where account_id = ${ctx.accountId}`,
    sql()`select count(distinct lower(i->>'description'))::int as n from documents d, jsonb_array_elements(d.items) i where d.account_id = ${ctx.accountId}`,
    getTeam(ctx.accountId, ctx.plan),
    linkStatus(ctx.userId),
  ]);
  const owner = ctx.role === "owner";
  const plan = PLANS[ctx.plan];
  const initials = (s.name || ctx.accountName || ctx.name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "L";
  const row = (href: string, d: string, bg: string, fg: string, title: string, sub: string, end?: React.ReactNode, testid?: string) => (
    <li>
      <Link href={href} data-testid={testid}>
        <Ic d={d} bg={bg} fg={fg} />
        <span className="mo-txt"><b>{title}</b><small>{sub}</small></span>
        <span className="mo-end">{end}<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={P.chev} /></svg></span>
      </Link>
    </li>
  );
  const free = team.seats === null ? null : Math.max(0, team.seats - team.used);
  return (
    <main className="wrap narrow more-page">
      <Header lang={s.lang} user={headerUser(ctx)} />
      <h1>{L("Más", "More")}</h1>
      <div className="mo-me">
        <span className="mo-logo">{s.hasLogo ? <img src="/api/settings/logo" alt="" /> : initials}</span>
        <span className="mo-who">
          <b>{s.name || ctx.accountName || L("Tu negocio", "Your business")}</b>
          <small>{ctx.name || ctx.email} · {owner ? L("Dueño", "Owner") : L("Equipo", "Team")}</small>
          <span className="mo-plan" data-testid="more-plan">{plan.name[s.lang]}</span>
        </span>
      </div>
      <div className="mo-quick">
        <Link href="/clients"><Ic d={P.clients} bg="#e7f0ff" fg="#2f5bd3" />{L("Clientes", "Clients")}<small>{Number(c.n)}</small></Link>
        <Link href="/estimator"><Ic d={P.est} bg="#fff4d6" fg="#b07800" />{L("Estimador", "Estimator")}<small>{L("Con fotos", "With photos")}</small></Link>
        <Link href="/prices"><Ic d={P.price} bg="#e9f9ef" fg="#1f7a45" />{L("Precios", "Prices")}<small>{Number(p.n)}</small></Link>
      </div>
      <section className="mo-group">
        <h2>{L("Equipo y cobros", "Team and payments")}</h2>
        <ul>
          {owner && row("/settings/team", P.team, "#efe9ff", "#6a3fd1", L("Equipo", "Team"),
            free === null ? L(`${team.used} personas`, `${team.used} people`) : L(`${team.used} ${team.used === 1 ? "persona" : "personas"} · ${free} lugares libres`, `${team.used} ${team.used === 1 ? "person" : "people"} · ${free} seats left`))}
          {owner && row("/settings#pagos", P.pay, "#e9f9ef", "#1f7a45", L("Cobros en línea", "Online payments"), L("Tarjeta y banco", "Card and bank"),
            s.stripeReady ? <span className="mo-badge">{L("Activo", "On")}</span> : <span className="mo-badge off">{L("Sin conectar", "Not set up")}</span>)}
          {row("/settings#whatsapp", P.wa, "#e2f7e9", "#1d9c50", "WhatsApp", wa ? L("Conectado", "Connected") : L("Notas de voz → facturas listas", "Voice notes → ready invoices"),
            wa ? <span className="mo-badge">{L("Activo", "On")}</span> : undefined)}
        </ul>
      </section>
      <section className="mo-group">
        <h2>{L("Tu cuenta", "Your account")}</h2>
        <ul>
          {row("/settings", P.gear, "#f1ecdf", "#5d6b62", L("Ajustes del negocio", "Business settings"), L("Logo, impuestos y pagos", "Logo, taxes and payments"))}
          {row("/account", P.user, "#f1ecdf", "#5d6b62", L("Mi cuenta", "My account"), L("Contraseña e idioma", "Password and language"))}
          {row("/settings#voice", P.voice, "#fff4d6", "#b07800", L("Voz de Loro", "Loro's voice"),
            s.voiceOn ? `${s.voiceGender === "male" ? L("Voz de hombre", "Man's voice") : L("Voz de mujer", "Woman's voice")} · ${countryName(s.country, s.lang)}` : L("Apagada", "Off"))}
          {ctx.isAdmin && row("/admin", P.admin, "#ffe4e4", "#b3261e", "Admin", L("Cuentas de Loro", "Loro accounts"))}
        </ul>
      </section>
      <section className="mo-group">
        <h2>{L("Ayuda", "Help")}</h2>
        <MoreActions lang={s.lang} />
      </section>
    </main>
  );
}
