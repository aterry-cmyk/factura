import { fail, fresh } from "@/lib/http";
import { routeCtx } from "@/lib/session";
import { listTickets, ticketCounts, TICKET_STATUSES, type TicketStatus } from "@/lib/support";

/** Every ticket, the open ones first; `?status=open|answered|closed` narrows it. Platform admins only. */
export async function GET(req: Request) {
  const ctx = await routeCtx({ admin: true });
  if (ctx instanceof Response) return ctx;
  const raw = new URL(req.url).searchParams.get("status");
  const status = (TICKET_STATUSES as string[]).includes(raw ?? "") ? (raw as TicketStatus) : undefined;
  try {
    const [tickets, counts] = await Promise.all([listTickets({ status }), ticketCounts()]);
    return fresh({ tickets, counts });
  } catch (err) {
    return fail("load_failed", 500, err);
  }
}
