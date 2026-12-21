import { sql } from "../db";
import { recordEvent } from "../store";
import { phonesFor } from "./links";
import { sendWhatsApp } from "./telnyx";

// A client who answers a document Loro sent them on WhatsApp: their message goes to the business's
// linked people, and onto the document's history. Only clients who agreed to WhatsApp and got a
// document by WhatsApp in the last 60 days are recognised; any other number learns nothing.

export async function forwardClientReply(phone: string, text: string): Promise<{ business: string } | null> {
  const [d] = await sql()`select d.id, d.account_id, d.number, d.customer->>'name' as client, d.business->>'name' as business
    from documents d join customers c on c.id = d.customer_id
    where c.phone = ${phone} and c.whatsapp_ok
      and exists (select 1 from events e where e.document_id = d.id and e.kind in ('sent_whatsapp','reminder_whatsapp')
        and e.created_at > now() - interval '60 days')
    order by d.created_at desc limit 1`;
  if (!d) return null;
  const message = text.trim().slice(0, 1000) || "(sin texto)";
  await recordEvent(String(d.id), "client_replied_whatsapp", message);
  for (const to of await phonesFor(String(d.account_id))) {
    await sendWhatsApp(to, { body: `💬 ${d.client} (${d.number}) respondió por WhatsApp:\n"${message}"\n\nContéstale desde tu WhatsApp: https://wa.me/${phone.replace(/\D/g, "")}` });
  }
  return { business: String(d.business) };
}
