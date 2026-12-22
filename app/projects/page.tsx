import Link from "next/link";
import { Header } from "@/components/Header";
import { formatMoney } from "@/lib/money";
import { moneySummary, percentDone } from "@/lib/projects";
import { listProjects } from "@/lib/projects-store";
import { businessMonths } from "@/lib/costs-store";
import { todayIso } from "@/lib/money";
import { headerUser, pageCtx } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Every project: name, customer, how far along, and the money. */
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await pageCtx();
  const fresh = (await searchParams).new;
  // Estimates live here: waiting for the client's answer until they become a project (or an invoice).
  const estimates = await sql()`select d.id, d.number, d.status, d.total_cents, d.customer->>'name' as client, d.items->0->>'description' as what, d.created_at
    from documents d where d.account_id = ${ctx.accountId} and d.kind = 'estimate' and d.status in ('draft','sent','accepted')
      and not exists (select 1 from projects p where p.estimate_id = d.id)
      and not exists (select 1 from documents i where i.converted_from = d.id)
    order by d.created_at desc limit 30`;
  const today = todayIso();
  const since = `${today.slice(0, 4)}-01-01`;
  const [settings, projects, months] = await Promise.all([getSettings(ctx.accountId), listProjects(ctx.accountId), businessMonths(ctx.accountId, since)]);
  const thisMonth = months.find((m) => m.month === today.slice(0, 7)) ?? { month: today.slice(0, 7), receivedCents: 0, spentCents: 0 };
  const lang = settings.lang;
  const es = lang === "es";
  return (
    <main className="wrap mid">
      <Header lang={lang} user={headerUser(ctx)} />
      <div className="row" style={{ marginBottom: 12 }}>
        <h1 className="grow" style={{ margin: 0 }}>{es ? "Proyectos" : "Projects"}</h1>
        <Link className="btn primary" href="/projects/new">{es ? "Nuevo proyecto" : "New project"}</Link>
      </div>
      {projects.length > 0 && (
        <section className="tiles" data-testid="business-month">
          <div className="tile good"><span className="kpi-label">{es ? "Cobrado este mes" : "Received this month"}</span><span className="tile-value">{formatMoney(thisMonth.receivedCents, lang)}</span></div>
          <div className="tile"><span className="kpi-label">{es ? "Gastado este mes" : "Spent this month"}</span><span className="tile-value">{formatMoney(thisMonth.spentCents, lang)}</span></div>
          <div className={`tile ${thisMonth.receivedCents - thisMonth.spentCents < 0 ? "bad" : ""}`}><span className="kpi-label">{es ? "Neto este mes" : "Net this month"}</span><span className="tile-value">{formatMoney(thisMonth.receivedCents - thisMonth.spentCents, lang)}</span></div>
          <div className="tile"><span className="kpi-label">{es ? "Neto este año" : "Net this year"}</span><span className="tile-value">{formatMoney(months.reduce((a, m) => a + m.receivedCents - m.spentCents, 0), lang)}</span></div>
        </section>
      )}
      {estimates.length > 0 && (
        <section className="est-list" data-testid="estimate-list">
          <h2>{es ? "Estimados · esperando respuesta" : "Estimates · awaiting an answer"}</h2>
          <ul className="list">
            {estimates.map((e) => {
              const st = String(e.status);
              const label = st === "draft" ? (es ? "Borrador" : "Draft") : st === "accepted" ? (es ? "Aceptado" : "Accepted") : es ? "Esperando" : "Waiting";
              return (
                <li key={String(e.id)} className={fresh === String(e.id) ? "is-new" : undefined}>
                  <Link href={`/documents/${e.id}`}>
                    <span className="grow">
                      <strong>{String(e.client || "")}</strong>
                      <br />
                      <span className="muted small">{String(e.number)}{e.what ? ` · ${String(e.what).slice(0, 60)}` : ""}</span>
                      <br />
                      <span className={`pill ${st === "accepted" ? "" : "due"}`}>{fresh === String(e.id) ? (es ? "Revisar" : "Review") : label}</span>
                    </span>
                    <strong className="amount">{formatMoney(Number(e.total_cents), lang)}</strong>
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="muted small">{es ? "Cuando el cliente acepta un estimado, conviértelo en proyecto y Loro arma sus etapas de pago." : "When the client accepts an estimate, turn it into a project and Loro sets up its payment stages."}</p>
        </section>
      )}
      {projects.length > 0 && estimates.length > 0 && <h2 className="est-h">{es ? "Proyectos en curso" : "Projects in progress"}</h2>}
      {projects.length === 0 ? (
        <section className="card">
          <p style={{ marginTop: 0 }}>{es ? "Un proyecto es un trabajo grande que se cobra por hitos: el cliente paga a medida que avanzas y ve las fotos en su enlace." : "A project is a big job paid in milestones: the customer pays as you go and sees the photos on their link."}</p>
          <p className="muted small">{es ? "Empieza desde un estimado aceptado (botón «Crear proyecto» en el estimado) o desde cero." : "Start from an accepted estimate (the “Create project” button on it) or from scratch."}</p>
          <Link className="btn primary" href="/projects/new">{es ? "Crear el primero" : "Create the first one"}</Link>
        </section>
      ) : (
        <ul className="list" data-testid="project-list">
          {projects.map((p) => {
            const pct = percentDone(p.milestones, p.items);
            const m = moneySummary(p.milestones);
            return (
              <li key={p.id}>
                <Link href={`/projects/${p.id}`}>
                  <span className="grow">
                    <strong>{p.name}</strong>
                    <br />
                    <span className="muted small">{p.customer.name} · {formatMoney(p.totalCents, lang)} · {es ? "pagado" : "paid"} {formatMoney(m.paid, lang)}</span>
                    <span className="progress" style={{ margin: "6px 0 0", maxWidth: 240 }}><span style={{ width: `${pct}%` }} /></span>
                  </span>
                  <span className="pill">{pct}%</span>
                  {p.status !== "active" && <span className="badge grey">{p.status === "done" ? (es ? "Terminado" : "Done") : es ? "Cancelado" : "Cancelled"}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
