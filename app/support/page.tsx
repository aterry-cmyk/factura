import type { Metadata } from "next";
import Link from "next/link";
import { langParam } from "@/lib/auth-text";
import { supportEmail } from "@/lib/legal";

export const metadata: Metadata = { title: "Ayuda · Support", robots: { index: true, follow: true } };

/** Help for Loro's users (the app stores link here). Public. */
export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const en = langParam((await searchParams).lang) === "en";
  const email = supportEmail();
  const T = (es: string, enText: string) => (en ? enText : es);
  const faq: [string, string][] = [
    [T("¿Cómo hago una factura con la voz?", "How do I make an invoice by voice?"), T("Toca el micrófono y di para quién es, qué hiciste y cuánto cobras. Loro te muestra la factura antes de que se envíe nada.", "Tap the microphone and say who it's for, what you did and what you charge. Loro shows you the invoice before anything is sent.")],
    [T("¿Loro le manda algo a mis clientes sin preguntarme?", "Does Loro send anything to my clients without asking?"), T("No. Nada sale hasta que tú tocas Enviar.", "No. Nothing goes out until you tap Send.")],
    [T("Olvidé mi contraseña", "I forgot my password"), T("Pídele al dueño de tu cuenta o al equipo de Loro un enlace para cambiarla.", "Ask your account's owner or the Loro team for a link to change it.")],
    [T("¿Cómo borro mi cuenta?", "How do I delete my account?"), T("Mi cuenta → Eliminar cuenta.", "My account → Delete account.")],
  ];
  return (
    <main className="wrap narrow legal">
      <p className="small"><Link href={en ? "/support" : "/support?lang=en"}>{en ? "Español" : "English"}</Link></p>
      <h1>{T("Ayuda", "Support")}</h1>
      {faq.map(([q, a]) => (
        <section key={q} className="card">
          <h3 style={{ marginTop: 0 }}>{q}</h3>
          <p style={{ marginBottom: 0 }}>{a}</p>
        </section>
      ))}
      {email && (
        <>
          <h2>{T("Escríbenos", "Write to us")}</h2>
          <p><a href={`mailto:${email}`}>{email}</a></p>
        </>
      )}
      <p className="muted small"><Link href={en ? "/privacy?lang=en" : "/privacy"}>{T("Privacidad", "Privacy")}</Link></p>
    </main>
  );
}
