import { noteRequestActivity } from "@/lib/activity";
import { appleOwner, appleProof, verifyAppleToken } from "@/lib/apple-auth";
import { cleanName, sessionCookie } from "@/lib/auth";
import { isDemo } from "@/lib/demo";
import { fail, readJson } from "@/lib/http";
import { startSession } from "@/lib/session";

/**
 * "Continue with Apple" from the iPhone app. A known Apple person (or one whose email already has
 * an account) is signed in; a new one gets a proof to finish the sign-up questions with. The name
 * comes from the phone (Apple only gives it the first time) and is only a suggestion for the form.
 */
export async function POST(req: Request) {
  if (isDemo()) return fail("demo", 501);
  const body = (await readJson(req)) as { identityToken?: unknown; nonce?: unknown; name?: unknown } | null;
  try {
    const checked = await verifyAppleToken(body?.identityToken, { nonce: body?.nonce });
    if (!checked.ok) return fail(checked.error, checked.error === "apple_unavailable" ? 503 : 401);
    const who = await appleOwner(checked.identity);
    if (who.status === "signed_in") {
      await noteRequestActivity(req, who, "signed_in", "apple");
      const res = Response.json({ status: "signed_in" });
      res.headers.append("Set-Cookie", sessionCookie(await startSession(who.userId, who.accountId)));
      return res;
    }
    return Response.json({ status: "new", proof: appleProof(checked.identity), email: checked.identity.email ?? "", name: cleanName(body?.name) });
  } catch (err) {
    return fail("apple_failed", 500, err);
  }
}
