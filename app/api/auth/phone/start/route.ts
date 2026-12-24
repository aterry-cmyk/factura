import { clientIp, fail, readJson } from "@/lib/http";
import { startPhoneCode } from "@/lib/phone-auth";

/** "Continue with phone": Loro texts a code to the number. The same answer whether or not it has an account. */
export async function POST(req: Request) {
  const body = (await readJson(req)) as { phone?: unknown; lang?: unknown } | null;
  try {
    const r = await startPhoneCode(body?.phone, clientIp(req), body?.lang === "en" ? "en" : "es");
    if (!r.ok) {
      const status = r.error === "phone_invalid" ? 400 : r.error === "wait" || r.error === "too_many" ? 429 : r.error === "sms_failed" ? 502 : 501;
      return Response.json({ error: r.error, ...(r.wait ? { wait: r.wait } : {}) }, { status });
    }
    return Response.json({ ok: true, phone: r.phone, resendIn: r.resendIn });
  } catch (err) {
    return fail("code_failed", 500, err);
  }
}
