import type { Metadata } from "next";
import Link from "next/link";
import { langParam } from "@/lib/auth-text";
import { supportEmail } from "@/lib/legal";
import { PLANS, TRIAL_DAYS } from "@/lib/plans";

export const metadata: Metadata = { title: "Términos · Terms", robots: { index: true, follow: true } };

const UPDATED = { es: "24 de diciembre de 2026", en: "December 24, 2026" };

/**
 * The rules for using Loro, in words a contractor can read. Public (the first screen, the sign-up and
 * the app stores link here). It names no company, address or state on purpose: those aren't decided
 * yet, and a made-up one would be worse than none. A lawyer reviews this before the public launch.
 */
export default async function TermsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const en = langParam((await searchParams).lang) === "en";
  const email = supportEmail();
  const T = (es: string, enText: string) => (en ? enText : es);
  const q = en ? "?lang=en" : "";
  const price = (cents: number) => `$${cents / 100}`;
  const invoicing = price(PLANS.invoicing.priceCents);
  const crm = price(PLANS.crm.priceCents);
  return (
    <main className="wrap narrow legal">
      <p className="small"><Link href={en ? "/terms" : "/terms?lang=en"}>{en ? "Español" : "English"}</Link></p>
      <h1>{T("Términos del servicio", "Terms of service")}</h1>
      <p className="muted">{T("Actualizado", "Last updated")}: {en ? UPDATED.en : UPDATED.es}</p>
      <p>{T(
        "Estas son las reglas para usar Loro AI. Al crear una cuenta o usar Loro, las aceptas. Si no estás de acuerdo, no uses Loro.",
        "These are the rules for using Loro AI. By creating an account or using Loro, you accept them. If you don't agree, don't use Loro.",
      )}</p>

      <h2>{T("1. Qué es Loro", "1. What Loro is")}</h2>
      <p>{T(
        "Loro AI es una app para contratistas. Tú le dices el trabajo con tu voz o por escrito y Loro te prepara estimados y facturas, te ayuda a enviarlos, a cobrar y a llevar tus clientes y proyectos. Loro es una herramienta: el negocio, los precios y las decisiones son tuyos.",
        "Loro AI is an app for contractors. You tell it the job by voice or in writing and Loro prepares estimates and invoices, and helps you send them, get paid and keep track of your clients and projects. Loro is a tool: the business, the prices and the decisions are yours.",
      )}</p>

      <h2>{T("2. Tu cuenta", "2. Your account")}</h2>
      <ul>
        <li>{T("Da datos verdaderos: tu nombre, tu negocio y un celular o correo que sí sea tuyo.", "Give true details: your name, your business, and a cell number or email that is really yours.")}</li>
        <li>{T("Cuida tu acceso. No compartas tu contraseña ni los códigos que te mandamos por mensaje. Lo que se haga desde tu cuenta cuenta como hecho por ti.", "Keep your sign-in safe. Don't share your password or the codes we text you. What is done from your account counts as done by you.")}</li>
        <li>{T("Si invitas a tu equipo, tú respondes por lo que hagan en la cuenta de tu negocio.", "If you invite your team, you answer for what they do in your business's account.")}</li>
        <li>{T("Si crees que alguien más entró a tu cuenta, avísanos de inmediato.", "If you think someone else got into your account, tell us right away.")}</li>
        <li>{T("Loro es para negocios. Al crear una cuenta dices que eres adulto y que puedes aceptar estos términos a nombre de tu negocio.", "Loro is for businesses. By creating an account you say you are an adult and can accept these terms for your business.")}</li>
      </ul>

      <h2>{T("3. Tus facturas, tus precios, tus impuestos", "3. Your invoices, your prices, your taxes")}</h2>
      <ul>
        <li>{T("Tú eres responsable de lo que dicen tus estimados y facturas: el trabajo, las cantidades, los precios, las fechas y los datos de tu cliente.", "You are responsible for what your estimates and invoices say: the work, the quantities, the prices, the dates and your client's details.")}</li>
        <li>{T("Tú decides tus precios. Los precios que Loro sugiere son una ayuda, no una recomendación profesional ni una garantía de que sean correctos para tu trabajo o tu zona.", "You set your prices. The prices Loro suggests are a help, not professional advice or a promise that they are right for your job or your area.")}</li>
        <li>{T("Tú pones tu tasa de impuesto y eres responsable de cobrar, declarar y pagar tus impuestos, y de tener las licencias y permisos que tu trabajo necesite.", "You enter your own tax rate, and you are responsible for charging, reporting and paying your taxes, and for having the licenses and permits your work needs.")}</li>
        <li>{T("Loro no da asesoría legal, contable ni de impuestos. Para eso, habla con un profesional.", "Loro does not give legal, accounting or tax advice. For that, talk to a professional.")}</li>
      </ul>

      <h2>{T("4. Loro escribe con inteligencia artificial", "4. Loro writes with artificial intelligence")}</h2>
      <ul>
        <li>{T("Los borradores, las descripciones, los precios sugeridos y lo que Loro te dice los escribe una inteligencia artificial. Puede equivocarse: entender mal una palabra, un número o un nombre.", "The drafts, the descriptions, the suggested prices and what Loro says to you are written by artificial intelligence. It can be wrong: it can mishear a word, a number or a name.")}</li>
        <li>{T("Nada le llega a tu cliente hasta que tú lo envías. Revisa cada estimado y cada factura antes de enviarlos.", "Nothing reaches your client until you send it. Review every estimate and every invoice before you send it.")}</li>
        <li>{T("Lo que envías es tuyo: al enviarlo, lo apruebas como está.", "What you send is yours: by sending it, you approve it as it is.")}</li>
      </ul>

      <h2>{T("5. Mensajes a tus clientes", "5. Messages to your clients")}</h2>
      <ul>
        <li>{T("Los mensajes de texto, correos y WhatsApp que mandas desde Loro salen a nombre de tu negocio, porque tú los envías.", "The texts, emails and WhatsApp messages you send from Loro go out in your business's name, because you send them.")}</li>
        <li>{T("Solo contacta a clientes que te dieron su número o correo y están de acuerdo en que les escribas. Tú eres responsable de tener ese permiso y de respetar a quien pida que no le escribas más.", "Only contact clients who gave you their number or email and agree to hear from you. You are responsible for having that permission and for respecting anyone who asks you to stop.")}</li>
        <li>{T("No uses Loro para publicidad masiva, mensajes no solicitados ni para escribirle a gente que no es tu cliente.", "Don't use Loro for bulk advertising, unsolicited messages, or to write to people who aren't your clients.")}</li>
        <li>{T("Si activas los cobros en línea, los pagos los procesa Stripe y también aplican los términos de Stripe. Loro no ve ni guarda números de tarjeta.", "If you turn on online payments, they are processed by Stripe and Stripe's terms apply too. Loro never sees or keeps card numbers.")}</li>
      </ul>

      <h2>{T("6. Prueba gratis y planes", "6. Free trial and plans")}</h2>
      <ul>
        <li>{T(`Empiezas con una prueba gratis de ${TRIAL_DAYS} días. No te pedimos tarjeta y no se te cobra nada durante la prueba.`, `You start with a ${TRIAL_DAYS}-day free trial. We don't ask for a card and nothing is charged during the trial.`)}</li>
        <li>{T(`Después de la prueba, los planes son: ${PLANS.invoicing.name.es}, ${invoicing} al mes, y ${PLANS.crm.name.es}, ${crm} al mes.`, `After the trial, the plans are: ${PLANS.invoicing.name.en}, ${invoicing} a month, and ${PLANS.crm.name.en}, ${crm} a month.`)}</li>
        <li>{T("El pago con tarjeta todavía no está en la app. Al terminar la prueba, el equipo de Loro activa tu plan y acuerda contigo cómo pagar. No se te cobra nada que no hayas aceptado antes.", "Card billing isn't in the app yet. When the trial ends, the Loro team switches your plan on and agrees with you how to pay. You are never charged for anything you didn't agree to first.")}</li>
        <li>{T("Si la prueba termina y no pasas a un plan, puedes seguir viendo y descargando tus documentos, pero no crear nuevos.", "If the trial ends and you don't move to a plan, you can still see and download your documents, but not make new ones.")}</li>
        <li>{T("Si cambiamos un precio, te avisamos antes de que aplique a tu cuenta.", "If we change a price, we tell you before it applies to your account.")}</li>
      </ul>

      <h2>{T("7. Uso justo y lo que no se permite", "7. Fair use and what isn't allowed")}</h2>
      <p>{T("Cada plan tiene límites mensuales pensados para el trabajo normal de un negocio. Además, no se permite:", "Each plan has monthly limits meant for a business's normal work. Also, you may not:")}</p>
      <ul>
        <li>{T("Usar Loro para algo ilegal, para engañar a alguien o para hacer facturas falsas.", "Use Loro for anything illegal, to deceive someone, or to make false invoices.")}</li>
        <li>{T("Hacerte pasar por otra persona u otro negocio.", "Pretend to be another person or business.")}</li>
        <li>{T("Mandar spam o mensajes abusivos o amenazantes.", "Send spam, or abusive or threatening messages.")}</li>
        <li>{T("Intentar entrar a cuentas o datos que no son tuyos, o dañar o sobrecargar el servicio.", "Try to get into accounts or data that aren't yours, or damage or overload the service.")}</li>
        <li>{T("Revender Loro, copiarlo, o usar programas automáticos para sacar su contenido.", "Resell Loro, copy it, or use automated programs to pull out its content.")}</li>
      </ul>

      <h2>{T("8. Tus datos son tuyos", "8. Your data is yours")}</h2>
      <ul>
        <li>{T("Tus clientes, estimados, facturas, proyectos y fotos son tuyos. Nos das permiso de usarlos solo para que Loro funcione para ti.", "Your clients, estimates, invoices, projects and photos are yours. You give us permission to use them only to make Loro work for you.")}</li>
        <li>{T("Para dar soporte y mejorar a Loro, el equipo de Loro puede revisar lo que le dictas y lo que Loro escribió. No vendemos tus datos ni los de tus clientes.", "To give support and make Loro better, the Loro team may review what you tell Loro and what Loro wrote. We don't sell your data or your clients' data.")}</li>
        <li>{T("Puedes descargar tus documentos en PDF y la lista de tus facturas y estimados como hoja de cálculo.", "You can download your documents as PDFs and the list of your invoices and estimates as a spreadsheet.")}</li>
        <li>{T("Puedes borrar tu cuenta cuando quieras: Mi cuenta → Eliminar cuenta. No se puede deshacer.", "You can delete your account any time: My account → Delete account. It can't be undone.")}</li>
        <li>{T("Qué guardamos, para qué y quién nos ayuda está en la ", "What we keep, why, and who helps us run it is in the ")}<Link href={`/privacy${q}`}>{T("Política de privacidad", "Privacy policy")}</Link>.</li>
      </ul>

      <h2>{T("9. Pausar o cerrar una cuenta", "9. Pausing or closing an account")}</h2>
      <p>{T(
        "Puedes dejar de usar Loro cuando quieras. Loro puede pausar o cerrar una cuenta que rompa estos términos, que ponga en riesgo a otras personas o al servicio, o que no pague su plan. Cuando sea posible te avisamos antes y te damos tiempo para descargar tus documentos.",
        "You can stop using Loro any time. Loro may pause or close an account that breaks these terms, puts other people or the service at risk, or doesn't pay for its plan. When possible we tell you first and give you time to download your documents.",
      )}</p>

      <h2>{T("10. El servicio, tal como está", "10. The service, as it is")}</h2>
      <ul>
        <li>{T("Trabajamos para que Loro funcione bien, pero lo ofrecemos tal como está. No garantizamos que no tenga errores, que esté disponible todo el tiempo, ni que un mensaje siempre le llegue a tu cliente.", "We work to make Loro run well, but we offer it as it is. We don't promise it has no errors, that it is always available, or that a message always reaches your client.")}</li>
        <li>{T("Loro depende de otros servicios (internet, tu compañía de teléfono, correo, WhatsApp, Stripe y otros) que no controlamos.", "Loro depends on other services (the internet, your phone carrier, email, WhatsApp, Stripe and others) that we don't control.")}</li>
        <li>{T("Hasta donde la ley lo permita, Loro no responde por ganancias perdidas, clientes perdidos ni otros daños indirectos por usar o no poder usar Loro, incluyendo errores en un borrador que se envió sin revisar. Lo más que Loro te debe por cualquier reclamo es lo que le pagaste a Loro en los 12 meses anteriores.", "As far as the law allows, Loro is not responsible for lost profits, lost clients or other indirect damages from using or not being able to use Loro, including mistakes in a draft that was sent without being reviewed. The most Loro owes you for any claim is what you paid Loro in the 12 months before it.")}</li>
        <li>{T("Algunas leyes no permiten estos límites; en ese caso aplican solo hasta donde la ley lo permita.", "Some laws don't allow these limits; where that is so, they apply only as far as the law allows.")}</li>
      </ul>

      <h2>{T("11. Cambios a estos términos", "11. Changes to these terms")}</h2>
      <p>{T(
        "Podemos cambiar estos términos. Cuando el cambio sea importante te avisamos en la app o por correo antes de que aplique, y la fecha de arriba cambia. Si sigues usando Loro después, aceptas los nuevos términos.",
        "We may change these terms. When a change matters we tell you in the app or by email before it applies, and the date above changes. If you keep using Loro after that, you accept the new terms.",
      )}</p>

      <h2>{T("12. Cómo encontrarnos", "12. How to reach us")}</h2>
      <p>
        {T("En la app: Más → Soporte.", "In the app: More → Support.")}
        {email && <> {T("Por correo:", "By email:")} <a href={`mailto:${email}`}>{email}</a>.</>}
      </p>

      <p className="muted small">
        <Link href={`/privacy${q}`}>{T("Privacidad", "Privacy")}</Link> · <Link href={`/support${q}`}>{T("Ayuda", "Support")}</Link>
      </p>
    </main>
  );
}
