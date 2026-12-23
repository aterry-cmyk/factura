import { todayIso } from "@/lib/money";
import { renderPdf } from "@/lib/pdf";
import { getDocument, getLogo } from "@/lib/store";
import { readPdfLink } from "@/lib/whatsapp/pdf-link";

/** The PDF Loro sends to the owner's WhatsApp, draft or not; the link is signed and expires in a day. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ref = readPdfLink(token);
  const doc = ref ? await getDocument(ref.accountId, ref.docId) : null;
  if (!doc) return new Response("Not found", { status: 404 });
  const pdf = await renderPdf(doc, { logo: await getLogo(doc.accountId), today: todayIso() });
  return new Response(Buffer.from(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${doc.number}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
