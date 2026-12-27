import { transcribeConfigured } from "@/lib/transcribe";
import { redirect } from "next/navigation";
import { Creator } from "@/components/Creator";
import { Header } from "@/components/Header";
import { LoroTour } from "@/components/LoroTour";
import { isDemo } from "@/lib/demo";
import { aiConfigured } from "@/lib/ai/config";
import { speechConfigured } from "@/lib/speech";
import { getDocument, getSettings } from "@/lib/store";
import { headerUser, pageCtx } from "@/lib/session";
import { getWip } from "@/lib/wip";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const { edit } = await searchParams;
  const ctx = await pageCtx();
  const settings = await getSettings(ctx.accountId);
  // A new account answers the setup questions first.
  if (!settings.onboarded) redirect("/welcome");
  const editDoc = edit ? await getDocument(ctx.accountId, edit) : null;
  // What he was in the middle of last time, offered back on Home.
  const resume = editDoc ? null : await getWip(ctx.userId, ctx.accountId);

  return (
    <main className={`wrap mid${editDoc ? "" : " chat-page"}`}>
      <Header lang={settings.lang} user={headerUser(ctx)} />
      {!ctx.tourDone && !editDoc && !isDemo() && <LoroTour lang={settings.lang} plan={ctx.plan} whatsapp={ctx.whatsappWanted} />}
      <Creator
        key={editDoc?.id ?? "new"}
        lang={settings.lang}
        defaults={settings}
        ai={aiConfigured()}
        cloudVoice={speechConfigured()}
        cloudEars={transcribeConfigured()}
        edit={editDoc && (editDoc.status === "draft" || editDoc.status === "sent") ? editDoc : undefined}
        resume={resume}
      />
    </main>
  );
}
