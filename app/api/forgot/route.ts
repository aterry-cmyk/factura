import { sendResetEmail } from "@/lib/account-emails";
import { appBase } from "@/lib/deliver";
import { clientIp, readJson } from "@/lib/http";

/** "Forgot your password?": the same answer whether or not the email has an account. */
export async function POST(req: Request) {
  const body = (await readJson(req)) as { email?: unknown; lang?: unknown } | null;
  const r = await sendResetEmail(body?.email, appBase(req.url), clientIp(req), body?.lang === "en" ? "en" : "es");
  if (r === "setup") return Response.json({ error: "email_setup" }, { status: 501 });
  return Response.json({ ok: true });
}
