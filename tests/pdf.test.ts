import { describe, expect, it } from "vitest";
import { inflateSync } from "node:zlib";
import { PDFArray, PDFDocument, PDFRawStream } from "pdf-lib";
import { monogram, pdfSafe, renderPdf } from "@/lib/pdf";
import { sampleDoc } from "./fixtures";

// 1×1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");


/**
 * Every piece of text drawn on a page, in drawing order, each with where it starts: the page's own
 * drawing instructions, unpacked. The standard fonts' text is written as hex, one byte a letter.
 */
function drawn(pdf: PDFDocument, pageIndex = 0): { text: string; x: number; y: number; size: number }[] {
  const contents = pdf.getPage(pageIndex).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((r) => pdf.context.lookup(r)) : [contents];
  const out: { text: string; x: number; y: number; size: number }[] = [];
  for (const s of streams) {
    if (!(s instanceof PDFRawStream)) continue;
    const code = inflateSync(Buffer.from(s.contents)).toString("latin1");
    for (const m of code.matchAll(/ ([\d.]+) Tf\s+[\d.]+ TL\s+1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm\s+<([0-9A-Fa-f]*)> Tj/g))
      out.push({ size: Number(m[1]), x: Number(m[2]), y: Number(m[3]), text: Buffer.from(m[4], "hex").toString("latin1") });
  }
  return out;
}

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
  it("prints the job address under who it is for, wrapped inside its column, and nothing when there is none", async () => {
    const at = "12345 Old Georgetown Road, Apartment 1204, North Bethesda, MD 20852";
    const pdf = await PDFDocument.load(await renderPdf(sampleDoc({ jobAddress: at }), { logo: null, today: "2026-10-01" }));
    const texts = drawn(pdf);
    const all = texts.map((t) => t.text);
    const label = texts.find((t) => t.text === "DIRECCIÓN DEL TRABAJO")!;
    expect(label).toBeDefined();
    // The address, whole, on the lines right under its heading, in the "Para" column.
    const to = texts.find((t) => t.text === "PARA")!;
    const lines = texts.filter((t) => t.x === label.x && t.y < label.y && t.y > label.y - 60 && t.size === 9.5);
    expect(lines.map((l) => l.text).join(" ")).toBe(at);
    expect(lines.length).toBeGreaterThan(1);
    expect(label.x).toBe(to.x);
    expect(label.y).toBeLessThan(texts.find((t) => t.text === "(301) 555-0100")!.y);
    // Each line fits its column (156 points wide at this size), so it never runs under the amount card.
    const font = await (await PDFDocument.create()).embedFont("Helvetica");
    for (const l of lines) expect(font.widthOfTextAtSize(l.text, 9.5), l.text).toBeLessThanOrEqual(156);
    // The table starts below the last line of the address: nothing overlaps.
    const head = texts.find((t) => t.text === "DESCRIPCIÓN")!;
    expect(head.y).toBeLessThan(Math.min(...lines.map((l) => l.y)) - 12);

    // In English, and on an estimate.
    const en = drawn(await PDFDocument.load(await renderPdf(sampleDoc({ jobAddress: at, lang: "en", kind: "estimate" }), { logo: null, today: "2026-10-01" }))).map((t) => t.text);
    expect(en).toContain("JOB ADDRESS");
    expect(en.join(" ")).toContain("12345 Old Georgetown Road,");

    // No address: no heading, and the page is laid out exactly as before.
    const bare = drawn(await PDFDocument.load(await renderPdf(sampleDoc(), { logo: null, today: "2026-10-01" })));
    expect(bare.map((t) => t.text)).not.toContain("DIRECCIÓN DEL TRABAJO");
    expect(all.length).toBeGreaterThan(bare.length);
    expect(bare.find((t) => t.text === "DESCRIPCIÓN")!.y).toBeGreaterThan(head.y);
  });

  it("keeps even the longest address, 300 characters with no commas, inside the page", async () => {
    const at = "Avenida de los Insurgentes Sur Numero 1234567890 Departamento 45 ".repeat(5).slice(0, 300).trim();
    const pdf = await PDFDocument.load(await renderPdf(sampleDoc({ jobAddress: at }), { logo: null, today: "2026-10-01" }));
    const texts = drawn(pdf);
    const label = texts.find((t) => t.text === "DIRECCIÓN DEL TRABAJO")!;
    const head = texts.find((t) => t.text === "DESCRIPCIÓN")!;
    const lines = texts.filter((t) => t.x === label.x && t.y < label.y && t.y > head.y && t.size === 9.5);
    expect(lines.map((l) => l.text).join(" ")).toBe(at);
    expect(Math.min(...lines.map((l) => l.y))).toBeGreaterThan(head.y + 12);
    expect(pdf.getPageCount()).toBe(1);
  });
});
