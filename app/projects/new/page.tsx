import { Header } from "@/components/Header";
import { LoroChat } from "@/components/LoroChat";
import { ProjectPlanner, type PlannerEstimate } from "@/components/ProjectPlanner";
import { aiConfigured } from "@/lib/ai/config";
import { headerUser, pageCtx } from "@/lib/session";
import { getDocument, getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

/** A new project, from an accepted estimate (?from=<id>) or from scratch. */
export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  const ctx = await pageCtx();
  const [settings, doc] = await Promise.all([getSettings(ctx.accountId), from ? getDocument(ctx.accountId, from) : null]);
  const lang = settings.lang;
  const es = lang === "es";
  const estimate: PlannerEstimate | null = doc && doc.kind === "estimate"
    ? { id: doc.id, number: doc.number, customer: doc.customer, totalCents: doc.totalCents, jobAddress: doc.jobAddress, summary: doc.items[0]?.description.slice(0, 160) ?? doc.number }
    : null;
  return (
    <main className="wrap" data-loro="inline">
      <Header lang={lang} user={headerUser(ctx)} />
      <h1 style={{ marginTop: 0 }}>{es ? "Nuevo proyecto" : "New project"}</h1>
      <div className="with-loro">
        <ProjectPlanner lang={lang} estimate={estimate} aiReady={aiConfigured()} />
        <aside className="loro-side card" aria-label={es ? "Habla con Loro" : "Talk to Loro"}>
          <div className="loro-panel-head"><img src="/brand/loro-icon.svg" alt="" width={26} height={26} /><strong className="grow">{es ? "Habla con Loro" : "Talk to Loro"}</strong></div>
          <LoroChat lang={lang} />
        </aside>
      </div>
    </main>
  );
}
