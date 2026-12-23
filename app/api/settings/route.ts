import { fail, readJson } from "@/lib/http";
import { validateMethodFees } from "@/lib/money";
import { saveBusiness, setLang, setPaymentFees, setPricing, setVoice } from "@/lib/store";
import { validateBusiness } from "@/lib/validate";
import { isCountry, isGender, voiceChoice } from "@/lib/voice";
import { ownerOnly, routeCtx } from "@/lib/session";

export async function POST(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const body = (await readJson(req)) as Record<string, unknown> | null;
  if (!body) return fail("invalid", 400);
  // Team members may change the language and Loro's voice; everything about the business is the owner's.
  if (Object.keys(body).some((k) => !["lang", "country", "voiceOn", "voiceGender", "voiceName"].includes(k))) {
    const denied = ownerOnly(ctx);
    if (denied) return denied;
  }
  if (body.lang === "es" || body.lang === "en") await setLang(ctx.accountId, body.lang);
  if (body.country !== undefined && !isCountry(body.country)) return fail("invalid", 400);
  if (body.voiceOn !== undefined && typeof body.voiceOn !== "boolean") return fail("invalid", 400);
  if (body.voiceGender !== undefined && !isGender(body.voiceGender)) return fail("invalid", 400);
  // A voice from the list, or null for the country's own.
  if (body.voiceName !== undefined && body.voiceName !== null && !voiceChoice(body.voiceName)) return fail("invalid", 400);
  if (body.country !== undefined || body.voiceOn !== undefined || body.voiceGender !== undefined || body.voiceName !== undefined) {
    await setVoice(ctx.accountId, {
      country: body.country as string | undefined,
      voiceOn: body.voiceOn as boolean | undefined,
      voiceGender: body.voiceGender as "female" | "male" | undefined,
      voiceName: body.voiceName as string | null | undefined,
    });
  }
  if (body.pricing && typeof body.pricing === "object") {
    const p = body.pricing as Record<string, unknown>;
    const markup = Number(p.markupPercent ?? 0), contingency = Number(p.contingencyPercent ?? 0);
    if (!(markup >= 0 && markup <= 300) || !(contingency >= 0 && contingency <= 100)) return Response.json({ error: "invalid", errors: ["pricing: markup 0–300%, contingency 0–100%"] }, { status: 400 });
    await setPricing(ctx.accountId, { markupPercent: Math.round(markup * 100) / 100, contingencyPercent: Math.round(contingency * 100) / 100 });
  }
  if (body.fees && typeof body.fees === "object") {
    const fees = validateMethodFees(body.fees);
    if (!fees.ok) return Response.json({ error: "invalid", errors: fees.errors }, { status: 400 });
    await setPaymentFees(ctx.accountId, fees.value);
  }
  if (body.business) {
    const errors: string[] = [];
    const business = validateBusiness(body.business, errors);
    if (errors.length) return Response.json({ error: "invalid", errors }, { status: 400 });
    await saveBusiness(ctx.accountId, business);
  }
  return Response.json({ ok: true });
}
