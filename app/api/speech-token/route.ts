import { blockForCtx } from "@/lib/accounts";
import { azureConfigured, issueSpeechToken } from "@/lib/azure-speech";
import { fail } from "@/lib/http";
import { routeCtx } from "@/lib/session";

/**
 * A short-lived Azure token so the app's microphone can stream his words to Azure and show them as
 * he talks. Signed-in owners only; the key never reaches the phone. 501 without Azure: the phone's
 * own recognition is used instead.
 */
export async function POST() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (!azureConfigured()) return fail("listen_setup", 501);
  const block = await blockForCtx(ctx, "ai");
  if (block) return Response.json({ error: block }, { status: 402 });
  const out = await issueSpeechToken();
  if (!out.ok) return fail("listen_failed", 502, out.detail);
  return Response.json({ token: out.token, region: out.region }, { headers: { "Cache-Control": "no-store" } });
}
