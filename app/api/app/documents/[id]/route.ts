import { appDoc, dueToday } from "@/lib/app-api";
import { isDemo } from "@/lib/demo";
import { appBase, clientAgreedToWhatsApp, waTemplate } from "@/lib/deliver";
import { eventText } from "@/lib/doc-events";
import { publicUrl } from "@/lib/document-text";
import { fail, fresh } from "@/lib/http";
import { todayIso } from "@/lib/money";
import { projectForEstimate } from "@/lib/projects-store";
import { followUpState } from "@/lib/reminders";
import { emailConfigured, smsConfigured } from "@/lib/send";
import { routeCtx } from "@/lib/session";
import { getDocument, getSettings, listEvents } from "@/lib/store";
import { shareParts } from "@/lib/whatsapp/flow";
import { whatsappConfigured } from "@/lib/whatsapp/telnyx";
import { shareText, waMeLink } from "@/lib/whatsapp/text";

/**
 * One invoice or estimate with everything its screen needs: the document, its history in the
 * account's language, the client's link, the ways it can be sent right now, the project made from
 * it, and what is owed today. Someone else's document, or an id that isn't one, is a plain 404.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  try {
    const [doc, settings] = await Promise.all([getDocument(ctx.accountId, id), getSettings(ctx.accountId)]);
    if (!doc) return fail("not_found", 404);
    const [events, projectId, agreed] = await Promise.all([
      listEvents(doc.id),
      doc.kind === "estimate" && doc.status === "accepted" ? projectForEstimate(ctx.accountId, doc.id) : null,
      doc.customer.phone && whatsappConfigured() && waTemplate(doc) ? clientAgreedToWhatsApp(doc.id) : false,
    ]);
    // The same address the document page prints in its links.
    const host = req.headers.get("host");
    const base = appBase(host ? `${req.headers.get("x-forwarded-proto") ?? "http"}://${host}` : undefined);
    return fresh({
      doc: appDoc(doc),
      events: events.map((e) => ({ kind: e.kind, text: eventText(e, settings.lang), at: e.at })),
      publicUrl: publicUrl(doc, base),
      whatsappShare: doc.customer.phone ? waMeLink(doc.customer.phone, shareText(shareParts(doc, base), doc.lang)) : "",
      // In the public demo the send buttons are shown and say nothing was sent, as on the page.
      emailReady: isDemo() || emailConfigured(),
      smsReady: isDemo() || smsConfigured(),
      whatsappLoro: agreed,
      projectId,
      followUps: followUpState(doc, todayIso()),
      ...dueToday(doc, todayIso()),
    });
  } catch (err) {
    return fail("load_failed", 500, err);
  }
}
