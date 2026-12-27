import { clientAgreedToWhatsApp, waTemplate } from "@/lib/deliver";
import { isDemo } from "@/lib/demo";
import { fail, readJson } from "@/lib/http";
import { scheduleProblem } from "@/lib/send-later";
import { emailConfigured, smsConfigured } from "@/lib/send";
import { routeCtx } from "@/lib/session";
import { clearSchedule, getDocument, setSchedule } from "@/lib/store";
import { whatsappConfigured } from "@/lib/whatsapp/telnyx";

/**
 * Send later: when, and how. One schedule per document (a new one replaces the old). Everything
 * that would stop it from going out is checked now, so the owner hears about it while he can still
 * fix it: the service isn't connected, the client has no phone or email for that way, or hasn't
 * agreed to WhatsApp. /api/cron/scheduled sends it when the time comes.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = (await readJson(req)) as { at?: unknown; channel?: unknown } | null;
  const channel = body?.channel === "sms" ? "sms" : body?.channel === "email" ? "email" : body?.channel === "whatsapp" ? "whatsapp" : null;
  if (!channel) return fail("bad_channel", 400);
  const at = typeof body?.at === "string" ? new Date(body.at) : null;
  if (!at || scheduleProblem(at, new Date())) return fail("bad_time", 400);
  const doc = await getDocument(ctx.accountId, id);
  if (!doc) return fail("not_found", 404);
  if (doc.status !== "draft" && doc.status !== "sent") return fail("closed", 409);
  // The public demo never sends anything, now or later.
  if (isDemo()) return fail("demo", 409);
  if (channel === "email") {
    if (!emailConfigured()) return fail("setup", 501);
    if (!doc.customer.email) return fail("no_recipient", 409);
  } else if (channel === "sms") {
    if (!smsConfigured()) return fail("setup", 501);
    if (!doc.customer.phone) return fail("no_recipient", 409);
  } else {
    if (!whatsappConfigured() || !waTemplate(doc)) return fail("setup", 501);
    if (!doc.customer.phone) return fail("no_recipient", 409);
    if (!(await clientAgreedToWhatsApp(doc.id))) return fail("no_consent", 409);
  }
  try {
    await setSchedule(ctx.accountId, id, at, channel);
    return Response.json({ scheduledSendAt: at.toISOString(), scheduledChannel: channel });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}

/** Cancels the schedule; fine when there was none. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const doc = await getDocument(ctx.accountId, id);
  if (!doc) return fail("not_found", 404);
  await clearSchedule(ctx.accountId, id);
  return Response.json({ ok: true });
}
