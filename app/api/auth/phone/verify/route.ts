import { noteRequestActivity } from "@/lib/activity";
import { sessionCookie } from "@/lib/auth";
import { clientIp, fail, readJson } from "@/lib/http";
import { checkPhoneCode, phoneOwner, phoneProof } from "@/lib/phone-auth";
import { startSession } from "@/lib/session";

/**
 * The code he typed. A number that already signs in → signed in. A number an account has on file
 * but never proved → "link": its owner signs in with email once (with this proof) and the number is
 * connected. A new number → "new": the sign-up questions continue and finish with this proof.
 */
export async function POST(req: Request) {
  const body = (await readJson(req)) as { phone?: unknown; code?: unknown } | null;
  try {
    const r = await checkPhoneCode(body?.phone, body?.code, clientIp(req));
    if (!r.ok) {
      await new Promise((ok) => setTimeout(ok, 300));
      return fail(r.error, r.error === "too_many" ? 429 : r.error === "code_expired" ? 410 : 400);
    }
    const who = await phoneOwner(r.phone);
    if (who.status === "signed_in") {
      await noteRequestActivity(req, who, "signed_in", "phone");
      const res = Response.json({ status: "signed_in" });
      res.headers.append("Set-Cookie", sessionCookie(await startSession(who.userId, who.accountId)));
      return res;
    }
    const proof = phoneProof(r.phone);
    return Response.json(who.status === "link" ? { status: "link", proof, phone: r.phone, hint: who.hint } : { status: "new", proof, phone: r.phone });
  } catch (err) {
    return fail("code_failed", 500, err);
  }
}
