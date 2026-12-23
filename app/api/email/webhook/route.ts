import { sql } from "@/lib/db";
import { EMAIL_EVENT_KIND, readEmailEvent, verifyResend } from "@/lib/email/webhook";
import { documentForEmail, recordEvent } from "@/lib/store";

/**
 * Resend tells us what happened to an email Loro sent: delivered, opened, a tap on its link, bounced,
 * marked as spam. Each goes to the document's history once (an open only the first time per email).
 */
export async function POST(req: Request) {
  if (!process.env.RESEND_WEBHOOK_SECRET) return new Response("Email webhooks aren't set up", { status: 501 });
  const raw = await req.text();
  const h = { id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") };
  if (!verifyResend(raw, h, process.env.RESEND_WEBHOOK_SECRET)) return new Response("Forbidden", { status: 403 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const ev = readEmailEvent(json);
  const kind = ev ? EMAIL_EVENT_KIND[ev.type] : undefined;
  if (!ev || !kind) return Response.json({ ok: true });
  // Resend retries: each delivery is handled once.
  const [fresh] = await sql()`insert into whatsapp_inbound (sid) values (${`resend:${h.id}`}) on conflict do nothing returning sid`;
  if (!fresh) return Response.json({ ok: true });
  const docId = (await documentForEmail(ev.emailId)) ?? (ev.documentId || null);
  if (!docId) return Response.json({ ok: true });
  // Opens and clicks repeat (and mail apps open for the reader): the first one per email is the news.
  if (kind === "email_opened" || kind === "email_clicked" || kind === "email_delivered") {
    const [seen] = await sql()`select 1 from events where document_id = ${docId} and kind = ${kind} and ref = ${ev.emailId} limit 1`;
    if (seen) return Response.json({ ok: true });
  }
  const [exists] = await sql()`select 1 from documents where id = ${docId}`;
  if (!exists) return Response.json({ ok: true });
  await recordEvent(docId, kind, kind === "email_bounced" ? `${ev.to}${ev.bounce ? ` (${ev.bounce})` : ""}` : ev.to, ev.emailId);
  return Response.json({ ok: true });
}
