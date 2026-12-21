import { fail } from "@/lib/http";
import { routeCtx } from "@/lib/session";
import { LINK_MINUTES, linkStatus, startLink, unlink } from "@/lib/whatsapp/links";
import { loroNumber, whatsappConfigured } from "@/lib/whatsapp/telnyx";
import { waMeLink } from "@/lib/whatsapp/text";
import { isDemo } from "@/lib/demo";

/** Whether this person's WhatsApp is linked (the settings card polls this while he links). */
export async function GET() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  return Response.json({ ready: whatsappConfigured() && !isDemo(), linked: await linkStatus(ctx.userId) });
}

/** A one-time code, and the link that opens WhatsApp with it written to Loro's number. */
export async function POST() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (isDemo()) return fail("demo", 409);
  if (!whatsappConfigured()) return fail("whatsapp_setup", 501);
  const code = await startLink(ctx.userId, ctx.accountId);
  return Response.json({ code, open: waMeLink(loroNumber(), code), number: loroNumber(), minutes: LINK_MINUTES });
}

export async function DELETE() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  await unlink(ctx.userId);
  return Response.json({ ok: true });
}
