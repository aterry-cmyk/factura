import type { Metadata } from "next";
import Link from "next/link";
import { AdminNav } from "@/components/AdminNav";
import { Header } from "@/components/Header";
import { LocalTime } from "@/components/LocalTime";
import { ReviewButtons } from "@/components/ReviewButtons";
import { isAccountId } from "@/lib/activity";
import { formatMicros } from "@/lib/ai/prices";
import { percent, platformLabel, seconds, taskLabel } from "@/lib/console-text";
import { formatMoney } from "@/lib/money";
import { costPerAccount, costPerDay, qualitySummary, rate, reviewList, type LineDiff, type ReviewFilter } from "@/lib/quality";
import { adminPageCtx, headerUser } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Calidad de IA" };

const FILTERS: ReviewFilter[] = ["all", "unreviewed", "edited", "bad"];

/**
 * How well Loro writes: how often the contractor keeps what Loro wrote, how often the model gets it
 * right on the first try, how long it takes and what it costs, and a list of real jobs for an admin
 * to read and mark. Every number comes from recorded rows (lib/quality.ts); none is estimated here.
 */
export default async function AdminQualityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await adminPageCtx();
  const sp = await searchParams;
  const days = sp.days === "30" ? 30 : 7;
  const filter = FILTERS.includes(sp.filter as ReviewFilter) ? (sp.filter as ReviewFilter) : "all";
  const accountId = isAccountId(sp.account) ? sp.account : undefined;
  const [settings, s, list, perDay, perAccount] = await Promise.all([
    getSettings(ctx.accountId), qualitySummary(days), reviewList({ days, filter, accountId, limit: 40 }), costPerDay(days), costPerAccount(days),
  ]);
  const lang = settings.lang;
  const es = lang === "es";
  const L = (a: string, b: string) => (es ? a : b);
  const nf = new Intl.NumberFormat(es ? "es-US" : "en-US");
  const e = s.edits;
  const reviewed = s.reviews.good + s.reviews.bad;
  const noData = s.tasks.length === 0;
  const href = (o: { days?: number; filter?: ReviewFilter }) => {
    const q = new URLSearchParams();
    q.set("days", String(o.days ?? days));
    if ((o.filter ?? filter) !== "all") q.set("filter", o.filter ?? filter);
    if (accountId) q.set("account", accountId);
    return `/admin/quality?${q}`;
  };
  const of = (part: number, whole: number, what: string) => (whole > 0 ? `${nf.format(part)} ${L("de", "of")} ${nf.format(whole)} ${what}` : L("sin datos todavía", "no data yet"));
  const tiles = [
    { id: "kept", label: L("Líneas guardadas tal cual", "Lines kept as written"), value: percent(rate(e.exact, e.lines)), sub: of(e.exact, e.lines, L("líneas", "lines")) },
    { id: "unchanged", label: L("Borradores sin ningún cambio", "Drafts saved unchanged"), value: percent(rate(e.unchanged, e.drafts)), sub: of(e.unchanged, e.drafts, L("borradores", "drafts")) },
    { id: "good", label: L("Leídos a mano y marcados «bien»", "Read by hand and marked good"), value: percent(rate(s.reviews.good, reviewed)), sub: of(s.reviews.good, reviewed, L("revisados", "reviewed")) },
    { id: "jobs", label: L("Trabajos que Loro escribió", "Jobs Loro wrote"), value: nf.format(s.jobsWritten), sub: s.jobsWritten ? `${nf.format(s.saved.saved)} ${L("guardados como documento", "saved as a document")}` : L("sin datos todavía", "no data yet") },
    { id: "first", label: L("A la primera", "Right on the first try"), value: percent(s.firstTryRate), sub: L("la respuesta pasó las revisiones sin repetir", "the answer passed the checks without a retry") },
    { id: "failed", label: L("«No te entendí»", "\"I didn't understand\""), value: percent(s.failureRate), sub: L("no pasó las revisiones ni al segundo intento", "didn't pass the checks even on the second try") },
    { id: "say", label: L("Su frase hablada, descartada", "His spoken line, thrown away"), value: percent(rate(s.say.dropped, s.say.written)), sub: of(s.say.dropped, s.say.written, L("frases", "lines")) },
    { id: "cost", label: L("Costo por trabajo", "Cost per job"), value: s.costPerJobMicros == null ? "—" : formatMicros(s.costPerJobMicros), sub: `${formatMicros(s.cost.micros)} ${L(`de IA en ${days} días`, `of AI in ${days} days`)}` },
  ];
  const mark = (l: LineDiff): { text: string; cls: string }[] => {
    if (!l.drafted) return [{ text: L("Agregada por él", "Added by him"), cls: "warn" }];
    if (!l.saved) return [{ text: L("Quitada", "Removed"), cls: "bad" }];
    const m = [l.wording && { text: L("Texto cambiado", "Wording changed"), cls: "warn" }, l.price && { text: L("Precio cambiado", "Price changed"), cls: "bad" }, l.quantity && { text: L("Cantidad cambiada", "Quantity changed"), cls: "bad" }].filter(Boolean) as { text: string; cls: string }[];
    return m.length ? m : [{ text: L("Igual", "Same"), cls: "" }];
  };
  const lineText = (x: { description: string; detail?: string; quantity: number; unitPriceCents: number; source?: string } | null) =>
    x ? (
      <>
        <strong>{x.description}</strong>
        {x.detail && <div className="muted small">{x.detail}</div>}
        <div className="small">{x.quantity} × {formatMoney(x.unitPriceCents, lang)}{x.source === "suggested" ? ` · ${L("precio sugerido", "suggested price")}` : ""}</div>
      </>
    ) : <span className="muted">—</span>;
  const FILTER_LABEL: Record<ReviewFilter, string> = { all: L("Todos", "All"), unreviewed: L("Sin revisar", "Not reviewed"), edited: L("Con cambios", "With changes"), bad: L("Marcados mal", "Marked bad") };
  const daysWithCalls = perDay.filter((d) => d.calls > 0);

  return (
    <main className="wrap wide">
      <Header lang={lang} user={headerUser(ctx)} />
      <h1>{L("Admin de Loro AI", "Loro AI admin")}</h1>
      <AdminNav lang={lang} current="quality" />
      <nav className="chips" aria-label={L("Periodo", "Period")} style={{ marginBottom: 12 }}>
        <Link href={href({ days: 7 })} className="chip" aria-pressed={days === 7}>{L("7 días", "7 days")}</Link>
        <Link href={href({ days: 30 })} className="chip" aria-pressed={days === 30}>{L("30 días", "30 days")}</Link>
      </nav>
      <p data-testid="quality-measure" style={{ marginTop: 0 }}>
        {L(
          "La calidad de Loro se mide con dos cosas: cuánto de lo que Loro escribió se guardó tal cual (las ediciones) y cuántos de los trabajos que una persona leyó quedaron marcados «bien».",
          "Loro's quality is measured by two things: how much of what Loro wrote was kept as written (the edits), and how many of the jobs a person read were marked good.",
        )}
      </p>
      {noData && <p className="note" data-testid="quality-empty">{L("Todavía no hay datos en este periodo. Se empieza a medir desde que esta versión está en línea; nada de antes se inventa.", "There is no data for this period yet. Measuring starts when this version goes live; nothing earlier is made up.")}</p>}

      <section className="tiles" data-testid="quality-tiles">
        {tiles.map((x) => (
          <div key={x.id} className="tile" data-tile={x.id}>
            <span className="muted small">{x.label}</span>
            <span className="tile-value">{x.value}</span>
            <span className="muted small">{x.sub}</span>
          </div>
        ))}
      </section>

      <section className="card stack">
        <h2>{L("Ediciones: lo que Loro escribió contra lo que se guardó", "Edits: what Loro wrote against what was saved")}</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {L("Un borrador se reconoce como guardado cuando el mismo negocio guarda un documento con las mismas palabras que dictó. Se compara con el documento como está ahora, así que cuentan también los cambios hechos después de guardarlo.", "A draft counts as saved when the same business saves a document with the same words it dictated. It is compared with the document as it stands now, so changes made after saving count too.")}
        </p>
        <div className="tbl-scroll">
          <table className="tbl" data-testid="quality-edits">
            <tbody>
              <tr><td>{L("Borradores escritos", "Drafts written")}</td><td className="num">{nf.format(s.saved.written)}</td></tr>
              <tr><td>{L("Guardados como documento", "Saved as a document")}</td><td className="num">{nf.format(s.saved.saved)} · {percent(rate(s.saved.saved, s.saved.written))}</td></tr>
              <tr><td>{L("…de esos, cancelados después", "…of those, cancelled afterwards")}</td><td className="num">{nf.format(e.cancelled)}</td></tr>
              <tr><td>{L("…guardados sin ningún cambio", "…saved with no change at all")}</td><td className="num">{nf.format(e.unchanged)} {L("de", "of")} {nf.format(e.drafts)}</td></tr>
              <tr><td>{L("Líneas que Loro escribió", "Lines Loro wrote")}</td><td className="num">{nf.format(e.lines)}</td></tr>
              <tr><td>{L("Guardadas tal cual", "Kept as written")}</td><td className="num">{nf.format(e.exact)} · {percent(rate(e.exact, e.lines))}</td></tr>
              <tr><td>{L("Con el texto cambiado", "Wording changed")}</td><td className="num">{nf.format(e.wording)}</td></tr>
              <tr><td>{L("Con el precio cambiado", "Price changed")}</td><td className="num">{nf.format(e.price)}</td></tr>
              <tr><td>{L("Con la cantidad cambiada", "Quantity changed")}</td><td className="num">{nf.format(e.quantity)}</td></tr>
              <tr><td>{L("Quitadas por él", "Removed by him")}</td><td className="num">{nf.format(e.removed)}</td></tr>
              <tr><td>{L("Líneas que él agregó", "Lines he added")}</td><td className="num">{nf.format(e.added)}</td></tr>
              <tr><td>{L("Precios sugeridos: aceptados / cambiados / quitados", "Suggested prices: accepted / changed / removed")}</td><td className="num" data-testid="quality-suggested">{e.suggested.accepted} / {e.suggested.changed} / {e.suggested.removed}</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card stack">
        <h2>{L("Cada tarea de IA", "Each AI task")}</h2>
        {noData ? <p className="muted" style={{ margin: 0 }}>{L("Sin llamadas todavía.", "No calls yet.")}</p> : (
          <div className="tbl-scroll">
            <table className="tbl" data-testid="quality-tasks">
              <thead><tr>
                <th>{L("Tarea", "Task")}</th><th className="num">{L("Llamadas", "Calls")}</th><th className="num">{L("A la primera", "First try")}</th>
                <th className="num">{L("No entendió", "Failed")}</th><th className="num">{L("No era trabajo", "Not a job")}</th><th className="num">{L("Falló proveedor", "Provider failed")}</th>
                <th className="num">{L("Mediana · p90", "Median · p90")}</th><th className="num">{L("Costo", "Cost")}</th>
              </tr></thead>
              <tbody>
                {s.tasks.map((t) => (
                  <tr key={t.task} data-task={t.task}>
                    <td>{taskLabel(t.task, lang)}{t.unused > 0 && <div className="muted small">{t.unused} {L("empezadas por adelantado y no usadas", "started early and not used")}</div>}</td>
                    <td className="num">{nf.format(t.calls)}</td>
                    <td className="num">{percent(rate(t.firstTry, t.answered + t.failed))}</td>
                    <td className="num">{t.failed}</td>
                    <td className="num">{t.notAJob + t.cannot}</td>
                    <td className="num">{t.errors}</td>
                    <td className="num">{seconds(t.medianMs)} · {seconds(t.p90Ms)}</td>
                    <td className="num">{formatMicros(t.cost.micros)}<div className="muted small">{nf.format(t.cost.inputTokens)} / {nf.format(t.cost.outputTokens)} tokens</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {s.cost.unpricedTokens > 0 && (
          <p className="note warn small">{L(`${nf.format(s.cost.unpricedTokens)} tokens son de un modelo sin precio en lib/ai/prices.ts (${s.cost.unpricedModels.join(", ")}): no están sumados al costo.`, `${nf.format(s.cost.unpricedTokens)} tokens are from a model with no price in lib/ai/prices.ts (${s.cost.unpricedModels.join(", ")}): they are not in the cost.`)}</p>
        )}
      </section>

      <section className="card stack">
        <h2>{L("Costo de la IA", "AI cost")}</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {L("Tokens × el precio de lista de cada modelo. La voz y los mensajes no están aquí: se estiman en la página de cada cuenta.", "Tokens × each model's list price. Voice and messages aren't here: they are estimated on each account's page.")}
        </p>
        <div className="grid2">
          <div className="tbl-scroll">
            <table className="tbl" data-testid="quality-cost-days">
              <thead><tr><th>{L("Día (UTC)", "Day (UTC)")}</th><th className="num">{L("Llamadas", "Calls")}</th><th className="num">{L("Costo", "Cost")}</th></tr></thead>
              <tbody>
                {daysWithCalls.length === 0 ? <tr><td colSpan={3} className="muted">{L("Sin llamadas en este periodo.", "No calls in this period.")}</td></tr>
                  : daysWithCalls.map((d) => <tr key={d.day}><td>{d.day}</td><td className="num">{nf.format(d.calls)}</td><td className="num">{formatMicros(d.cost.micros)}</td></tr>)}
              </tbody>
            </table>
          </div>
          <div className="tbl-scroll">
            <table className="tbl" data-testid="quality-cost-accounts">
              <thead><tr><th>{L("Negocio", "Business")}</th><th className="num">{L("Llamadas", "Calls")}</th><th className="num">{L("Costo", "Cost")}</th></tr></thead>
              <tbody>
                {perAccount.length === 0 ? <tr><td colSpan={3} className="muted">{L("Sin llamadas en este periodo.", "No calls in this period.")}</td></tr>
                  : perAccount.map((a) => <tr key={a.accountId}><td><Link href={`/admin/accounts/${a.accountId}`}>{a.business || L("(sin nombre)", "(no name)")}</Link></td><td className="num">{nf.format(a.calls)}</td><td className="num">{formatMicros(a.cost.micros)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <h2 className="list-title" id="revisar">{L("Revisar a mano", "Review by hand")}</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        {L("Lo que dijo, lo que Loro escribió y lo que se guardó. Márcalo «bien» o «mal»: ese porcentaje es la calificación de arriba.", "What he said, what Loro wrote, and what was saved. Mark it good or bad: that share is the score above.")}
        {accountId && <> <Link href={`/admin/quality?days=${days}`}>{L("Ver todos los negocios", "See every business")}</Link></>}
      </p>
      <nav className="chips" aria-label={L("Filtro", "Filter")} style={{ marginBottom: 14 }}>
        {FILTERS.map((f) => <Link key={f} href={`${href({ filter: f })}#revisar`} className="chip" aria-pressed={filter === f}>{FILTER_LABEL[f]}</Link>)}
      </nav>
      {list.length === 0 ? (
        <section className="card"><p className="muted" style={{ margin: 0 }} data-testid="review-empty">{L("No hay trabajos que mostrar aquí.", "There are no jobs to show here.")}</p></section>
      ) : (
        <div data-testid="review-list">
          {list.map((r) => (
            <article key={r.id} className="card stack rv" data-review={r.id}>
              <div className="row">
                <strong className="grow">
                  <Link href={`/admin/accounts/${r.accountId}`}>{r.business || L("(sin nombre)", "(no name)")}</Link>{r.person ? ` · ${r.person}` : ""}
                </strong>
                <span className="badge grey">{platformLabel(r.surface, lang)}</span>
                <span className="muted small"><LocalTime iso={r.at} lang={lang} /></span>
              </div>
              <div className="muted small">
                {taskLabel(r.task, lang)} · {r.attempts === 1 ? L("a la primera", "first try") : L(`${r.attempts} intentos`, `${r.attempts} tries`)} · {seconds(r.ms)}{r.costMicros != null ? ` · ${formatMicros(r.costMicros)}` : ""}
                {r.kind && ` · ${r.kind === "estimate" ? L("estimado", "estimate") : L("factura", "invoice")}`}{r.customerName && ` ${L("para", "for")} ${r.customerName}`}
              </div>
              <div>
                <span className="field-label">{r.task === "revise" ? L("El cambio que pidió", "The change he asked for") : L("Lo que dijo", "What he said")}</span>
                <p className="rv-said" data-testid="review-said">{r.transcript || "—"}</p>
              </div>
              {r.say && <div><span className="field-label">{L("Lo que Loro dijo en voz alta", "What Loro said out loud")}</span><p className="rv-said">{r.say}</p></div>}
              <div className="tbl-scroll">
                <table className="tbl rv-lines">
                  <thead><tr><th>{L("Loro escribió", "Loro wrote")}</th><th>{r.document ? L("Se guardó", "Was saved") : L("No se guardó", "Not saved")}</th><th /></tr></thead>
                  <tbody>
                    {(r.diff ? r.diff.lines : r.drafted.map((d): LineDiff => ({ drafted: d, saved: null, wording: false, price: false, quantity: false }))).map((l, i) => (
                      <tr key={i}>
                        <td data-label={L("Loro escribió", "Loro wrote")}>{lineText(l.drafted)}</td>
                        <td data-label={r.document ? L("Se guardó", "Was saved") : L("No se guardó", "Not saved")}>{r.diff ? lineText(l.saved) : <span className="muted">—</span>}</td>
                        <td>{r.diff && mark(l).map((m) => <span key={m.text} className={`badge ${m.cls}`} style={{ marginRight: 4 }}>{m.text}</span>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="muted small">
                {r.document
                  ? r.document.status === "void"
                    ? L(`Se guardó como ${r.document.number} y después lo canceló.`, `Saved as ${r.document.number}, then cancelled.`)
                    : r.diff?.unchanged ? L(`Guardado como ${r.document.number}, sin ningún cambio.`, `Saved as ${r.document.number}, unchanged.`) : L(`Guardado como ${r.document.number}, con cambios.`, `Saved as ${r.document.number}, with changes.`)
                  : L("Todavía no se guardó como documento (o lo guardó con otras palabras).", "Not saved as a document yet (or saved with different words).")}
                {r.review && <> · {L("Revisado por", "Reviewed by")} {r.review.by || "admin"}</>}
              </div>
              <ReviewButtons lang={lang} id={r.id} verdict={r.review?.verdict ?? null} note={r.review?.note ?? ""} />
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
