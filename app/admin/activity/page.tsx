import type { Metadata } from "next";
import Link from "next/link";
import { AdminNav } from "@/components/AdminNav";
import { Header } from "@/components/Header";
import { LocalTime } from "@/components/LocalTime";
import { accountChoices, activeCounts, activityFeed, documentsPerDay, funnel, isAccountId } from "@/lib/activity";
import { activityLabel, percent, platformLabel } from "@/lib/console-text";
import { rate } from "@/lib/quality";
import { adminPageCtx, headerUser } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Actividad" };

/**
 * What people do in Loro: who was active and from where, how far new businesses get (signed up →
 * setup → first document → sent → paid), documents per day and the latest events. All of it is read
 * from what the server already records (lib/activity.ts); an empty period shows zeros.
 */
export default async function AdminActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await adminPageCtx();
  const sp = await searchParams;
  const accountId = isAccountId(sp.account) ? sp.account : undefined;
  const days = sp.days === "30" ? 30 : sp.days === "all" ? null : 7;
  const now = new Date();
  const [settings, active, steps, perDay, feed, choices] = await Promise.all([
    getSettings(ctx.accountId), activeCounts(now, accountId), funnel(days, now), documentsPerDay(14, now, accountId),
    activityFeed({ accountId, limit: 100 }), accountChoices(),
  ]);
  const lang = settings.lang;
  const es = lang === "es";
  const L = (a: string, b: string) => (es ? a : b);
  const nf = new Intl.NumberFormat(es ? "es-US" : "en-US");
  const business = accountId ? choices.find((c) => c.id === accountId)?.name || L("(sin nombre)", "(no name)") : "";
  const href = (d: string) => `/admin/activity?days=${d}${accountId ? `&account=${accountId}` : ""}`;
  const docs14 = perDay.reduce((n, d) => n + d.invoices + d.estimates, 0);
  const tiles = [
    { id: "day", label: L("Activos en 24 horas", "Active in 24 hours"), value: active.day },
    { id: "week", label: L("Activos en 7 días", "Active in 7 days"), value: active.week },
    { id: "month", label: L("Activos en 30 días", "Active in 30 days"), value: active.month },
    { id: "docs", label: L("Documentos en 14 días", "Documents in 14 days"), value: docs14 },
  ];
  const FUNNEL: [string, string, number][] = [
    ["signed-up", L("Crearon su cuenta", "Signed up"), steps.signedUp],
    ["setup", L("Terminaron la configuración", "Finished setup"), steps.setupDone],
    ["first-doc", L("Hicieron su primer documento", "Made their first document"), steps.firstDocument],
    ["first-sent", L("Enviaron el primero", "Sent their first"), steps.firstSent],
    ["first-paid", L("Les pagaron el primero", "Got paid for their first"), steps.firstPaid],
  ];
  const maxDocs = Math.max(1, ...perDay.map((d) => d.invoices + d.estimates));
  const nothing = active.month === 0 && feed.length === 0;

  return (
    <main className="wrap wide">
      <Header lang={lang} user={headerUser(ctx)} />
      <h1>{L("Admin de Loro AI", "Loro AI admin")}</h1>
      <AdminNav lang={lang} current="activity" />

      <form method="get" action="/admin/activity" className="row" style={{ marginBottom: 14 }}>
        <label className="sr" htmlFor="account">{L("Negocio", "Business")}</label>
        <select id="account" name="account" defaultValue={accountId ?? ""} className="grow" style={{ maxWidth: 360 }}>
          <option value="">{L("Todos los negocios", "Every business")}</option>
          {choices.map((c) => <option key={c.id} value={c.id}>{c.name || L("(sin nombre)", "(no name)")}</option>)}
        </select>
        <input type="hidden" name="days" value={days === null ? "all" : String(days)} />
        <button className="btn small">{L("Ver", "Show")}</button>
        {accountId && <Link className="small" href={`/admin/accounts/${accountId}`}>{L(`Abrir la cuenta de ${business}`, `Open ${business}'s account`)}</Link>}
      </form>

      {nothing && <p className="note" data-testid="activity-empty">{L("Todavía no hay actividad registrada. Se empieza a contar desde que esta versión está en línea; nada de antes se inventa.", "No activity has been recorded yet. Counting starts when this version goes live; nothing earlier is made up.")}</p>}

      <section className="tiles" data-testid="activity-tiles">
        {tiles.map((x) => (
          <div key={x.id} className="tile" data-tile={x.id}>
            <span className="muted small">{x.label}</span>
            <span className="tile-value">{nf.format(x.value)}</span>
            <span className="muted small">{x.id === "docs" ? L("facturas y estimados", "invoices and estimates") : L("personas", "people")}</span>
          </div>
        ))}
      </section>
      <p className="muted small" style={{ marginTop: -6 }}>
        {L("Activo: abrió la app, entró, habló con Loro, le escribió por WhatsApp, mandó un mensaje a soporte o hizo un documento.", "Active: opened the app, signed in, talked to Loro, messaged it on WhatsApp, wrote to support or made a document.")}
      </p>

      <section className="card stack">
        <h2>{L("Por dónde entran", "Where they come in from")}</h2>
        <div className="tbl-scroll">
          <table className="tbl" data-testid="activity-platforms">
            <thead><tr><th>{L("Plataforma", "Platform")}</th><th className="num">24 h</th><th className="num">{L("7 días", "7 days")}</th><th className="num">{L("30 días", "30 days")}</th></tr></thead>
            <tbody>
              {active.byPlatform.map((p) => (
                <tr key={p.platform} data-platform={p.platform}><td>{platformLabel(p.platform, lang)}</td><td className="num">{p.day}</td><td className="num">{p.week}</td><td className="num">{p.month}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ margin: 0 }}>{L("Una persona que usa dos plataformas cuenta en las dos.", "Someone who uses two platforms counts in both.")}</p>
      </section>

      {!accountId && (
        <section className="card stack">
          <div className="row">
            <h2 className="grow" style={{ margin: 0 }}>{L("Hasta dónde llegan los negocios nuevos", "How far new businesses get")}</h2>
            <nav className="chips" aria-label={L("Periodo", "Period")}>
              <Link href={href("7")} className="chip" aria-pressed={days === 7}>{L("7 días", "7 days")}</Link>
              <Link href={href("30")} className="chip" aria-pressed={days === 30}>{L("30 días", "30 days")}</Link>
              <Link href={href("all")} className="chip" aria-pressed={days === null}>{L("Siempre", "All time")}</Link>
            </nav>
          </div>
          <ol className="funnel" data-testid="activity-funnel">
            {FUNNEL.map(([id, label, n]) => (
              <li key={id} data-step={id}>
                <div className="row"><span className="grow">{label}</span><strong className="amount">{nf.format(n)}</strong><span className="muted small funnel-pct">{id === "signed-up" ? "" : percent(rate(n, steps.signedUp))}</span></div>
                <div className="progress"><span style={{ width: `${steps.signedUp ? Math.min(100, (n / steps.signedUp) * 100) : 0}%` }} /></div>
              </li>
            ))}
          </ol>
          <p className="muted small" style={{ margin: 0 }}>
            {L("De los negocios que crearon su cuenta en el periodo, cuántos llegaron a cada paso (hasta hoy). El porcentaje es sobre los que crearon su cuenta.", "Of the businesses that signed up in the period, how many reached each step (to date). The percentage is of those that signed up.")}
          </p>
        </section>
      )}

      <section className="card stack">
        <h2>{L("Documentos por día", "Documents per day")}</h2>
        <div className="tbl-scroll">
          <table className="tbl" data-testid="activity-docs">
            <thead><tr><th>{L("Día (UTC)", "Day (UTC)")}</th><th className="num">{L("Facturas", "Invoices")}</th><th className="num">{L("Estimados", "Estimates")}</th><th style={{ width: "40%" }} /></tr></thead>
            <tbody>
              {[...perDay].reverse().map((d) => (
                <tr key={d.day}>
                  <td>{d.day}</td><td className="num">{d.invoices}</td><td className="num">{d.estimates}</td>
                  <td><div className="progress" style={{ margin: 0 }}><span style={{ width: `${((d.invoices + d.estimates) / maxDocs) * 100}%` }} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card stack">
        <h2>{accountId ? L(`Lo último de ${business}`, `Latest from ${business}`) : L("Lo último que pasó", "The latest")}</h2>
        {feed.length === 0 ? <p className="muted" style={{ margin: 0 }}>{L("Nada todavía.", "Nothing yet.")}</p> : (
          <div className="tbl-scroll">
            <table className="tbl" data-testid="activity-feed">
              <thead><tr><th>{L("Cuándo", "When")}</th><th>{L("Qué", "What")}</th><th>{L("Quién", "Who")}</th><th>{L("Desde", "From")}</th></tr></thead>
              <tbody>
                {feed.map((f, i) => (
                  <tr key={i} data-kind={f.kind}>
                    <td className="nowrap"><LocalTime iso={f.at} lang={lang} /></td>
                    <td>{activityLabel(f.kind, f.detail, f.document, lang)}</td>
                    <td>{f.person || "—"}{!accountId && <div className="muted small"><Link href={`/admin/activity?account=${f.accountId}`}>{f.business || L("(sin nombre)", "(no name)")}</Link></div>}</td>
                    <td>{platformLabel(f.platform, lang)}{f.appVersion ? ` · v${f.appVersion}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
