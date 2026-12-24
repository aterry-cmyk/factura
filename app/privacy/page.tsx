import type { Metadata } from "next";
import Link from "next/link";
import { langParam } from "@/lib/auth-text";
import { supportEmail } from "@/lib/legal";

export const metadata: Metadata = { title: "Privacidad · Privacy", robots: { index: true, follow: true } };

const UPDATED = "2026-12-24";

/** What Loro keeps, why, who helps run it, and how to delete it. Public (the app stores link here). */
export default async function PrivacyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const en = langParam((await searchParams).lang) === "en";
  const email = supportEmail();
  const T = (es: string, enText: string) => (en ? enText : es);
  return (
    <main className="wrap narrow legal">
      <p className="small"><Link href={en ? "/privacy" : "/privacy?lang=en"}>{en ? "Español" : "English"}</Link></p>
      <h1>{T("Privacidad", "Privacy")}</h1>
      <p className="muted">{T("Actualizado", "Updated")}: {UPDATED}</p>
      <p>{T("Loro AI es una app para que contratistas hagan estimados, facturas y proyectos con su voz. Esta página dice qué guardamos, para qué y cómo borrarlo.", "Loro AI is an app for contractors to make estimates, invoices and projects by voice. This page says what we keep, why, and how to delete it.")}</p>

      <h2>{T("Qué guardamos", "What we keep")}</h2>
      <ul>
        <li>{T("Tu cuenta: nombre, correo y una versión cifrada de tu contraseña.", "Your account: name, email and a scrambled (hashed) form of your password.")}</li>
        <li>{T("Tu negocio: nombre, dirección, teléfono, logo, impuestos y cómo cobras.", "Your business: name, address, phone, logo, tax settings and how you get paid.")}</li>
        <li>{T("Lo que creas: clientes y sus datos de contacto, estimados, facturas, proyectos, gastos y fotos que subes.", "What you create: clients and their contact details, estimates, invoices, projects, costs and photos you upload.")}</li>
        <li>{T("Lo que dices o escribes para hacer un documento: guardamos el texto con el documento. El audio de tu voz se convierte en texto y no lo guardamos.", "What you say or type to make a document: the text is kept with the document. Your voice audio is turned into text and not kept.")}</li>
        <li>{T("Si conectas WhatsApp: tu número y los mensajes que le mandas a Loro.", "If you connect WhatsApp: your number and the messages you send Loro.")}</li>
        <li>{T("Cuánto usas la app (para los límites de tu plan) y qué haces en ella en general: cuándo entras, desde qué aparato, y cuándo creas, envías o cobras un documento.", "How much you use the app (for your plan's limits) and what you do in it in general: when you sign in, from which device, and when you make, send or get paid for a document.")}</li>
        <li>{T("Lo que le pides a Loro y lo que Loro te escribió, aunque no guardes el documento. El equipo de Loro lo revisa para corregir errores y mejorar a Loro; nadie más lo ve.", "What you ask Loro for and what Loro wrote back, even if you don't save the document. The Loro team reviews it to fix mistakes and make Loro better; nobody else sees it.")}</li>
        <li>{T("Los mensajes que le mandas al equipo de Loro desde Soporte, y nuestras respuestas.", "The messages you send the Loro team from Support, and our answers.")}</li>
      </ul>

      <h2>{T("Para qué", "Why")}</h2>
      <p>{T("Solo para que la app funcione: hacer y enviar tus documentos, cobrar, y mostrarte tu negocio. No vendemos tus datos ni los de tus clientes, y no mostramos anuncios.", "Only to run the app: make and send your documents, take payments, and show you your business. We don't sell your data or your clients' data, and we don't show ads.")}</p>

      <h2>{T("Quién nos ayuda", "Who helps run it")}</h2>
      <p>{T("Estos servicios procesan datos por nosotros, solo para lo que dice cada uno:", "These services process data for us, only for what each one says:")}</p>
      <ul>
        <li>Vercel {T("(la app) y Supabase (la base de datos), en Estados Unidos.", "(hosting) and Supabase (database), in the United States.")}</li>
        <li>Anthropic {T("(entender tu pedido y escribir el documento) y OpenAI (convertir tu voz en texto).", "(understanding your request and writing the document) and OpenAI (turning your voice into text).")}</li>
        <li>Microsoft Azure {T("(la voz de Loro, si la activas).", "(Loro's spoken voice, if you turn it on).")}</li>
        <li>Resend {T("(correos), Twilio (mensajes de texto) y Telnyx (WhatsApp), para enviar lo que tú decides enviar.", "(email), Twilio (text messages) and Telnyx (WhatsApp), to send what you choose to send.")}</li>
        <li>Stripe {T("(cobros en línea, si los activas). Loro no ve ni guarda números de tarjeta.", "(online payments, if you turn them on). Loro never sees or keeps card numbers.")}</li>
      </ul>

      <h2>{T("Borrar tus datos", "Deleting your data")}</h2>
      <p>{T("En la app: Mi cuenta → Eliminar cuenta. Si eres el dueño, se borra el negocio completo: documentos, clientes, proyectos y las cuentas de tu equipo. Si eres del equipo, se borra tu acceso. No se puede deshacer.", "In the app: My account → Delete account. If you're the owner, the whole business is deleted: documents, clients, projects and your team's logins. If you're on a team, your login is deleted. It can't be undone.")}</p>

      {email && (
        <>
          <h2>{T("Contacto", "Contact")}</h2>
          <p><a href={`mailto:${email}`}>{email}</a></p>
        </>
      )}
      <p className="muted small">
        <Link href={en ? "/terms?lang=en" : "/terms"}>{T("Términos", "Terms")}</Link> · <Link href={en ? "/support?lang=en" : "/support"}>{T("Ayuda", "Support")}</Link>
      </p>
    </main>
  );
}
