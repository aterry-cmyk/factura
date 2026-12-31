import { describe, expect, it } from "vitest";
import { layout } from "@/lib/account-emails";
import { EMAIL_ITEMS, emailContent } from "@/lib/deliver";
import { sampleDoc } from "./fixtures";

const B = "https://loro.test";

describe("the email a client gets", () => {
  const doc = sampleDoc({ status: "sent" });

  it("shows the business, what is owed, the work line by line, and one button to pay", () => {
    const c = emailContent(doc, B, { today: "2026-10-02" });
    expect(c.html).toContain("<!doctype html>");
    // No logo: the business's initials; with one, its picture from the client's own link.
    expect(c.html).toContain(">PH</td>");
    expect(c.html).not.toContain("/logo");
    expect(emailContent(doc, B, { today: "2026-10-02", logo: true }).html).toContain(`src="${B}/i/${doc.publicToken}/logo"`);
    // The card and the lines add up from the document itself.
    expect(c.html).toContain("Total a pagar");
    expect(c.html).toContain("$2,703.00");
    expect(c.html).toContain("Materiales");
    expect(c.html).toContain("Impuesto (6%)");
    expect(c.html).toContain("$153.00");
    // The button goes where the plain-text version says.
    const href = `${B}/i/${doc.publicToken}#pagar`;
    expect(c.html).toContain(`href="${href}"`);
    expect(c.text).toContain(`Ver y pagar la factura: ${href}`);
    expect(c.html).toContain("El PDF va adjunto a este correo.");
    expect(c.html).toContain(`${B}/brand/icon-192.png`);
    expect(c.html).toContain("Enviado con Loro AI");
  });

  it("escapes every word that came from a person, and carries no script", () => {
    const nasty = sampleDoc({
      status: "sent",
      customer: { name: `Ana <script>alert(1)</script>`, company: "", email: "ana@example.com", phone: "" },
      business: { ...doc.business, name: `Pintura "H" & Hijos <b>` },
      items: [{ description: `Pintar <img src=x onerror=alert(1)>`, quantity: 1, unitPriceCents: 1000, source: "said" }],
      paymentMethods: { other: { enabled: true, text: `<a href="javascript:alert(1)">paga</a>` } },
    });
    const html = emailContent(nasty, B, { today: "2026-10-02" }).html;
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain(`<a href="javascript:`);
    expect(html).toContain("Ana &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Pintura &quot;H&quot; &amp; Hijos &lt;b&gt;");
  });

  it("says where the work is done in the card and the plain text, only when the document has an address", () => {
    const at = "12345 Old Georgetown Road, Apartment 1204, North Bethesda, MD 20852";
    const es = emailContent(sampleDoc({ status: "sent", jobAddress: at }), B, { today: "2026-10-02" });
    expect(es.html).toMatch(/>Trabajo en<\/td>\s*<td[^>]*>12345 Old Georgetown Road, Apartment 1204, North Bethesda, MD 20852<\/td>/);
    expect(es.text.split("\n")).toContain(`Trabajo en: ${at}`);
    const en = emailContent(sampleDoc({ status: "sent", lang: "en", kind: "estimate", jobAddress: at }), B, { today: "2026-10-02" });
    expect(en.html).toContain(">Job at</td>");
    expect(en.text).toContain(`Job at: ${at}`);
    // No address: no row and no line, in either version. Never a link to a map.
    const bare = emailContent(doc, B, { today: "2026-10-02" });
    expect(bare.html).not.toContain("Trabajo en");
    expect(bare.text).not.toContain("Trabajo en");
    expect(es.html).not.toContain("google.com/maps");
    // Escaped like every other word a person typed.
    const nasty = emailContent(sampleDoc({ status: "sent", jobAddress: `12 Oak St <script>alert(1)</script> & "Sons"` }), B, { today: "2026-10-02" }).html;
    expect(nasty).not.toMatch(/<script/i);
    expect(nasty).toContain("12 Oak St &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Sons&quot;");
  });

  it("tags a follow-up, shows the late charge once it applies, and says 'Venció'", () => {
    const soon = emailContent(doc, B, { followUp: "due_soon", today: "2026-10-15" }).html;
    expect(soon).toContain("Vence mañana");
    expect(soon).not.toContain("Recargo por pago tardío");
    const late = emailContent(doc, B, { followUp: "overdue", today: "2026-10-30" }).html;
    expect(late).toContain(">Vencida<");
    expect(late).toContain("Venció");
    expect(late).toContain("Recargo por pago tardío");
    expect(late).toContain("$2,728.00");
    // A first send has no tag.
    expect(emailContent(doc, B, { today: "2026-10-02" }).html).not.toMatch(/Vence mañana|>Vencida</);
  });

  it("lists a long job up to a limit and points to the PDF for the rest", () => {
    const items = Array.from({ length: EMAIL_ITEMS + 3 }, (_, i) => ({ description: `Trabajo ${i + 1}`, quantity: 2, unitPriceCents: 1000, source: "said" as const }));
    const html = emailContent(sampleDoc({ status: "sent", items }), B, { today: "2026-10-02" }).html;
    expect(html).toContain(`Trabajo ${EMAIL_ITEMS}`);
    expect(html).not.toContain(`Trabajo ${EMAIL_ITEMS + 1}<`);
    expect(html).toContain("y 3 más en el PDF adjunto");
    expect(html).toContain("2 × $10.00");
  });

  it("an estimate isn't owed: its total, 'valid until', no ways to pay; and no reply line without the business's email", () => {
    const est = emailContent(sampleDoc({ kind: "estimate", status: "sent", lang: "en", lateFee: { type: "none" }, business: { ...doc.business, email: "" } }), B, { today: "2026-10-02" });
    expect(est.html).toContain("Valid until");
    expect(est.html).toContain("View online");
    expect(est.html).not.toContain("Ways to pay");
    expect(est.html).not.toContain("Questions? Reply");
    expect(emailContent(doc, B, { today: "2026-10-02" }).html).toContain("¿Preguntas? Responda a este correo y le llega a Pintura Hernández LLC.");
  });
});

describe("the email Loro sends about an account", () => {
  it("has Loro on top, the first line as its title, one button and the links at the bottom", () => {
    const html = layout(["Hola Carlos,", "Pediste cambiar tu contraseña."], { label: "Cambiar mi contraseña", url: `${B}/reset?token=abc` }, ["El enlace dura 48 horas."], { base: `${B}/`, lang: "es" });
    expect(html).toContain(`src="${B}/brand/icon-192.png"`);
    expect(html).toContain("Hola Carlos,");
    expect(html).toContain(`href="${B}/reset?token=abc"`);
    expect(html).toContain(`href="${B}/support"`);
    expect(html).toContain(`href="${B}/terms"`);
    expect(html).not.toContain("loro-hola");
    // The welcome carries the parrot; English gets English links.
    const welcome = layout(["Hi Ana! Welcome to Loro AI.", "Tell me the job."], { label: "Open Loro", url: B }, [], { base: B, lang: "en", picture: true });
    expect(welcome).toContain(`${B}/brand/loro-hola-336.png`);
    expect(welcome).toContain("Privacy");
    expect(welcome).toContain(`${B}/terms?lang=en`);
  });
  it("escapes what a person wrote (a support message) and can take its own title", () => {
    const html = layout([`Dijo: <script>x</script> & "más"`], undefined, [], { base: B, title: "🛟 Soporte S-0001" });
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt; &amp; &quot;más&quot;");
    expect(html).toContain("🛟 Soporte S-0001");
  });
});
