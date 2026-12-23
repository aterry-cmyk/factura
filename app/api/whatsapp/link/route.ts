import { fail } from "@/lib/http";
import { routeCtx } from "@/lib/session";
import { LINK_MINUTES, linkStatus, startLink, unlink } from "@/lib/whatsapp/links";
import { loroNumber, smsNumber, textingConfigured, whatsappConfigured } from "@/lib/whatsapp/telnyx";
import { smsLink, waMeLink } from "@/lib/whatsapp/text";
import { isDemo } from "@/lib/demo";

/** Whether this person's WhatsApp is linked (the settings card polls this while he links). */
export async function GET() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  return Response.json({ ready: (whatsappConfigured() || textingConfigured()) && !isDemo(), linked: await linkStatus(ctx.userId) });
}

/**
 * A one-time code, and the links that open WhatsApp (when Loro's WhatsApp is on) and his text
 * messages (when Loro's texting number is on) with it written to Loro.
 */
export async function POST() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (isDemo()) return fail("demo", 409);
  const wa = whatsappConfigured();
  const sms = textingConfigured();
  if (!wa && !sms) return fail("whatsapp_setup", 501);
  const code = await startLink(ctx.userId, ctx.accountId);
  return Response.json({
    code,
    open: wa ? waMeLink(loroNumber(), code) : "",
    sms: sms ? smsLink(smsNumber(), code) : "",
    number: wa ? loroNumber() : smsNumber(),
    minutes: LINK_MINUTES,
  });
}

export async function DELETE() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  await unlink(ctx.userId);
  return Response.json({ ok: true });
}
