import { after } from "next/server";
import { signUp } from "@/lib/accounts";
import { sendWelcome } from "@/lib/account-emails";
import { noteRequestActivity } from "@/lib/activity";
import { appBase } from "@/lib/deliver";
import { sessionCookie } from "@/lib/auth";
import { clientIp, fail, readJson } from "@/lib/http";
import { startSession } from "@/lib/session";

/** A new business on a free trial. Needs an invitation unless an admin opened sign-ups. */
export async function POST(req: Request) {
  const body = (await readJson(req)) as Record<string, unknown> | null;
  try {
    const r = await signUp({
      name: body?.name, email: body?.email, password: body?.password, invite: body?.invite,
      lang: body?.lang === "en" ? "en" : "es", ip: clientIp(req),
      profile: body?.profile && typeof body.profile === "object" ? (body.profile as Record<string, unknown>) : undefined,
      phoneProof: body?.phoneProof, appleProof: body?.appleProof,
    });
    if (!r.ok) {
      const status = r.error === "email_taken" || r.error === "phone_taken" || r.error === "apple_taken" ? 409 : r.error === "invite_needed" ? 403 : r.error === "too_many" ? 429 : r.error === "proof_expired" ? 410 : 400;
      return fail(r.error, status);
    }
    // A welcome email, and a heads-up to the Loro team: after the answer, so sign-up never waits on it.
    const base = appBase(req.url);
    after(() => sendWelcome(r.userId, r.accountId, base));
    // For the console: a sign-up, and which of the three doors it came through.
    await noteRequestActivity(req, r, "signed_up", body?.phoneProof ? "phone" : body?.appleProof ? "apple" : "email");
    const res = Response.json({ ok: true });
    res.headers.append("Set-Cookie", sessionCookie(await startSession(r.userId, r.accountId)));
    return res;
  } catch (err) {
    return fail("signup_failed", 500, err);
  }
}
