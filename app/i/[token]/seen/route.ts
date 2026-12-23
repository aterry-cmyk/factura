import { getCtx } from "@/lib/session";
import { getByToken, recordView } from "@/lib/store";

// Link previews (WhatsApp, iMessage, email scanners) fetch the page without running it; this is called
// by the page itself once it is on screen, so it means a person is looking.
const BOT = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|slack|telegram|discord|skype|curl|wget|python|headless/i;

/** The client's page is on someone's screen. The business looking at its own link doesn't count. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (BOT.test(req.headers.get("user-agent") ?? "")) return new Response(null, { status: 204 });
  const doc = await getByToken(token);
  if (!doc) return new Response(null, { status: 404 });
  const ctx = await getCtx();
  if (ctx && ctx.accountId === doc.accountId) return new Response(null, { status: 204 });
  await recordView(token);
  return new Response(null, { status: 204 });
}
