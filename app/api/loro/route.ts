import { blockForCtx, recordUsage } from "@/lib/accounts";
import { aiConfigured, MODEL } from "@/lib/ai/config";
import { noteAiCall } from "@/lib/ai/events";
import { askLoro, readTurns } from "@/lib/ai/loro";
import { aiErrorCode, fail, readJson } from "@/lib/http";
import { pageContext, type PlannerDraft } from "@/lib/loro/context";
import { routeCtx } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const maxDuration = 60;

/**
 * Loro's chat on the page the owner is on. The page's facts are read from the database by path;
 * the browser sends only the conversation, the path and what's typed on the new-project form.
 * Nothing is saved: a plan comes back for the form, an answer comes back for the box.
 */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (!aiConfigured()) return fail("ai_setup", 501);
  const body = (await readJson(req)) as { path?: unknown; messages?: unknown; draft?: unknown } | null;
  const path = typeof body?.path === "string" ? body.path.slice(0, 300) : "/";
  const turns = readTurns(body?.messages);
  if (!turns) return fail("bad_messages", 400);
  const d = (body?.draft ?? null) as Partial<Record<keyof PlannerDraft, unknown>> | null;
  const draft: PlannerDraft | undefined = d
    ? {
        name: typeof d.name === "string" ? d.name.slice(0, 160) : "",
        description: typeof d.description === "string" ? d.description.slice(0, 4000) : "",
        totalCents: typeof d.totalCents === "number" && Number.isFinite(d.totalCents) ? Math.round(d.totalCents) : null,
        estimateId: typeof d.estimateId === "string" ? d.estimateId : null,
      }
    : undefined;
  const block = await blockForCtx(ctx, "ai");
  if (block) return Response.json({ error: block }, { status: 402 });
  try {
    const settings = await getSettings(ctx.accountId);
    const page = await pageContext(ctx.accountId, settings, path, draft);
    const aiStarted = Date.now();
    const result = await askLoro({ lang: settings.lang, facts: page.facts, canPlan: page.canPlan, turns });
    await noteAiCall(req, ctx, { task: "chat", model: MODEL, started: aiStarted, usage: result.usage, ok: result.ok });
    if (!result.ok) return fail("loro_failed", 502, result.error);
    await recordUsage(ctx.accountId, "ai_request", 1, result.usage);
    return Response.json({ reply: result.reply, plan: result.plan, kind: page.kind });
  } catch (err) {
    return fail(aiErrorCode(err) ?? "loro_failed", aiErrorCode(err) ? 501 : 502, err);
  }
}

/** The page's example questions and whether Loro can plan here, for the chat box before anything is asked. */
export async function GET(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const path = new URL(req.url).searchParams.get("path") ?? "/";
  const settings = await getSettings(ctx.accountId);
  const page = await pageContext(ctx.accountId, settings, path.slice(0, 300));
  return Response.json({ kind: page.kind, canPlan: page.canPlan, suggestions: page.suggestions, ready: aiConfigured() });
}
