import { sessionCookie } from "@/lib/auth";
import { isDemo, isDemoEmail, DEMO_STARTS_PER_HOUR } from "@/lib/demo";
import { createDemoAccount, deleteDemoAccount, demosLastHour, sweepOldDemos } from "@/lib/demo-seed";
import { fail, readJson } from "@/lib/http";
import { endSession, getCtx, startSession } from "@/lib/session";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/auth";

export const maxDuration = 60;

/**
 * Demo deployment only: gives this visitor a fresh private copy of the sample business and signs them
 * in. With `reset`, their current copy is deleted first (the Reset button). Old copies are swept here.
 */
export async function POST(req: Request) {
  if (!isDemo()) return fail("not_found", 404);
  const body = (await readJson(req)) as { lang?: unknown; reset?: unknown } | null;
  const lang = body?.lang === "en" ? "en" : "es";
  try {
    await sweepOldDemos();
    if ((await demosLastHour()) >= DEMO_STARTS_PER_HOUR) return fail("too_many", 429);
    const ctx = await getCtx();
    if (ctx && isDemoEmail(ctx.email)) {
      await endSession((await cookies()).get(SESSION_COOKIE)?.value);
      if (body?.reset === true) await deleteDemoAccount(ctx.accountId);
    }
    const { userId, accountId } = await createDemoAccount(lang);
    const res = Response.json({ ok: true });
    res.headers.append("Set-Cookie", sessionCookie(await startSession(userId, accountId)));
    return res;
  } catch (err) {
    return fail("demo_failed", 500, err);
  }
}
