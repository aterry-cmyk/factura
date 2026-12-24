import { after } from "next/server";
import { noteRequestActivity } from "@/lib/activity";
import { appBase } from "@/lib/deliver";
import { fail, fresh, readJson } from "@/lib/http";
import { clientOf } from "@/lib/platform";
import { routeCtx } from "@/lib/session";
import { createTicket, getTicket, myTickets, readTicket, tellAdmins } from "@/lib/support";

/** His own tickets, newest first, with the team's answers (Más → Soporte in the apps and the website). */
export async function GET() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  try {
    return fresh({ tickets: await myTickets(ctx) });
  } catch (err) {
    return fail("load_failed", 500, err);
  }
}

/**
 * A message to the Loro team. Body: `{ message, topic?, screen?, appVersion?, device? }`. The server
 * adds who he is, his business and where it came from (the User-Agent), and tells the team.
 */
export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const checked = readTicket(await readJson(req));
  if (!checked.ok) return fail(checked.error, 400);
  try {
    const client = clientOf(req);
    // The app's own word for its version wins; the header is the fallback when the body has none.
    const made = await createTicket(ctx, { ...checked.value, appVersion: checked.value.appVersion || client.appVersion }, client.platform);
    if (!made.ok) return fail(made.error, 429);
    const base = appBase(req.url);
    // The team hears about it after he has his answer: sending never waits on Apple or on email.
    after(async () => {
      const ticket = await getTicket(made.id).catch(() => null);
      if (ticket) await tellAdmins(ticket, base);
    });
    await noteRequestActivity(req, ctx, "support_ticket", made.number);
    return Response.json({ ok: true, id: made.id, number: made.number });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}
