import { appBase, deliver } from "@/lib/deliver";
import { fail } from "@/lib/http";
import { recordEvent, takeScheduled } from "@/lib/store";

export const maxDuration = 300;

/**
 * Runs every 15 minutes (vercel.json) with "Authorization: Bearer $CRON_SECRET". Every document
 * whose scheduled time has come is sent exactly as Enviar would send it. Each is taken once (its
 * schedule is cleared as it is read), so a slow run and the next one never send the same document.
 * One that can't go out says so in its history and on the owner's phone; it isn't tried again.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return fail("unauthorized", 401);
  const base = appBase(req.url);
  const results: { number: string; channel: string; ok: boolean; reason?: string }[] = [];
  for (const { doc, channel } of await takeScheduled()) {
    let reason: string | undefined;
    try {
      const r = await deliver(doc, channel, base, { scheduled: true });
      if (!r.ok) reason = r.reason;
    } catch (err) {
      console.error("[scheduled]", doc.number, err);
      reason = "failed";
    }
    // Paid or voided since it was scheduled: nothing to send, and nothing to tell him.
    if (reason && reason !== "closed") await recordEvent(doc.id, "schedule_failed", `${channel}:${reason}`);
    results.push({ number: doc.number, channel, ok: !reason, reason });
  }
  return Response.json({ results });
}
