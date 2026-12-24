import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/Header";
import { SupportBox } from "@/components/SupportBox";
import { langParam } from "@/lib/auth-text";
import { supportEmail } from "@/lib/legal";
import { getCtx, headerUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { myTickets } from "@/lib/support";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Soporte · Support", robots: { index: true, follow: true } };

/**
 * Help for Loro's users. Signed out (the app stores link here) it is the common questions and how to
 * reach us. Signed in (Más → Soporte) it starts with the form to write to the Loro team and the
 * person's own messages with the team's answers.
 */
export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await getCtx();
  const settings = ctx ? await getSettings(ctx.accountId) : null;
  // Signed in, the page follows the business's language; signed out, the link's.
  const en = settings ? settings.lang === "en" : langParam((await searchParams).lang) === "en";
  const tickets = ctx ? await myTickets(ctx) : [];
  const email = supportEmail();
  const T = (es: string, enText: string) => (en ? enText : es);
  const q = en ? "?lang=en" : "";
  const faq: [string, string][] = [
    [T("¿Cómo hago una factura con la voz?", "How do I make an invoice by voice?"), T("Toca el micrófono y di para quién es, qué hiciste y cuánto cobras. Loro te muestra la factura antes de que se envíe nada.", "Tap the microphone and say who it's for, what you did and what you charge. Loro shows you the invoice before anything is sent.")],
    [T("¿Loro le manda algo a mis clientes sin preguntarme?", "Does Loro send anything to my clients without asking?"), T("No. Nada sale hasta que tú tocas Enviar.", "No. Nothing goes out until you tap Send.")],
    [T("Olvidé mi contraseña", "I forgot my password"), T("Pídele al dueño de tu cuenta o al equipo de Loro un enlace para cambiarla.", "Ask your account's owner or the Loro team for a link to change it.")],
    [T("¿Cómo borro mi cuenta?", "How do I delete my account?"), T("Mi cuenta → Eliminar cuenta.", "My account → Delete account.")],
  ];
  return (
    <main className={`wrap narrow ${ctx ? "support-page" : "legal"}`}>
      {ctx && settings ? <Header lang={settings.lang} user={headerUser(ctx)} /> : <p className="small"><Link href={en ? "/support" : "/support?lang=en"}>{en ? "Español" : "English"}</Link></p>}
      <h1>{ctx ? T("Soporte", "Support") : T("Ayuda", "Support")}</h1>
      {ctx && settings && (
        <>
          <p className="muted" style={{ marginTop: 0 }}>{T("Escríbele al equipo de Loro. Te respondemos aquí mismo y te avisamos.", "Write to the Loro team. We answer right here and let you know.")}</p>
          <SupportBox lang={settings.lang} initial={tickets} />
          <h2>{T("Preguntas frecuentes", "Common questions")}</h2>
        </>
      )}
      {faq.map(([question, a]) => (
        <section key={question} className="card">
          <h3 style={{ marginTop: 0 }}>{question}</h3>
          <p style={{ marginBottom: 0 }}>{a}</p>
        </section>
      ))}
      {email && (
        <>
          <h2>{T("Escríbenos", "Write to us")}</h2>
          <p><a href={`mailto:${email}`}>{email}</a></p>
        </>
      )}
      <p className="muted small">
        <Link href={`/terms${q}`}>{T("Términos", "Terms")}</Link> · <Link href={`/privacy${q}`}>{T("Privacidad", "Privacy")}</Link>
      </p>
    </main>
  );
}
