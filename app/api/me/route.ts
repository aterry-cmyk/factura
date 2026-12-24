import { monthUsage } from "@/lib/accounts";
import { noteRequestActivity } from "@/lib/activity";
import { aiConfigured } from "@/lib/ai/config";
import { meBody } from "@/lib/app-api";
import { isDemo } from "@/lib/demo";
import { fail, fresh } from "@/lib/http";
import { emailConfigured, smsConfigured } from "@/lib/send";
import { routeCtx } from "@/lib/session";
import { speechConfigured } from "@/lib/speech";
import { clientAndPriceCounts, getSettings } from "@/lib/store";
import { transcribeConfigured } from "@/lib/transcribe";
import { linkStatus } from "@/lib/whatsapp/links";

/**
 * Who is signed in: the person, their business and plan, the saved settings, what is switched on
 * at the server, this month's use and a few counts. The phone app asks this right after sign-in to
 * choose between Home and the setup questions (settings.onboarded).
 */
export async function GET(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  // The apps ask this every time they open: "opened the app", once a day per person and platform.
  await noteRequestActivity(req, ctx, "app_open");
  try {
    const [settings, usage, counts, wa] = await Promise.all([
      getSettings(ctx.accountId),
      monthUsage(ctx.accountId),
      clientAndPriceCounts(ctx.accountId),
      linkStatus(ctx.userId),
    ]);
    return fresh(meBody({
      ctx,
      settings,
      usage,
      counts,
      whatsappLinked: wa !== null,
      flags: { ai: aiConfigured(), voice: speechConfigured(), transcribe: transcribeConfigured(), email: emailConfigured(), sms: smsConfigured(), demo: isDemo() },
    }));
  } catch (err) {
    return fail("load_failed", 500, err);
  }
}
