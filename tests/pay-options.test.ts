import { describe, expect, it } from "vitest";
import { payOptions } from "@/lib/pay-options";
import { emailContent } from "@/lib/deliver";
import { sampleDoc } from "./fixtures";

describe("the client's ways to pay", () => {
  const doc = sampleDoc({
    paymentMethods: {
      zelle: { enabled: true, handle: "301-555-0199" },
      venmo: { enabled: true, handle: "@Pintura-Hernandez" },
      card: { enabled: true, link: "https://square.link/u/abc" },
      bank: { enabled: true, details: "Banco X, ruta 123, cuenta 456" },
      check: { enabled: true, payableTo: "Pintura Hernández LLC" },
      cash: { enabled: true },
    },
  });

  it("gives each one its button: Venmo with the amount and note, the card link, copy for Zelle and the bank", () => {
    const o = payOptions(doc, 270300);
    expect(o.map((x) => x.key)).toEqual(["zelle", "venmo", "card", "bank", "check", "cash"]);
    expect(o[1].open?.url).toBe("https://venmo.com/Pintura-Hernandez?txn=pay&amount=2703.00&note=Factura%20F-0001");
    expect(o[2].open).toEqual({ label: "Pagar con tarjeta", url: "https://square.link/u/abc" });
    expect(o[0]).toMatchObject({ detail: "301-555-0199", copy: true });
    expect(o[0].how).toContain("$2,703.00");
    expect(o[3]).toMatchObject({ copy: true, detail: "Banco X, ruta 123, cuenta 456" });
  });

  it("leaves out what isn't set up, and a card link that isn't https", () => {
    expect(payOptions(sampleDoc({ paymentMethods: { card: { enabled: true, link: "http://x.com" }, cash: { enabled: true } } }), 100).map((x) => x.key)).toEqual(["cash"]);
  });

  it("the invoice email's button goes to the ways to pay, and lists them", () => {
    const c = emailContent(doc, "https://loro.test", { today: "2026-12-23" });
    expect(c.html).toContain("Ver y pagar la factura");
    expect(c.html).toContain(`https://loro.test/i/${doc.publicToken}#pagar`);
    expect(c.text).toContain("Formas de pago:");
    expect(c.text).toContain("- Venmo: @Pintura-Hernandez");
    const est = emailContent({ ...doc, kind: "estimate" }, "https://loro.test", { today: "2026-12-23" });
    expect(est.html).toContain("Ver en línea");
    expect(est.text).not.toContain("Formas de pago:");
  });
});
