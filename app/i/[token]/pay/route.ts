import { appBase } from "@/lib/deliver";
import { amountDueCents, formatMoney, bpsText, paymentOptions, todayIso, type PayMethod } from "@/lib/money";
import { createCheckout, MIN_ONLINE_CENTS, stripeConfigured } from "@/lib/payments";
import { getByToken, getSettings, methodFeesOf, rememberCheckout } from "@/lib/store";

/**
 * The customer's "Pagar" button: a Stripe payment page for what's due today (late fees included)
 * by the method they chose, with that method's fee (the owner's setting) as its own line, then
 * back to their link. A plain form post, so it works without JavaScript.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const back = (q: string) => Response.redirect(`${appBase(req.url)}/i/${token}?pago=${q}`, 303);
  const doc = await getByToken(token);
  if (!doc) return new Response("Not found", { status: 404 });
  if (doc.kind !== "invoice" || doc.status !== "sent") return back("cerrada");
  const settings = await getSettings(doc.accountId);
  const amount = amountDueCents(doc, todayIso());
  if (!stripeConfigured() || !settings.stripeReady || amount < MIN_ONLINE_CENTS) return back("no");
  const form = await req.formData().catch(() => null);
  const wanted = form?.get("method");
  const method: PayMethod = wanted === "ach" ? "ach" : "card";
  // ACH only when the business's Stripe account can take it; an option that wasn't offered isn't honoured.
  const option = paymentOptions(amount, methodFeesOf(settings), settings.stripeAchEnabled).find((o) => o.method === method);
  if (!option) return back("no");
  const es = doc.lang === "es";
  const fee = method === "ach" ? settings.achFeeBps : settings.cardFeeBps;
  const methodLabel = method === "ach"
    ? (es ? `Comisión por pago con cuenta bancaria (${bpsText(fee)})` : `Bank payment fee (${bpsText(fee)})`)
    : (es ? `Comisión por pago con tarjeta (${bpsText(fee)})` : `Card payment fee (${bpsText(fee)})`);
  const session = await createCheckout({
    stripeAccountId: settings.stripeAccountId, docId: doc.id, accountId: doc.accountId, token, number: doc.number,
    businessName: doc.business.name, amountCents: amount, customerEmail: doc.customer.email, appUrl: appBase(req.url), lang: doc.lang,
    method, methodFeeCents: option.feeCents, methodLabel: `${methodLabel} · ${formatMoney(option.feeCents, doc.lang)}`,
  });
  if (!session.ok) {
    console.error("[checkout]", doc.number, session.detail);
    return back("error");
  }
  await rememberCheckout(doc.id, session.data.id, method, option.feeCents);
  return Response.redirect(session.data.url, 303);
}
