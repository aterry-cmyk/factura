import { appBase, bestChannel, deliver, followUpIsReminder } from "@/lib/deliver";
import { fail } from "@/lib/http";
import { todayIso } from "@/lib/money";
import { pickFollowUps } from "@/lib/reminders";
import { clientsHeardToday, followUpCandidates } from "@/lib/store";

export const maxDuration = 300;

/**
 * Loro's automatic follow-ups. Runs twice a day (vercel.json: 16:00 and 22:00 UTC, inside the
 * hours when texting a client is allowed everywhere in the US) with "Authorization: Bearer
 * $CRON_SECRET". Each run looks at every sent, unpaid invoice and every sent estimate and writes
 * to at most one document per client, and never to a client who already heard from that business
 * today. Which documents, and why, is decided in lib/reminders.ts.
 * WhatsApp if the client agreed, else email, else text.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return fail("unauthorized", 401);
  const today = todayIso();
  const base = appBase(req.url);
  const [candidates, heard] = await Promise.all([followUpCandidates(), clientsHeardToday(today)]);
  const results: { number: string; kind: string; channel: string; ok: boolean; reason?: string }[] = [];
  for (const { doc, kind } of pickFollowUps(candidates, today, heard)) {
    const channel = await bestChannel(doc, followUpIsReminder(kind));
    if (!channel) {
      results.push({ number: doc.number, kind, channel: "none", ok: false, reason: "setup" });
      continue;
    }
    try {
      const r = await deliver(doc, channel, base, { followUp: kind, today });
      results.push({ number: doc.number, kind, channel, ok: r.ok, reason: r.ok ? undefined : r.reason });
    } catch (err) {
      console.error("[follow_up]", doc.number, err);
      results.push({ number: doc.number, kind, channel, ok: false, reason: "failed" });
    }
  }
  return Response.json({ today, results });
}
