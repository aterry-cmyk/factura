import { notFound } from "next/navigation";
import { DocActions } from "@/components/DocActions";
import { DocView } from "@/components/DocView";
import { Header } from "@/components/Header";
import { appBase, clientAgreedToWhatsApp, waTemplate } from "@/lib/deliver";
import { whatsappConfigured } from "@/lib/whatsapp/telnyx";
import { shareText, waMeLink } from "@/lib/whatsapp/text";
import { shareParts } from "@/lib/whatsapp/flow";
import { eventDetail, eventLabel } from "@/lib/doc-events";
import { publicUrl } from "@/lib/document-text";
import { dict, statusLabel } from "@/lib/i18n";
import { formatMoney, todayIso } from "@/lib/money";
import { emailConfigured, smsConfigured } from "@/lib/send";
import { isDemo } from "@/lib/demo";
import { getDocument, getSettings, listEvents } from "@/lib/store";
import { projectForEstimate } from "@/lib/projects-store";
import { followUpState } from "@/lib/reminders";
import Link from "next/link";
import { headers } from "next/headers";
import { headerUser, pageCtx } from "@/lib/session";
import { mapsUrl } from "@/lib/validate";

export const dynamic = "force-dynamic";

export default async function DocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edited?: string }> }) {
  const { id } = await params;
  const { edited } = await searchParams;
  const ctx = await pageCtx();
  const [doc, settings] = await Promise.all([getDocument(ctx.accountId, id), getSettings(ctx.accountId)]);
  if (!doc) notFound();
  const t = dict(settings.lang);
  const events = await listEvents(doc.id);
  const projectId = doc.kind === "estimate" && doc.status === "accepted" ? await projectForEstimate(ctx.accountId, doc.id) : null;
  const h = await headers();
  const host = h.get("host");
  const base = appBase(host ? `${h.get("x-forwarded-proto") ?? "http"}://${host}` : undefined);
  const es = settings.lang === "es";

  return (
    <main className="wrap mid">
      <Header lang={settings.lang} user={headerUser(ctx)} />
      <div className="row" style={{ marginBottom: 12 }}>
        <h1 className="grow" style={{ margin: 0 }}>
          {doc.kind === "invoice" ? t.invoice : t.estimate} {doc.number}
        </h1>
        <span className="badge" data-testid="status">{statusLabel(t, doc.status)}</span>
      </div>
      {doc.status !== "draft" && doc.status !== "void" && (
        <p className={`seen-line${doc.viewedAt ? " on" : ""}`} data-testid="seen-line">
          {doc.viewedAt
            ? es
              ? `👀 ${doc.customer.name || "El cliente"} la abrió ${doc.viewCount === 1 ? "1 vez" : `${doc.viewCount} veces`} · última vez ${new Date(doc.lastViewedAt ?? doc.viewedAt).toLocaleString("es-US", { dateStyle: "medium", timeStyle: "short" })}`
              : `👀 ${doc.customer.name || "The client"} opened it ${doc.viewCount === 1 ? "once" : `${doc.viewCount} times`} · last ${new Date(doc.lastViewedAt ?? doc.viewedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}`
            : es
              ? `${doc.customer.name || "El cliente"} todavía no la ha abierto. Te aviso cuando la abra.`
              : `${doc.customer.name || "The client"} hasn't opened it yet. I'll tell you when they do.`}
        </p>
      )}
      {doc.jobAddress ? (
        <p className="job-line" data-testid="job-address-line">
          <span className="muted">{t.jobAddress}:</span>{" "}
          <a href={mapsUrl(doc.jobAddress)} target="_blank" rel="noopener noreferrer" title={t.openMap}>{doc.jobAddress}</a>
        </p>
      ) : doc.status === "draft" || doc.status === "sent" ? (
        // The edit screen already has the field: this only takes him there.
        <p className="job-line"><a href={`/?edit=${doc.id}`} data-testid="add-job-address">{t.jobAddressAdd}</a></p>
      ) : null}
      <DocActions
        doc={{ id: doc.id, kind: doc.kind, status: doc.status, customer: doc.customer, publicToken: doc.publicToken }}
        lang={settings.lang}
        emailReady={isDemo() || emailConfigured()}
        smsReady={isDemo() || smsConfigured()}
        publicLink={publicUrl(doc, base)}
        whatsappShare={doc.customer.phone ? waMeLink(doc.customer.phone, shareText(shareParts(doc, base), doc.lang)) : ""}
        whatsappLoro={Boolean(doc.customer.phone) && whatsappConfigured() && Boolean(waTemplate(doc)) && (await clientAgreedToWhatsApp(doc.id))}
        scheduled={doc.scheduledSendAt && doc.scheduledChannel ? { at: doc.scheduledSendAt, channel: doc.scheduledChannel } : null}
        followUps={doc.status === "sent" ? followUpState(doc, todayIso()) : null}
        edited={edited === "1"}
      />
      {doc.kind === "estimate" && doc.status === "accepted" && (
        <p className="note" style={{ marginTop: 12 }} data-testid="project-offer">
          {projectId
            ? <>{es ? "Este estimado ya es un proyecto. " : "This estimate is already a project. "}<Link href={`/projects/${projectId}`}>{es ? "Ver el proyecto" : "View the project"}</Link></>
            : <>{es ? "Aceptado. Conviértelo en un proyecto para cobrarlo por hitos y mandar fotos del avance. " : "Accepted. Turn it into a project to invoice it by milestones and send progress photos. "}<Link className="btn small primary" href={`/projects/new?from=${doc.id}`}>{es ? "Crear proyecto" : "Create project"}</Link></>}
        </p>
      )}
      {doc.status === "paid" && doc.paidVia === "online" && (
        <p className="note" style={{ marginTop: 12 }} data-testid="receipt-line">
          {es ? "Pagada en línea" : "Paid online"}{doc.payMethod ? ` · ${doc.payMethod === "ach" ? (es ? "cuenta bancaria" : "bank account") : es ? "tarjeta" : "card"}` : ""}
          {doc.paidAmountCents != null ? ` · ${formatMoney(doc.paidAmountCents, settings.lang)}` : ""}
          {doc.payMethodFeeCents > 0 ? (es ? ` · el cliente cubrió ${formatMoney(doc.payMethodFeeCents, settings.lang)} de comisión` : ` · the customer covered a ${formatMoney(doc.payMethodFeeCents, settings.lang)} fee`) : ""}
        </p>
      )}
      <div style={{ marginTop: 14 }}>
        <DocView doc={doc} logoSrc={settings.hasLogo ? "/api/settings/logo" : null} today={todayIso()} />
      </div>
      <section className="card" style={{ marginTop: 14 }}>
        <h3>{t.history}</h3>
        <ul className="list small">
          {events.map((e, i) => (
            <li key={i} style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
              <span className="muted">{new Date(e.at).toLocaleString(es ? "es-US" : "en-US")}</span> ·{" "}
              {eventLabel(e.kind, settings.lang)} {eventDetail(e, settings.lang)}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
