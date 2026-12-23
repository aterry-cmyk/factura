import { fail, readJson } from "@/lib/http";
import { todayIso } from "@/lib/money";
import { blockForCtx, recordUsage } from "@/lib/accounts";
import { createDocument, saveDefaults } from "@/lib/store";
import { clearWip } from "@/lib/wip";
import { validateDraft } from "@/lib/validate";
import { routeCtx } from "@/lib/session";

export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const block = await blockForCtx(ctx, "document");
  if (block) return Response.json({ error: block }, { status: 402 });
  const body = (await readJson(req)) as Record<string, unknown> | null;
  const checked = validateDraft(body);
  if (!checked.ok) return Response.json({ error: "invalid", errors: checked.errors }, { status: 400 });
  const ai = body?.ai && typeof body.ai === "object" ? (body.ai as Record<string, unknown>) : {};
  try {
    const doc = await createDocument(ctx.accountId, checked.value, {
      today: todayIso(),
      model: typeof ai.model === "string" ? ai.model.slice(0, 100) : undefined,
      promptVersion: typeof ai.promptVersion === "string" ? ai.promptVersion.slice(0, 100) : undefined,
    });
    await recordUsage(ctx.accountId, "document");
    await saveDefaults(ctx.accountId, checked.value);
    // Saved: what he was in the middle of is done.
    await clearWip(ctx.userId);
    return Response.json({ id: doc.id });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}
