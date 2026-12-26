import { PDFDocument, PDFString, StandardFonts, rgb, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import { dict } from "./i18n";
import { amountDueCents, formatMoney, lateFeeCents, lineTotalCents } from "./money";
import type { Doc } from "./types";
import { businessLines, docTitle, lateFeeTerms, paymentLines, publicUrl } from "./document-text";
import { displayPhone } from "./validate";

// The standard PDF fonts only know Windows-1252. Spanish (á é í ó ú ñ ü ¿ ¡) is all in it;
// anything else is folded to its plain letter, or "?" — never a crash on a customer's name.
const CP1252_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
export function pdfSafe(text: string): string {
  return Array.from(text.replace(/[   ]/g, " "))
    .map((ch) => {
      const c = ch.charCodeAt(0);
      if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || CP1252_EXTRA.includes(ch)) return ch;
      if (ch === "\n" || ch === "\t") return " ";
      const folded = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
      return folded && folded !== ch && /^[\x20-\x7e]+$/.test(folded) ? folded : "?";
    })
    .join("");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of pdfSafe(text).split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      // A single word longer than the line (a long email or link) is cut, not overflowed.
      let w = word;
      while (font.widthOfTextAtSize(w, size) > width && w.length > 1) {
        let cut = w.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > width) cut--;
        out.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
}

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const INK = hex("#1a1f24");
const MUTED = hex("#667085");
const RULE = hex("#e3e7ec");
const SOFT = hex("#f3f5f7");
/** Loro's ink green: the one colour on the page (top bar, the amount card, the total). */
const ACCENT = hex("#14261d");
const ON_ACCENT = hex("#ffffff");
const ON_ACCENT_SOFT = hex("#b9c9bf");
const GOOD = hex("#087a14");
const GOOD_SOFT = hex("#e6f5e4");
const BAD = hex("#b3261e");
const BAD_SOFT = hex("#fdecea");

const W = 612;
const H = 792;
const M = 46;
/** Nothing is drawn below this line except the footer. */
const FLOOR = 56;

/** An address breaks after a comma when it has to break: "4821 Columbia Pike," / "Arlington, VA 22204". */
function wrapAtCommas(text: string, font: PDFFont, size: number, width: number): string[] {
  const parts = pdfSafe(text).split(/,\s+/).filter(Boolean);
  const fits = (l: string) => font.widthOfTextAtSize(l, size) <= width;
  // Street on one line, city and state on the next, when that is all it takes.
  if (parts.length > 1 && !fits(parts.join(", ")) && fits(`${parts[0]},`) && fits(parts.slice(1).join(", ")))
    return [`${parts[0]},`, parts.slice(1).join(", ")];
  const lines: string[] = [];
  let line = "";
  parts.forEach((part, i) => {
    const piece = i < parts.length - 1 ? `${part},` : part;
    const next = line ? `${line} ${piece}` : piece;
    if (!line || font.widthOfTextAtSize(next, size) <= width) line = next;
    else {
      lines.push(line);
      line = piece;
    }
  });
  if (line) lines.push(line);
  return lines.flatMap((l) => wrap(l, font, size, width));
}

/** "16 oct 2026" / "Oct 16, 2026": the short date for tight places. */
function shortDate(iso: string, lang: Doc["lang"]): string {
  return new Intl.DateTimeFormat(lang === "es" ? "es-US" : "en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })
    .format(new Date(`${iso}T00:00:00Z`));
}

/** Two letters for a business with no logo: "Pintura Hernández LLC" → "PH". */
export function monogram(name: string): string {
  const words = name.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "").slice(0, 2);
  return pdfSafe(letters.toUpperCase()).replace(/\?/g, "");
}

export async function renderPdf(
  doc: Doc,
  opts: { logo?: { bytes: Buffer; type: string } | null; today: string },
): Promise<Uint8Array> {
  const t = dict(doc.lang);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${docTitle(doc)} ${doc.number}`);
  pdf.setAuthor(pdfSafe(doc.business.name));
  pdf.setCreator("Loro AI");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H;

  const widthOf = (s: string, size: number, f = font) => f.widthOfTextAtSize(pdfSafe(s), size);
  const text = (s: string, x: number, yy: number, size = 10, f = font, color = INK) =>
    page.drawText(pdfSafe(s), { x, y: yy, size, font: f, color });
  const right = (s: string, xRight: number, yy: number, size = 10, f = font, color = INK) =>
    text(s, xRight - widthOf(s, size, f), yy, size, f, color);
  /** A rounded box; (x, top) is its top-left corner. */
  const box = (x: number, top: number, w: number, h: number, r: number, color: ReturnType<typeof rgb>) =>
    page.drawSvgPath(
      `M ${r},0 H ${w - r} Q ${w},0 ${w},${r} V ${h - r} Q ${w},${h} ${w - r},${h} H ${r} Q 0,${h} 0,${h - r} V ${r} Q 0,0 ${r},0 Z`,
      { x, y: top, color },
    );
  const rule = (yy: number, x1 = M, x2 = W - M) =>
    page.drawLine({ start: { x: x1, y: yy }, end: { x: x2, y: yy }, thickness: 0.6, color: RULE });
  const label = (s: string, x: number, yy: number, color = MUTED) => text(s.toUpperCase(), x, yy, 7.5, bold, color);

  const title = docTitle(doc);
  const paid = doc.status === "paid";
  const late = doc.kind === "invoice" && !paid && doc.status !== "void" ? lateFeeCents(doc, opts.today) : 0;
  const dueCents = late > 0 ? amountDueCents(doc, opts.today) : doc.totalCents;

  // ── The top of the first page: colour bar, title and number on the left, logo on the right.
  page.drawRectangle({ x: 0, y: H - 7, width: W, height: 7, color: ACCENT });
  const top = H - 44;
  text(title, M, top - 26, 30, bold);
  const numberLine = `${t.number} ${doc.number}`;
  text(numberLine, M, top - 46, 10.5, font, MUTED);
  const pill = paid ? { s: t.statusPaid, fg: GOOD, bg: GOOD_SOFT } : doc.status === "void" ? { s: t.statusVoid, fg: BAD, bg: BAD_SOFT } : null;
  if (pill) {
    const s = pill.s.toUpperCase();
    const px = M + widthOf(numberLine, 10.5) + 10;
    box(px, top - 35, widthOf(s, 7.5, bold) + 14, 15, 7.5, pill.bg);
    text(s, px + 7, top - 45.2, 7.5, bold, pill.fg);
  }

  let logo: PDFImage | null = null;
  if (opts.logo) {
    try {
      logo = opts.logo.type === "image/png" ? await pdf.embedPng(opts.logo.bytes) : await pdf.embedJpg(opts.logo.bytes);
    } catch {
      logo = null; // A logo that can't be read is left off rather than failing the invoice.
    }
  }
  const MARK = 58;
  if (logo) {
    const scale = Math.min(170 / logo.width, MARK / logo.height);
    const w = logo.width * scale;
    const h = logo.height * scale;
    page.drawImage(logo, { x: W - M - w, y: top - h, width: w, height: h });
  } else {
    // No logo: the business's initials on a tile, so the page still has a mark.
    const letters = monogram(doc.business.name);
    if (letters) {
      box(W - M - MARK, top, MARK, MARK, 12, ACCENT);
      const size = 24;
      text(letters, W - M - MARK / 2 - widthOf(letters, size, bold) / 2, top - MARK / 2 - size * 0.35, size, bold, ON_ACCENT);
    }
  }
  y = top - MARK - 18;
  rule(y);
  y -= 22;

  // ── From, bill to, and the card with the amount.
  const CARD_W = 172;
  const cardX = W - M - CARD_W;
  const colW = (cardX - M - 36) / 2;
  const col2 = M + colW + 18;
  const party = (x: number, heading: string, name: string, lines: { s: string; ink?: boolean }[]): number => {
    let yy = y;
    label(heading, x, yy);
    yy -= 16;
    for (const l of wrap(name, bold, 11.5, colW)) {
      text(l, x, yy, 11.5, bold);
      yy -= 14.5;
    }
    yy -= 1;
    for (const line of lines)
      for (const l of wrapAtCommas(line.s, font, 9.5, colW)) {
        text(l, x, yy, 9.5, font, line.ink ? INK : MUTED);
        yy -= 12.8;
      }
    return yy;
  };
  const b = doc.business;
  const c = doc.customer;
  const fromBottom = party(M, t.billFrom, b.name, [b.ownerName, ...businessLines(doc)].filter(Boolean).map((s) => ({ s })));
  const toBottom = party(col2, t.billTo, c.name, [
    ...(c.company ? [{ s: c.company, ink: true }] : []),
    ...[c.email, c.phone ? displayPhone(c.phone) : ""].filter(Boolean).map((s) => ({ s })),
  ]);

  const CARD_H = 96;
  const cardTop = y + 10;
  box(cardX, cardTop, CARD_W, CARD_H, 10, ACCENT);
  label(paid ? t.statusPaid : doc.kind === "invoice" ? t.amountDue : t.total, cardX + 14, cardTop - 20, ON_ACCENT_SOFT);
  const amount = formatMoney(dueCents, doc.lang);
  let amountSize = 23;
  while (amountSize > 12 && widthOf(amount, amountSize, bold) > CARD_W - 28) amountSize -= 0.5;
  text(amount, cardX + 14, cardTop - 46, amountSize, bold, ON_ACCENT);
  page.drawLine({ start: { x: cardX + 14, y: cardTop - 57 }, end: { x: cardX + CARD_W - 14, y: cardTop - 57 }, thickness: 0.5, color: hex("#3a5145") });
  const dates: [string, string][] = [
    [t.issued, shortDate(doc.issueDate, doc.lang)],
    [doc.kind === "invoice" ? t.due : t.validUntil, shortDate(doc.dueDate, doc.lang)],
  ];
  dates.forEach(([k, v], i) => {
    const yy = cardTop - 71 - i * 13.5;
    text(k, cardX + 14, yy, 8.5, font, ON_ACCENT_SOFT);
    right(v, cardX + CARD_W - 14, yy, 8.5, bold, ON_ACCENT);
  });
  y = Math.min(fromBottom, toBottom, cardTop - CARD_H - 4) - 16;

  // ── The lines.
  const padX = 10;
  const colAmt = W - M - padX;
  const colPrice = colAmt - 92;
  const colQty = colPrice - 84;
  const descWidth = colQty - 44 - (M + padX);
  const tableHead = () => {
    box(M, y, W - 2 * M, 24, 6, SOFT);
    label(t.description, M + padX, y - 15);
    const head = (s: string, xr: number) => text(s.toUpperCase(), xr - widthOf(s.toUpperCase(), 7.5, bold), y - 15, 7.5, bold, MUTED);
    head(t.quantity, colQty);
    head(t.price, colPrice);
    head(t.amount, colAmt);
    y -= 24;
  };
  /** A new page carries who and what at the top, small, so a loose sheet still says whose it is. */
  const nextPage = (withTable: boolean) => {
    page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 7, width: W, height: 7, color: ACCENT });
    y = H - 40;
    text(b.name, M, y, 9, bold);
    right(`${title} ${doc.number}`, W - M, y, 9, font, MUTED);
    y -= 14;
    if (withTable) tableHead();
    else {
      rule(y + 4);
      y -= 14;
    }
  };
  const ensure = (needed: number, withTable = false) => {
    if (y - needed < FLOOR) nextPage(withTable);
  };

  tableHead();
  for (const item of doc.items) {
    // With a detail the description is its title (bold), and the sentences sit under it, smaller.
    const detail = item.detail?.trim() ?? "";
    const lines = wrap(item.description, detail ? bold : font, 10.5, descWidth);
    const more = detail ? wrap(detail, font, 9, descWidth) : [];
    const height = 12 + lines.length * 13.5 + (more.length ? 2 + more.length * 12.2 : 0) + 6;
    ensure(height, true);
    const first = y - 17.5;
    lines.forEach((l, i) => text(l, M + padX, first - i * 13.5, 10.5, detail ? bold : font));
    const moreTop = first - lines.length * 13.5 - 2;
    more.forEach((l, i) => text(l, M + padX, moreTop - i * 12.2, 9, font, MUTED));
    right(String(item.quantity), colQty, first, 10.5);
    right(formatMoney(item.unitPriceCents, doc.lang), colPrice, first, 10.5);
    right(formatMoney(lineTotalCents(item), doc.lang), colAmt, first, 10.5, bold);
    y -= height;
    rule(y);
  }

  // ── Totals on the right, how to pay beside them on the left.
  const TOT_W = 224;
  const totX = W - M - TOT_W;
  const rows: [string, string, boolean][] = [[t.subtotal, formatMoney(doc.subtotalCents, doc.lang), false]];
  if (doc.taxCents > 0) rows.push([`${t.tax} (${doc.taxRate}%${doc.state ? ` ${doc.state}` : ""})`, formatMoney(doc.taxCents, doc.lang), false]);
  if (late > 0) {
    rows.push([t.total, formatMoney(doc.totalCents, doc.lang), true]);
    rows.push([t.lateCharge, formatMoney(late, doc.lang), false]);
  }
  const band = doc.kind === "invoice" && !paid ? t.amountDue : t.total;
  const totalsHeight = 14 + rows.length * 17 + 6 + 30;

  // An invoice still to pay carries the link to its page, where the client sees it and picks how to pay.
  const base = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  const online = doc.kind === "invoice" && !paid && doc.status !== "void" && base ? `${publicUrl(doc, base)}#pagar` : "";
  const onlineLabel = doc.lang === "es" ? "Ver y pagar en línea" : "View and pay online";
  const payW = totX - M - 28;
  const payLines = paymentLines(doc).flatMap((l) => wrap(l, font, 9.5, payW));
  const LINK_H = 46;
  const payHeight = payLines.length || online ? 14 + 16 + (online ? LINK_H : 0) + payLines.length * 13.2 : 0;
  const beside = payHeight <= Math.max(totalsHeight, 150);

  ensure(Math.max(totalsHeight, beside ? payHeight : 0) + 8);
  const blockTop = y;
  let ty = blockTop - 22;
  for (const [k, v, strong] of rows) {
    text(k, totX + padX, ty, 10, strong ? bold : font, strong ? INK : MUTED);
    right(v, colAmt, ty, 10, strong ? bold : font);
    ty -= 17;
  }
  box(totX, ty + 8, TOT_W, 30, 6, ACCENT);
  text(band, totX + padX, ty - 11.5, 11, bold, ON_ACCENT);
  right(formatMoney(dueCents, doc.lang), colAmt, ty - 12, 12.5, bold, ON_ACCENT);
  const totalsBottom = ty + 8 - 30;

  const payBlock = (x: number, yy: number): number => {
    label(t.howToPay, x, yy);
    yy -= 12;
    if (online) {
      // A button a phone can tap, and the address under it for whoever prints the page.
      const bw = widthOf(onlineLabel, 9.5, bold) + 26;
      box(x, yy, bw, 22, 11, GOOD);
      text(onlineLabel, x + 13, yy - 14.5, 9.5, bold, ON_ACCENT);
      const annot = pdf.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, yy - 22, x + bw, yy], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(online) } });
      page.node.addAnnot(pdf.context.register(annot));
      let u = online.replace(/^https?:\/\//, "");
      while (u.length > 8 && widthOf(u, 7.5) > payW) u = u.slice(0, -1);
      text(u, x, yy - 34, 7.5, font, MUTED);
      yy -= LINK_H;
    }
    yy -= 4;
    for (const l of payLines) {
      text(l, x, yy, 9.5);
      yy -= 13.2;
    }
    return yy;
  };
  if (payHeight && beside) y = Math.min(totalsBottom, payBlock(M, blockTop - 22)) - 18;
  else y = totalsBottom - 22;

  // ── What didn't fit beside the totals, the late-charge terms and the notes: full width.
  const block = (heading: string, lines: string[]) => {
    const wrapped = lines.flatMap((l) => wrap(l, font, 9.5, W - 2 * M));
    if (!wrapped.length) return;
    ensure(18 + Math.min(wrapped.length, 3) * 13.2);
    label(heading, M, y);
    y -= 16;
    for (const l of wrapped) {
      ensure(14);
      text(l, M, y, 9.5);
      y -= 13.2;
    }
    y -= 12;
  };
  if (payHeight && !beside) block(t.howToPay, [...(online ? [`${onlineLabel}: ${online}`] : []), ...paymentLines(doc)]);
  const terms = lateFeeTerms(doc);
  if (terms) block(t.lateCharge, [terms]);
  if (doc.notes) block(t.notes.replace(/\s*\(.*\)$/, ""), [doc.notes]);

  // The thank-you goes where there is room for it; it never takes a page of its own.
  if (y - 24 >= FLOOR) text(t.thankYou, M, y - 6, 11, bold, ACCENT);

  // ── Every page: whose document, which one, which page.
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    page = p;
    rule(44);
    text(`${b.name} · ${title} ${doc.number}`, M, 30, 8, font, MUTED);
    right(t.pageOf(i + 1, pages.length), W - M, 30, 8, font, MUTED);
  });
  return pdf.save();
}
