import Link from "next/link";
import { notFound } from "next/navigation";
import { Header } from "@/components/Header";
import { TeamSettings } from "@/components/TeamSettings";
import { PLANS } from "@/lib/plans";
import { headerUser, pageCtx } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { getTeam } from "@/lib/team";

export const dynamic = "force-dynamic";

/** The owner's team. Team members get a plain 404: managing logins is the owner's. */
export default async function TeamPage() {
  const ctx = await pageCtx();
  if (ctx.role !== "owner") notFound();
  const [settings, team] = await Promise.all([getSettings(ctx.accountId), getTeam(ctx.accountId, ctx.plan)]);
  const es = settings.lang === "es";
  return (
    <main className="wrap narrow">
      <Header lang={settings.lang} user={headerUser(ctx)} />
      <p className="small" style={{ margin: "0 0 6px" }}><Link href="/settings">← {es ? "Ajustes" : "Settings"}</Link></p>
      <h1 style={{ marginTop: 0 }}>{es ? "Equipo" : "Team"}</h1>
      <TeamSettings lang={settings.lang} initial={team} planName={PLANS[ctx.plan].name[settings.lang]} upgradeNote={ctx.plan === "invoicing"} />
    </main>
  );
}
