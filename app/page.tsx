import { transcribeConfigured } from "@/lib/transcribe";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Creator } from "@/components/Creator";
import { Header } from "@/components/Header";
import { LoroTour } from "@/components/LoroTour";
import { isDemo } from "@/lib/demo";
import { aiConfigured } from "@/lib/ai/config";
import { azureConfigured } from "@/lib/azure-speech";
import { dict, statusLabel } from "@/lib/i18n";
import { formatMoney, todayIso } from "@/lib/money";
import { documentTotals, estimateTotals, getDocument, getSettings, listDocuments } from "@/lib/store";
import { headerUser, pageCtx } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const { edit } = await searchParams;
  const ctx = await pageCtx();
  const settings = await getSettings(ctx.accountId);
  // A new account answers the setup questions first.
  if (!settings.onboarded) redirect("/welcome");
  const t = dict(settings.lang);
  const editDoc = edit ? await getDocument(ctx.accountId, edit) : null;
  const today = todayIso();
  const [docs, owed, est] = editDoc
    ? [[], null, null]
    : await Promise.all([listDocuments(ctx.accountId, 4), documentTotals(ctx.accountId, today), estimateTotals(ctx.accountId, today)]);
  const es = settings.lang === "es";
  const short = (c: number) => formatMoney(c, settings.lang).replace(/\.00$/, "");
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

  return (
    <main className="wrap mid">
      <Header lang={settings.lang} user={headerUser(ctx)} />
      {!ctx.tourDone && !editDoc && !isDemo() && <LoroTour lang={settings.lang} plan={ctx.plan} whatsapp={ctx.whatsappWanted} />}
      <Creator
        key={editDoc?.id ?? "new"}
        lang={settings.lang}
        defaults={settings}
        ai={aiConfigured()}
        cloudVoice={azureConfigured()}
        cloudEars={transcribeConfigured()}
        edit={editDoc && editDoc.status === "draft" ? editDoc : undefined}
      >
      {!editDoc && owed && est && (
        <>
          <div className="sect"><h2>{es ? "Tu dinero" : "Your money"}</h2></div>
          <div className="money-strip" data-testid="home-money">
            <Link href="/documents?kind=invoice&status=sent" className="mcard"><span>{es ? "Por cobrar" : "Owed to you"}</span><b>{short(owed.owed.cents)}</b></Link>
            <Link href="/documents?kind=invoice&status=paid" className="mcard good"><span>{es ? "Cobrado este mes" : "Collected this month"}</span><b>{short(owed.paidThisMonth.cents)}</b></Link>
            <Link href="/projects" className="mcard"><span>{es ? "Estimados abiertos" : "Open estimates"}</span><b>{est.open.count}</b></Link>
            {owed.overdue.count > 0 && <Link href="/documents?kind=invoice&status=overdue" className="mcard bad"><span>{es ? "Vencido" : "Overdue"}</span><b>{short(owed.overdue.cents)}</b></Link>}
          </div>
          <div className="sect">
            <h2>{t.recent}</h2>
            {docs.length > 0 && <Link href="/documents">{t.seeAll}</Link>}
          </div>
          {docs.length === 0 ? (
            <p className="muted empty-line">{t.nothingYet}</p>
          ) : (
            <ul className="rows" data-testid="recent">
              {docs.map((d) => {
                const overdue = d.kind === "invoice" && d.status === "sent" && d.dueDate < today;
                return (
                  <li key={d.id}>
                    <Link href={`/documents/${d.id}`}>
                      <span className="av" aria-hidden="true">{initials(d.customer.name)}</span>
                      <span className="grow">
                        <b>{d.customer.name}</b>
                        <span>{d.kind === "invoice" ? t.invoice : t.estimate} {d.number}</span>
                      </span>
                      <span className="r">
                        <b className="amount">{formatMoney(d.totalCents, settings.lang)}</b>
                        <span className={`pill ${overdue ? "late" : d.status === "paid" || d.status === "accepted" ? "paid" : d.status === "draft" || d.status === "void" ? "draft" : "due"}`}>
                          {overdue ? t.overdue : statusLabel(t, d.status)}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      </Creator>
    </main>
  );
}
