import { listTotals } from "@/lib/app-api";
import { isPeriod, periodRange, type Period } from "@/lib/dashboard";
import { docRow, PAGE_SIZE, parseFilters } from "@/lib/doc-list";
import { fail, fresh } from "@/lib/http";
import { todayIso } from "@/lib/money";
import { routeCtx } from "@/lib/session";
import { documentTotals, estimateTotals, periodSummary, searchDocuments } from "@/lib/store";

/**
 * The list of invoices and estimates for the phone app, with the numbers shown above it. Same
 * filters as the Facturas page (?kind, status, q, from, to, page) and the same period for
 * "collected" and "accepted" (?period=month|30|90|year, this month when left out).
 */
export async function GET(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const f = parseFilters(sp);
  const period: Period = isPeriod(sp.period) ? sp.period : "month";
  const today = todayIso();
  const range = periodRange(period, today);
  try {
    const [totals, found, est, sum] = await Promise.all([
      documentTotals(ctx.accountId, today),
      searchDocuments(ctx.accountId, f, today, { limit: PAGE_SIZE, offset: (f.page - 1) * PAGE_SIZE }),
      estimateTotals(ctx.accountId, today),
      periodSummary(ctx.accountId, range.from, range.to),
    ]);
    return fresh({
      totals: listTotals(totals, est, sum),
      docs: found.docs.map((d) => docRow(d, today)),
      total: found.total,
      page: f.page,
      pageSize: PAGE_SIZE,
    });
  } catch (err) {
    return fail("load_failed", 500, err);
  }
}
