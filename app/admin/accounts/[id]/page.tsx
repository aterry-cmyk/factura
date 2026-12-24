import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminNav } from "@/components/AdminNav";
import { AccountBillingForm, ResetLinkButton } from "@/components/AdminTools";
import { Header } from "@/components/Header";
import { LocalTime } from "@/components/LocalTime";
import { activityFeed, peopleSeen } from "@/lib/activity";
import { getAccount } from "@/lib/admin";
import { formatMicros } from "@/lib/ai/prices";
import { activityLabel, platformLabel, resultLabel, seconds, taskLabel } from "@/lib/console-text";
import { monthRange, PLANS } from "@/lib/plans";
import { accountAi } from "@/lib/quality";
import { adminPageCtx, headerUser } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Cuenta" };

/**
 * One account: billing, its people (with password reset links, last seen and from where), what its
 * AI calls cost this month, its latest events and six months of use.
 */
export default async function AdminAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await adminPageCtx();
  const { id } = await params;
  const [settings, acct] = await Promise.all([getSettings(ctx.accountId), getAccount(id)]);
  if (!acct) notFound();
  const [seen, ai, feed] = await Promise.all([peopleSeen(acct.id), accountAi(acct.id, monthRange().start), activityFeed({ accountId: acct.id, limit: 40 })]);
  const lang = settings.lang;
  const es = lang === "es";
  const nf = new Intl.NumberFormat(es ? "es-US" : "en-US");
  const date = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(es ? "es-US" : "en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—";
  const month = (m: string) =>
    new Date(`${m}-01T00:00:00Z`).toLocaleDateString(es ? "es-US" : "en-US", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <main className="wrap wide">
      <Header lang={lang} user={headerUser(ctx)} />
      <p className="small" style={{ margin: "0 0 4px" }}><Link href="/admin">← {es ? "Todas las cuentas" : "All accounts"}</Link></p>
      <h1>{acct.name || acct.people[0]?.name || (es ? "(sin nombre)" : "(no name)")}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        {PLANS[acct.plan].name[lang]} · {es ? "desde" : "since"} {date(acct.createdAt)}
      </p>
      <AdminNav lang={lang} current="accounts" />

      <section className="card stack">
        <h2>{es ? "Plan y cobro" : "Plan and billing"}</h2>
        <AccountBillingForm lang={lang} id={acct.id} initial={acct} />
      </section>

      <section className="card stack">
        <h2>{es ? "Personas" : "People"}</h2>
        {acct.people.length === 0 ? (
          <p className="muted">{es ? "Nadie ha entrado a esta cuenta todavía." : "Nobody has signed in to this account yet."}</p>
        ) : (
          <ul className="list">
            {acct.people.map((p) => (
              <li key={p.id} className="person">
                <div className="grow" style={{ minWidth: 0 }}>
                  <strong>{p.name || p.email}</strong> {p.isAdmin && <span className="badge">Admin</span>}
                  <div className="muted small ellipsis">{p.email} · {es ? "última vez" : "last sign-in"} {date(p.lastLogin)}</div>
                  <div className="muted small" data-testid="person-seen">
                    {seen.get(p.id)
                      ? <>{es ? "Visto" : "Seen"} <LocalTime iso={seen.get(p.id)!.at} lang={lang} /> · {platformLabel(seen.get(p.id)!.platform, lang)}{seen.get(p.id)!.appVersion ? ` · v${seen.get(p.id)!.appVersion}` : ""}</>
                      : es ? "Sin actividad registrada todavía" : "No activity recorded yet"}
                  </div>
                </div>
                <ResetLinkButton lang={lang} userId={p.id} email={p.email} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card stack" data-testid="account-ai">
        <div className="row">
          <h2 className="grow" style={{ margin: 0 }}>{es ? "IA y costo este mes" : "AI and cost this month"}</h2>
          <Link className="small" href={`/admin/quality?days=30&account=${acct.id}#revisar`}>{es ? "Ver sus trabajos" : "See its jobs"}</Link>
        </div>
        <div className="tiles">
          <div className="tile"><span className="muted small">{es ? "Llamadas a la IA" : "AI calls"}</span><span className="tile-value">{nf.format(ai.calls)}</span><span className="muted small">{nf.format(ai.cost.inputTokens)} / {nf.format(ai.cost.outputTokens)} tokens</span></div>
          <div className="tile"><span className="muted small">{es ? "Costo de IA" : "AI cost"}</span><span className="tile-value" data-testid="account-ai-cost">{formatMicros(ai.cost.micros)}</span><span className="muted small">{es ? "tokens × precio de lista" : "tokens × list price"}</span></div>
          <div className="tile"><span className="muted small">{es ? "Voz y mensajes (estimado)" : "Voice and messages (estimate)"}</span><span className="tile-value">{formatMicros(ai.otherCost.total)}</span><span className="muted small">{es ? "a corregir con la factura del proveedor" : "to be corrected from the provider's bill"}</span></div>
          <div className="tile"><span className="muted small">{es ? "Total estimado" : "Estimated total"}</span><span className="tile-value">{formatMicros(ai.cost.micros + ai.otherCost.total)}</span><span className="muted small">{es ? `cuota: ${acct.monthlyFeeCents ? `$${(acct.monthlyFeeCents / 100).toFixed(2)}` : "—"}` : `fee: ${acct.monthlyFeeCents ? `$${(acct.monthlyFeeCents / 100).toFixed(2)}` : "—"}`}</span></div>
        </div>
        {ai.calls === 0 ? (
          <p className="muted" style={{ margin: 0 }}>{es ? "Sin llamadas a la IA registradas este mes." : "No AI calls recorded this month."}</p>
        ) : (
          <div className="grid2">
            <div className="tbl-scroll">
              <table className="tbl">
                <thead><tr><th>{es ? "Tarea" : "Task"}</th><th className="num">{es ? "Llamadas" : "Calls"}</th><th className="num">{es ? "Fallidas" : "Failed"}</th></tr></thead>
                <tbody>{ai.tasks.map((t) => <tr key={t.task}><td>{taskLabel(t.task, lang)}</td><td className="num">{t.calls}</td><td className="num">{t.failed}</td></tr>)}</tbody>
              </table>
            </div>
            <div className="tbl-scroll">
              <table className="tbl">
                <thead><tr><th>{es ? "Persona" : "Person"}</th><th className="num">{es ? "Llamadas" : "Calls"}</th><th className="num">{es ? "Costo" : "Cost"}</th></tr></thead>
                <tbody>{ai.people.map((p) => <tr key={p.userId ?? "none"}><td>{p.name || (es ? "(sin nombre)" : "(no name)")}</td><td className="num">{p.calls}</td><td className="num">{formatMicros(p.cost.micros)}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          {es
            ? `Estimados de este mes: voz ${formatMicros(ai.otherCost.voice)} (${nf.format(ai.other.voiceChars)} caracteres), dictado ${formatMicros(ai.otherCost.transcribe)} (${nf.format(Math.round(ai.other.transcribeSeconds / 60))} min), textos ${formatMicros(ai.otherCost.sms)} (${ai.other.sms}), WhatsApp a clientes ${formatMicros(ai.otherCost.whatsapp)} (${ai.other.whatsapp}), correos ${formatMicros(ai.otherCost.email)} (${ai.other.email}).`
            : `This month's estimates: voice ${formatMicros(ai.otherCost.voice)} (${nf.format(ai.other.voiceChars)} characters), dictation ${formatMicros(ai.otherCost.transcribe)} (${nf.format(Math.round(ai.other.transcribeSeconds / 60))} min), texts ${formatMicros(ai.otherCost.sms)} (${ai.other.sms}), WhatsApp to clients ${formatMicros(ai.otherCost.whatsapp)} (${ai.other.whatsapp}), emails ${formatMicros(ai.otherCost.email)} (${ai.other.email}).`}
        </p>
        {ai.recent.length > 0 && (
          <details>
            <summary>{es ? `Sus últimas ${ai.recent.length} llamadas a la IA` : `Its latest ${ai.recent.length} AI calls`}</summary>
            <div className="tbl-scroll" style={{ marginTop: 10 }}>
              <table className="tbl" data-testid="account-ai-calls">
                <thead><tr><th>{es ? "Cuándo" : "When"}</th><th>{es ? "Tarea" : "Task"}</th><th>{es ? "Resultado" : "Result"}</th><th>{es ? "Quién" : "Who"}</th><th>{es ? "Desde" : "From"}</th><th className="num">{es ? "Tardó" : "Took"}</th><th className="num">{es ? "Costo" : "Cost"}</th></tr></thead>
                <tbody>
                  {ai.recent.map((c) => (
                    <tr key={c.id}>
                      <td className="nowrap"><LocalTime iso={c.at} lang={lang} /></td><td>{taskLabel(c.task, lang)}</td>
                      <td>{resultLabel(c.result, lang)}{c.attempts > 1 ? ` · ${c.attempts} ${es ? "intentos" : "tries"}` : ""}</td>
                      <td>{c.person || "—"}</td><td>{platformLabel(c.surface, lang)}</td><td className="num">{seconds(c.ms)}</td><td className="num">{c.costMicros == null ? "—" : formatMicros(c.costMicros)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      <section className="card stack" data-testid="account-timeline">
        <div className="row">
          <h2 className="grow" style={{ margin: 0 }}>{es ? "Lo que ha hecho" : "What it has done"}</h2>
          <Link className="small" href={`/admin/activity?account=${acct.id}`}>{es ? "Ver más" : "See more"}</Link>
        </div>
        {feed.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>{es ? "Sin actividad registrada todavía." : "No activity recorded yet."}</p>
        ) : (
          <div className="tbl-scroll">
            <table className="tbl">
              <tbody>
                {feed.map((f, i) => (
                  <tr key={i}>
                    <td className="nowrap"><LocalTime iso={f.at} lang={lang} /></td>
                    <td>{activityLabel(f.kind, f.detail, f.document, lang)}</td>
                    <td>{f.person || "—"}</td>
                    <td>{platformLabel(f.platform, lang)}{f.appVersion ? ` · v${f.appVersion}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" style={{ padding: 0, overflowX: "auto" }}>
        <h2 style={{ padding: "18px 18px 0" }}>{es ? "Uso por mes" : "Use by month"}</h2>
        {acct.usage.length === 0 ? (
          <p className="muted" style={{ padding: "0 18px 18px" }}>{es ? "Sin uso todavía." : "No use yet."}</p>
        ) : (
          <table className="wl-table" data-testid="usage">
            <thead>
              <tr>
                <th>{es ? "Mes" : "Month"}</th>
                <th>{es ? "Documentos" : "Documents"}</th>
                <th>{es ? "Pedidos a la IA" : "AI requests"}</th>
                <th>{es ? "Tokens (entrada / salida)" : "Tokens (in / out)"}</th>
                <th>{es ? "Voz (caracteres)" : "Voice (characters)"}</th>
                <th>Email / SMS</th>
              </tr>
            </thead>
            <tbody>
              {acct.usage.map((u) => (
                <tr key={u.month}>
                  <td className="nowrap">{month(u.month)}</td>
                  <td className="amount">{nf.format(u.documents)}</td>
                  <td className="amount">{nf.format(u.ai)}</td>
                  <td className="amount nowrap">{nf.format(u.inputTokens)} / {nf.format(u.outputTokens)}</td>
                  <td className="amount">{nf.format(u.voiceChars)}</td>
                  <td className="amount">{u.email} / {u.sms}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
