import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { monogram, pdfSafe, renderPdf } from "@/lib/pdf";
import { sampleDoc } from "./fixtures";

// 1×1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");


describe("pdf", () => {
  it("keeps Spanish and replaces what the standard fonts can't draw", () => {
    expect(pdfSafe("Peña ¿Cuánto? ¡Sí! — «ok»")).toBe("Peña ¿Cuánto? ¡Sí! — «ok»");
    expect(pdfSafe("🎨 ą ő x")).toBe("? a o x");
  });

  it("renders a letter-size invoice with a logo", async () => {
    const bytes = await renderPdf(sampleDoc(), { logo: { bytes: PNG, type: "image/png" }, today: "2026-10-01" });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(pdf.getTitle()).toBe("Factura F-0001");
  });

  it("draws a line's professional sentences under its title", async () => {
    const item = { description: "Wall Painting Services", quantity: 1, unitPriceCents: 20000, source: "said" as const };
    const detail = "Provided professional wall painting services, including surface preparation, paint application and finishing work to achieve a clean, uniform, professionally finished appearance.";
    const plain = await renderPdf(sampleDoc({ items: Array.from({ length: 30 }, () => item) }), { logo: null, today: "2026-12-24" });
    const detailed = await renderPdf(sampleDoc({ items: Array.from({ length: 30 }, () => ({ ...item, detail })) }), { logo: null, today: "2026-12-24" });
    // The sentences take room: the same thirty lines need more pages with them than without.
    expect((await PDFDocument.load(detailed)).getPageCount()).toBeGreaterThan((await PDFDocument.load(plain)).getPageCount());
  });

  it("flows long invoices onto more pages and survives a broken logo", async () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ description: `Concepto ${i + 1} con una descripción bastante larga para que ocupe dos líneas en la tabla de conceptos`, quantity: 1, unitPriceCents: 1000, source: "typed" as const }));
    const bytes = await renderPdf(sampleDoc({ items, lang: "en", status: "paid" }), { logo: { bytes: Buffer.from("nope"), type: "image/png" }, today: "2026-12-01" });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(2);
  });

  it("gives a business with no logo its initials", () => {
    expect(monogram("Pintura Hernández LLC")).toBe("PH");
    expect(monogram("Robert")).toBe("RO");
    expect(monogram("  ")).toBe("");
    expect(monogram("🎨 Ñandú & Co.")).toBe("ÑC");
  });

  it("puts a link a phone can tap on an invoice still to pay, and none once it is paid", async () => {
    const before = process.env.APP_URL;
    process.env.APP_URL = "https://loro.example";
    try {
      const links = async (over: Parameters<typeof sampleDoc>[0]) => {
        const pdf = await PDFDocument.load(await renderPdf(sampleDoc(over), { logo: null, today: "2026-10-01" }));
        return (pdf.getPage(0).node.Annots()?.asArray() ?? []).map((a) => String(pdf.context.lookup(a)));
      };
      const open = await links({});
      expect(open).toHaveLength(1);
      expect(open[0]).toContain("https://loro.example/i/abcdefghijklmnopqrstuvwx#pagar");
      expect(await links({ status: "paid" })).toHaveLength(0);
      expect(await links({ kind: "estimate" })).toHaveLength(0);
    } finally {
      if (before === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = before;
    }
  });

  it("keeps an everyday invoice on one page, late charge, notes and all", async () => {
    const detail = "Preparación de superficies, resane de grietas y aplicación de dos manos de pintura acrílica en paredes y techo.";
    const items = Array.from({ length: 4 }, (_, i) => ({ description: `Trabajo ${i + 1}`, detail, quantity: 1, unitPriceCents: 50000, source: "said" as const }));
    const bytes = await renderPdf(sampleDoc({ items, dueDate: "2026-09-01" }), { logo: { bytes: PNG, type: "image/png" }, today: "2026-12-25" });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
