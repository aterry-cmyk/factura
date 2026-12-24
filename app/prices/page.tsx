import { Header } from "@/components/Header";
import { MyPrices } from "@/components/MyPrices";
import { PriceSearch } from "@/components/PriceSearch";
import { aiConfigured } from "@/lib/ai/config";
import { recentLookups } from "@/lib/costs-store";
import { starterJobs } from "@/lib/my-prices";
import { listPrices } from "@/lib/my-prices-store";
import { headerUser, pageCtx } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function PricesPage() {
  const ctx = await pageCtx();
  const [settings, recent, mine] = await Promise.all([getSettings(ctx.accountId), recentLookups(ctx.accountId), listPrices(ctx.accountId)]);
  const es = settings.lang === "es";
  const owner = ctx.role === "owner";
  return (
    <main className="wrap mid">
      <Header lang={settings.lang} user={headerUser(ctx)} />
      {/* Phones show the page's name in the top bar and hide this one; the two parts have their own headings. */}
      <h1 style={{ marginTop: 0 }}>{es ? "Precios" : "Prices"}</h1>
      {/* What he charges comes first; what materials cost is below. */}
      <h2 style={{ marginTop: 14, marginBottom: 6 }}>{es ? "Mis precios" : "My prices"}</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        {es ? "Lo que tú cobras. Loro usa estos precios cuando no dices uno." : "What you charge. Loro uses these prices when you don't say one."}{" "}
        {/* The list can be long on a phone: the material search below is one tap away. */}
        <a href="#materiales">{es ? "Ir a precios de materiales ↓" : "Go to material prices ↓"}</a>
      </p>
      <MyPrices lang={settings.lang} items={mine} starters={owner ? starterJobs(settings.trade, settings.lang, mine) : []} trades={settings.trade} canEdit={owner} aiReady={aiConfigured()} />
      <h2 id="materiales" style={{ marginTop: 28, marginBottom: 6, scrollMarginTop: "calc(var(--top-h, 64px) + 12px)" }}>{es ? "Precios de materiales" : "Material prices"}</h2>
      <p className="muted" style={{ marginTop: 0 }}>{es ? "Primero lo que tú has pagado (de tus recibos), luego lo que hay en línea hoy, con la página de donde salió cada precio." : "First what you have paid (from your receipts), then what's online today, with the page each price came from."}</p>
      <PriceSearch lang={settings.lang} aiReady={aiConfigured()} recent={recent} />
    </main>
  );
}
