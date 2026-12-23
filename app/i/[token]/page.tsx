import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocView } from "@/components/DocView";
import { dict } from "@/lib/i18n";
import { CustomerBox } from "@/components/CustomerBox";
import { SeenBeacon } from "@/components/SeenBeacon";
import { PayOptions } from "@/components/PayOptions";
import { payOptions } from "@/lib/pay-options";
import { amountDueCents, bpsText, formatMoney, paymentOptions, todayIso } from "@/lib/money";
import { MIN_ONLINE_CENTS, stripeConfigured } from "@/lib/payments";
import { getByToken, getSettings, methodFeesOf, milestoneForInvoice } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** The customer's page: the document and a PDF download. No sign-in; the link is the key. */
export default async function PublicDoc({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ pago?: string }> }) {
  const { token } = await params;
  const { pago } = await searchParams;
  const doc = await getByToken(token);
  if (!doc) notFound();
  const settings = await getSettings(doc.accountId);
  const t = dict(doc.lang);
  const today = todayIso();
  const due = amountDueCents(doc, today);
  const canPay = doc.kind === "invoice" && doc.status === "sent" && stripeConfigured() && settings.stripeReady && due >= MIN_ONLINE_CENTS;
  const es = doc.lang === "es";
  const milestone = doc.kind === "invoice" ? await milestoneForInvoice(doc.id) : null;
  // The deposit / next-payment card: what this payment is, who it's for, when it's due.
  const payment = doc.kind === "invoice" && doc.status === "sent" ? {
    title: milestone ? (milestone.position === 0 ? (es ? "Anticipo" : "Deposit") : es ? `Pago ${milestone.position + 1} de ${milestone.count}: ${milestone.milestoneName}` : `Payment ${milestone.position + 1} of ${milestone.count}: ${milestone.milestoneName}`) : es ? `Factura ${doc.number}` : `Invoice ${doc.number}`,
    project: milestone?.projectName ?? "",
    dueDate: new Intl.DateTimeFormat(es ? "es-US" : "en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${doc.dueDate}T00:00:00Z`)),
  } : null;
  // Each method's fee comes from the owner's settings; ACH only when their Stripe account takes it.
  const methods = canPay ? paymentOptions(due, methodFeesOf(settings), settings.stripeAchEnabled).map((o) => ({
    method: o.method,
    label: o.method === "ach" ? (es ? "Cuenta bancaria (ACH)" : "Bank account (ACH)") : es ? "Tarjeta de crédito o débito" : "Credit or debit card",
    feeText: o.feeCents > 0
      ? `${bpsText(o.method === "ach" ? settings.achFeeBps : settings.cardFeeBps)}${o.method === "ach" && settings.achFeeCapCents > 0 ? ` · ${es ? "máx." : "max"} ${formatMoney(settings.achFeeCapCents, doc.lang)}` : ""} · +${formatMoney(o.feeCents, doc.lang)}`
      : es ? "Sin comisión" : "No fee",
    totalText: formatMoney(o.totalCents, doc.lang),
  })) : [];
  return (
    <main className="wrap">
      <SeenBeacon token={token} />
      <div className="row" style={{ justifyContent: "flex-end", marginBottom: 12 }}>
        <a className="btn" href={`/i/${token}/pdf`}>{t.downloadPdf}</a>
      </div>
      <CustomerBox
        lang={doc.lang} token={token} kind={doc.kind} status={doc.status} canPay={canPay} amountText={formatMoney(due, doc.lang)}
        paidAt={doc.paidAt} acceptedAt={doc.acceptedAt} acceptedBy={doc.acceptedBy} payResult={pago ?? null} businessName={doc.business.name}
        customerName={doc.customer.name} payment={payment} methods={methods}
        paidMethod={doc.paidVia === "online" ? doc.payMethod : null} paidFeeText={doc.payMethodFeeCents > 0 ? formatMoney(doc.payMethodFeeCents, doc.lang) : ""}
      />
      {doc.kind === "invoice" && doc.status === "sent" && (
        <PayOptions options={payOptions(doc, due)} es={es} title={t.howToPay} online={canPay} />
      )}
      <DocView doc={doc} logoSrc={settings.hasLogo ? `/i/${token}/logo` : null} today={today} />
      <p className="made-with">{doc.lang === "es" ? "Hecha con" : "Made with"} <img src="/brand/loro-icon.svg" alt="" width={18} height={18} /> Loro AI</p>
    </main>
  );
}
