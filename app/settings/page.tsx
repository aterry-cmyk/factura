import { Header } from "@/components/Header";
import { SettingsForm } from "@/components/SettingsForm";
import { VoiceSettings } from "@/components/VoiceSettings";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { voiceNotesConfigured } from "@/lib/transcribe";
import { textingConfigured, whatsappConfigured } from "@/lib/whatsapp/telnyx";
import { linkStatus } from "@/lib/whatsapp/links";
import { isDemo } from "@/lib/demo";
import { aiConfigured } from "@/lib/ai/config";
import { azureConfigured } from "@/lib/azure-speech";
import { openaiVoiceConfigured, speechConfigured } from "@/lib/speech";
import { dict } from "@/lib/i18n";
import { emailConfigured, smsConfigured } from "@/lib/send";
import { getSettings, setStripeStatus } from "@/lib/store";
import { achEnabled, feePercent, getAccount, stripeConfigured } from "@/lib/payments";
import { PaymentsSettings } from "@/components/PaymentsSettings";
import { PricingSettings } from "@/components/PricingSettings";
import { onebuildConfigured } from "@/lib/prices/onebuild";
import { headerUser, pageCtx } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const ctx = await pageCtx();
  let s = await getSettings(ctx.accountId);
  // Coming back from Stripe (or still waiting on it, or on bank payments): ask Stripe where the account stands.
  if (s.stripeAccountId && stripeConfigured() && (!s.stripeReady || !s.stripeAchEnabled)) {
    const acct = await getAccount(s.stripeAccountId);
    if (acct.ok) {
      await setStripeStatus(ctx.accountId, { chargesEnabled: acct.data.charges_enabled, detailsSubmitted: acct.data.details_submitted, achEnabled: achEnabled(acct.data) });
      s = await getSettings(ctx.accountId);
    }
  }
  const t = dict(s.lang);
  const connections: [string, boolean, string][] = [
    [s.lang === "es" ? "Asistente (Anthropic)" : "Assistant (Anthropic)", aiConfigured(), "ANTHROPIC_API_KEY"],
    ["Email (Resend)", emailConfigured(), "RESEND_API_KEY, EMAIL_FROM"],
    ["SMS (Twilio)", smsConfigured(), "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM"],
    ["WhatsApp (Telnyx)", whatsappConfigured(), "TELNYX_API_KEY, TELNYX_PUBLIC_KEY, TELNYX_WHATSAPP_NUMBER"],
    [s.lang === "es" ? "Mensajes de texto de Loro (Telnyx)" : "Loro's text messages (Telnyx)", textingConfigured(), "TELNYX_API_KEY, TELNYX_PUBLIC_KEY, TELNYX_SMS_NUMBER"],
    [s.lang === "es" ? "Escuchar y notas de voz (Azure Speech u OpenAI)" : "Listening and voice notes (Azure Speech or OpenAI)", voiceNotesConfigured(), "AZURE_SPEECH_KEY or OPENAI_API_KEY"],
    [s.lang === "es" ? "Voz natural (OpenAI)" : "Natural voice (OpenAI)", openaiVoiceConfigured(), "OPENAI_API_KEY"],
    [s.lang === "es" ? "Voz natural de respaldo (Azure Speech)" : "Backup natural voice (Azure Speech)", azureConfigured(), "AZURE_SPEECH_KEY, AZURE_SPEECH_REGION"],
    [s.lang === "es" ? "Recordatorios automáticos" : "Automatic reminders", Boolean(process.env.CRON_SECRET), "CRON_SECRET"],
    [s.lang === "es" ? "Cobros en línea (Stripe)" : "Online payments (Stripe)", stripeConfigured(), "STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET"],
    [s.lang === "es" ? "Tarifas por condado (1build)" : "County cost data (1build)", onebuildConfigured(), "ONEBUILD_API_KEY"],
  ];
  const whatsapp = <WhatsAppLink lang={s.lang} ready={(whatsappConfigured() || textingConfigured()) && !isDemo()} linked={await linkStatus(ctx.userId)} />;
  if (ctx.role !== "owner") {
    // Team members: their language and Loro's voice. The business, payments, crew and team are the owner's.
    return (
      <main className="wrap narrow">
        <Header lang={s.lang} user={headerUser(ctx)} />
        <h1>{t.settings}</h1>
        <p className="note" data-testid="member-settings">
          {s.lang === "es"
            ? `Estás en el equipo de ${s.name || ctx.accountName || "este negocio"}. Los datos del negocio, los pagos, la cuadrilla y el equipo los cambia ${s.ownerName || "el dueño"}.`
            : `You're on the team at ${s.name || ctx.accountName || "this business"}. The business details, payments, crew and team are changed by ${s.ownerName || "the owner"}.`}
        </p>
        {whatsapp}
        <VoiceSettings lang={s.lang} country={s.country} voiceOn={s.voiceOn} voiceGender={s.voiceGender} voiceName={s.voiceName} cloud={speechConfigured()} />
      </main>
    );
  }
  return (
    <main className="wrap narrow">
      <Header lang={s.lang} user={headerUser(ctx)} />
      <h1>{t.settings}</h1>
      <SettingsForm
        lang={s.lang}
        hasLogo={s.hasLogo}
        business={{ name: s.name, ownerName: s.ownerName, address: s.address, phone: s.phone, email: s.email, website: s.website }}
      />
      <h2 className="set-h">{s.lang === "es" ? "Tu gente y WhatsApp" : "Your people and WhatsApp"}</h2>
      {whatsapp}
      {ctx.role === "owner" && (
        <section className="card">
          <div className="row">
            <div className="grow">
              <h3 style={{ margin: 0 }}>{s.lang === "es" ? "Equipo" : "Team"}</h3>
              <p className="muted small" style={{ margin: "4px 0 0" }}>{s.lang === "es" ? "Quién entra a esta cuenta: invita a tu gente de la oficina o de la cuadrilla." : "Who signs in to this account: invite your office or crew."}</p>
            </div>
            <a className="btn" href="/settings/team">{s.lang === "es" ? "Abrir" : "Open"}</a>
          </div>
        </section>
      )}
      <section className="card">
        <div className="row">
          <div className="grow">
            <h3 style={{ margin: 0 }}>{s.lang === "es" ? "Cuadrilla y salarios" : "Crew and wages"}</h3>
            <p className="muted small" style={{ margin: "4px 0 0" }}>{s.lang === "es" ? "Tu gente, su salario por hora y las cargas, para anotar horas por nombre en los proyectos." : "Your people, their hourly wage and the burden, to log hours by name on projects."}</p>
          </div>
          <a className="btn" href="/settings/crew">{s.lang === "es" ? "Abrir" : "Open"}</a>
        </div>
      </section>
      <h2 className="set-h">{s.lang === "es" ? "Precios y cobros" : "Prices and payments"}</h2>
      <PricingSettings lang={s.lang} markupPercent={s.markupPercent} contingencyPercent={s.contingencyPercent} />
      <PaymentsSettings
        lang={s.lang} configured={stripeConfigured()} connected={Boolean(s.stripeAccountId)} ready={s.stripeReady}
        detailsSubmitted={s.stripeDetailsSubmitted} feePercent={feePercent()} owner={ctx.role === "owner"}
        achEnabled={s.stripeAchEnabled} fees={{ achFeeBps: s.achFeeBps, achFeeCapCents: s.achFeeCapCents, cardFeeBps: s.cardFeeBps }}
      />
      <h2 className="set-h">{s.lang === "es" ? "La voz de Loro" : "Loro's voice"}</h2>
      <VoiceSettings lang={s.lang} country={s.country} voiceOn={s.voiceOn} voiceGender={s.voiceGender} voiceName={s.voiceName} cloud={speechConfigured()} />
      {!ctx.isAdmin && (
        <section className="card">
          <h3>{t.connections}</h3>
          <ul className="list">
            {connections.slice(1, 3).map(([name, ok]) => (
              <li key={name} className="row" style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
                <div className="grow" style={{ fontWeight: 600 }}>{name}</div>
                <span className={`badge ${ok ? "" : "grey"}`}>{ok ? t.connected : t.comingSoon}</span>
              </li>
            ))}
          </ul>
          <p className="muted small" style={{ marginBottom: 0 }}>{t.shareMeanwhile}</p>
        </section>
      )}
      {ctx.isAdmin && (
      <section className="card">
        <h3>{t.connections} · Admin</h3>
        <ul className="list">
          {connections.map(([name, ok, keys]) => (
            <li key={name} className="row" style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
              <div className="grow">
                <div style={{ fontWeight: 600 }}>{name}</div>
                {!ok && <div className="muted small">{keys}</div>}
              </div>
              <span className={`badge ${ok ? "" : "warn"}`}>{ok ? t.connected : t.notConnected}</span>
            </li>
          ))}
        </ul>
      </section>
      )}
    </main>
  );
}
