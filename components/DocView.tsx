import { dict } from "@/lib/i18n";
import { amountDueCents, formatMoney, lateFeeCents, lineTotalCents } from "@/lib/money";
import { businessLines, docTitle, lateFeeTerms, monogram, paymentLines, shortDate } from "@/lib/document-text";
import type { Doc } from "@/lib/types";
import { displayPhone } from "@/lib/validate";

/** The document as the customer sees it: the same sheet, wording and order as the PDF (lib/pdf.ts). */
export function DocView({ doc, logoSrc, today }: { doc: Doc; logoSrc: string | null; today: string }) {
  const t = dict(doc.lang);
  const paid = doc.status === "paid";
  const late = doc.kind === "invoice" && !paid && doc.status !== "void" ? lateFeeCents(doc, today) : 0;
  const dueCents = late > 0 ? amountDueCents(doc, today) : doc.totalCents;
  const pay = paymentLines(doc);
  const terms = lateFeeTerms(doc);
  const b = doc.business;
  const c = doc.customer;
  const letters = monogram(b.name);
  const dueLabel = doc.kind === "invoice" && !paid ? t.amountDue : t.total;
  return (
    <article className="doc" data-testid="doc">
      <header className="doc-top">
        <div>
          <h2 className="doc-title">{docTitle(doc)}</h2>
          <div className="doc-num">
            <span>{t.number} {doc.number}</span>
            {paid && <span className="doc-tag good" data-testid="doc-status">{t.statusPaid}</span>}
            {doc.status === "void" && <span className="doc-tag bad" data-testid="doc-status">{t.statusVoid}</span>}
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logoSrc ? <img className="doc-logo" src={logoSrc} alt="" /> : letters && <div className="doc-mark" aria-hidden="true">{letters}</div>}
      </header>

      <div className="doc-parties">
        <div className="doc-party">
          <h4>{t.billFrom}</h4>
          <strong>{b.name}</strong>
          {b.ownerName && <div>{b.ownerName}</div>}
          {businessLines(doc).map((l) => <div key={l}>{l}</div>)}
        </div>
        <div className="doc-party">
          <h4>{t.billTo}</h4>
          <strong>{c.name}</strong>
          {c.company && <div className="ink">{c.company}</div>}
          {c.email && <div>{c.email}</div>}
          {c.phone && <div>{displayPhone(c.phone)}</div>}
          {doc.jobAddress && (
            <div className="doc-job" data-testid="doc-job-address">
              <h4>{t.jobAddress}</h4>
              <div className="ink">{doc.jobAddress}</div>
            </div>
          )}
        </div>
        <div className="doc-card">
          <h4>{paid ? t.statusPaid : dueLabel}</h4>
          <div className="doc-card-amount">{formatMoney(dueCents, doc.lang)}</div>
          <dl>
            <div><dt>{t.issued}</dt><dd>{shortDate(doc.issueDate, doc.lang)}</dd></div>
            <div><dt>{doc.kind === "invoice" ? t.due : t.validUntil}</dt><dd>{shortDate(doc.dueDate, doc.lang)}</dd></div>
          </dl>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>{t.description}</th>
            <th className="num">{t.quantity}</th>
            <th className="num hide-sm">{t.price}</th>
            <th className="num">{t.amount}</th>
          </tr>
        </thead>
        <tbody>
          {doc.items.map((i, n) => (
            <tr key={n}>
              <td>{i.detail ? <><strong>{i.description}</strong><div className="item-detail">{i.detail}</div></> : i.description}</td>
              <td className="num">{i.quantity}</td>
              <td className="num hide-sm">{formatMoney(i.unitPriceCents, doc.lang)}</td>
              <td className="num"><strong>{formatMoney(lineTotalCents(i), doc.lang)}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="doc-foot">
        <div className="doc-pay">
          {pay.length > 0 && (
            <div className="section">
              <h4>{t.howToPay}</h4>
              {pay.map((l) => <div key={l} style={{ whiteSpace: "pre-wrap" }}>{l}</div>)}
            </div>
          )}
        </div>
        <div className="totals">
          <div><span className="muted">{t.subtotal}</span><span>{formatMoney(doc.subtotalCents, doc.lang)}</span></div>
          {doc.taxCents > 0 && (
            <div><span className="muted">{t.tax} ({doc.taxRate}%{doc.state ? ` ${doc.state}` : ""})</span><span>{formatMoney(doc.taxCents, doc.lang)}</span></div>
          )}
          {late > 0 && (
            <>
              <div><strong>{t.total}</strong><strong>{formatMoney(doc.totalCents, doc.lang)}</strong></div>
              <div><span className="muted">{t.lateCharge}</span><span>{formatMoney(late, doc.lang)}</span></div>
            </>
          )}
          <div className="band"><span>{dueLabel}</span><span>{formatMoney(dueCents, doc.lang)}</span></div>
        </div>
      </div>

      {terms && (
        <div className="section">
          <h4>{t.lateCharge}</h4>
          <div>{terms}</div>
        </div>
      )}
      {doc.notes && (
        <div className="section">
          <h4>{t.notes.replace(/\s*\(.*\)$/, "")}</h4>
          <div style={{ whiteSpace: "pre-wrap" }}>{doc.notes}</div>
        </div>
      )}
      <p className="doc-thanks">{t.thankYou}</p>
    </article>
  );
}
