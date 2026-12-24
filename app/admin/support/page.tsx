import type { Metadata } from "next";
import Link from "next/link";
import { AdminNav } from "@/components/AdminNav";
import { TicketAnswer } from "@/components/AdminSupport";
import { Header } from "@/components/Header";
import { LocalTime } from "@/components/LocalTime";
import { platformLabel } from "@/lib/console-text";
import { adminPageCtx, headerUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { listTickets, TICKET_STATUSES, ticketCounts, topicLabel, type TicketStatus } from "@/lib/support";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Soporte" };

/** Every message people sent the Loro team from Más → Soporte, with an answer box. Platform admins only. */
export default async function AdminSupportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await adminPageCtx();
  const raw = (await searchParams).status;
  const status = (TICKET_STATUSES as string[]).includes(String(raw)) ? (raw as TicketStatus) : undefined;
  const [settings, tickets, counts] = await Promise.all([getSettings(ctx.accountId), listTickets({ status }), ticketCounts()]);
  const lang = settings.lang;
  const es = lang === "es";
  const STATUS: Record<TicketStatus, [string, string]> = { open: ["Abiertos", "Open"], answered: ["Respondidos", "Answered"], closed: ["Cerrados", "Closed"] };
  const ONE: Record<TicketStatus, [string, string]> = { open: ["Abierto", "Open"], answered: ["Respondido", "Answered"], closed: ["Cerrado", "Closed"] };
  const total = counts.open + counts.answered + counts.closed;

  return (
    <main className="wrap wide">
      <Header lang={lang} user={headerUser(ctx)} />
      <h1>{es ? "Admin de Loro AI" : "Loro AI admin"}</h1>
      <AdminNav lang={lang} current="support" />
      <p className="muted" style={{ marginTop: 0 }}>
        {es ? `${counts.open} por responder. Al responder, la persona recibe un aviso en su teléfono (y un correo si tiene) y ve la respuesta en Más → Soporte.`
          : `${counts.open} to answer. When you answer, the person gets a notification on their phone (and an email if they have one) and sees it in More → Support.`}
      </p>
      <nav className="chips" aria-label={es ? "Estado" : "Status"} style={{ marginBottom: 14 }}>
        <Link href="/admin/support" className="chip" aria-pressed={!status}>{es ? "Todos" : "All"} · {total}</Link>
        {TICKET_STATUSES.map((s) => (
          <Link key={s} href={`/admin/support?status=${s}`} className="chip" aria-pressed={status === s}>{STATUS[s][es ? 0 : 1]} · {counts[s]}</Link>
        ))}
      </nav>

      {tickets.length === 0 ? (
        <section className="card"><p className="muted" style={{ margin: 0 }}>{total === 0 ? (es ? "Nadie ha escrito a soporte todavía." : "Nobody has written to support yet.") : es ? "No hay mensajes con ese estado." : "No messages with that status."}</p></section>
      ) : (
        <div data-testid="admin-tickets">
          {tickets.map((t) => (
            <article key={t.id} className="card stack tk-admin" data-ticket={t.number} data-status={t.status}>
              <div className="row">
                <strong className="grow">{t.number} · {topicLabel(t.topic, lang)}</strong>
                <span className="muted small"><LocalTime iso={t.createdAt} lang={lang} /></span>
                <span className={`badge ${t.status === "open" ? "warn" : t.status === "closed" ? "grey" : ""}`}>{ONE[t.status][es ? 0 : 1]}</span>
              </div>
              <div>
                <strong>{t.person || (es ? "(sin nombre)" : "(no name)")}</strong> · <Link href={`/admin/accounts/${t.accountId}`}>{t.business || (es ? "(negocio sin nombre)" : "(unnamed business)")}</Link>
                <div className="muted small">
                  {[platformLabel(t.platform, lang), t.appVersion && `v${t.appVersion}`, t.screen && `${es ? "en" : "on"} ${t.screen}`, t.device].filter(Boolean).join(" · ")}
                </div>
                <div className="small">
                  {t.phone && <a href={`tel:${t.phone}`}>{t.phone}</a>}{t.phone && t.email ? " · " : ""}{t.email && <a href={`mailto:${t.email}`}>{t.email}</a>}
                </div>
              </div>
              <p className="tk-msg" data-testid="ticket-message">{t.message}</p>
              {t.reply && (
                <div className="tk-reply">
                  <span className="field-label">{es ? "Respuesta del equipo" : "The team's answer"}{t.answeredAt && <> · <LocalTime iso={t.answeredAt} lang={lang} /></>}</span>
                  <p>{t.reply}</p>
                </div>
              )}
              <TicketAnswer lang={lang} id={t.id} status={t.status} hasReply={Boolean(t.reply)} />
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
