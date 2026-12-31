package com.loroai.app.docs

import com.loroai.app.data.*

// The invoice sheet as plain rules, following the PDF template (lib/pdf.ts): what each piece
// says, in the document's own language, and which numbers it shows. Nothing here draws.

object PaperLogic {
  /** "Factura" / "Estimado": the sheet's title. */
  fun title(kind: DocKind, w: Words): String = if (kind == DocKind.INVOICE) w("Factura", "Invoice") else w("Estimado", "Estimate")

  /** "Número F-0042" under the title. */
  fun numberLine(number: String, w: Words): String = "${w("Número", "Number")} $number"

  /** The small tag beside the number: paid or void, nothing for any other state. */
  enum class TagTone { GOOD, BAD }
  data class Tag(val text: String, val tone: TagTone)

  fun tag(status: DocStatus, w: Words): Tag? = when (status) {
    DocStatus.PAID -> Tag(w("Pagada", "Paid").uppercase(), TagTone.GOOD)
    DocStatus.VOID -> Tag(w("Anulada", "Void").uppercase(), TagTone.BAD)
    else -> null
  }

  /**
   * Two letters for a business with no logo: "Pintura Hernández LLC" → "PH"; a one-word name gives
   * its first two letters. "" when the name has no letters or digits.
   */
  fun monogram(name: String): String {
    val words = name.split(Regex("\\s+")).map { word -> word.filter { it.isLetterOrDigit() } }.filter { it.isNotEmpty() }
    val letters = if (words.size > 1) "${first(words[0])}${first(words[1])}" else (words.firstOrNull() ?: "").let { it.substring(0, it.offsetByCodePoints(0, minOf(2, it.codePointCount(0, it.length)))) }
    return letters.uppercase()
  }

  /** A word's first letter, whole even when it takes two units. */
  private fun first(word: String): String = word.substring(0, word.offsetByCodePoints(0, 1))

  fun fromLabel(w: Words): String = w("De", "From")
  fun toLabel(w: Words): String = w("Para", "Bill to")

  /** Under the business's name: who, where and how to reach it. */
  fun fromLines(b: Business): List<String> = (listOf(b.ownerName) + DocsLogic.businessLines(b)).filter { it.isNotEmpty() }

  /** A line under the client's name; `ink` for the company, which reads darker than the rest. */
  data class PartyLine(val text: String, val ink: Boolean = false)

  fun toLines(c: Customer): List<PartyLine> {
    val lines = ArrayList<PartyLine>()
    if (c.company.isNotEmpty()) lines.add(PartyLine(c.company, ink = true))
    if (c.email.isNotEmpty()) lines.add(PartyLine(c.email))
    if (c.phone.isNotEmpty()) lines.add(PartyLine(Phone.pretty(c.phone)))
    return lines
  }

  // MARK: Where the work is done

  fun jobAddressLabel(w: Words): String = w("Dirección del trabajo", "Job address")

  /** The job's address as it is shown; "" when the document has none. */
  fun jobAddress(doc: Doc): String = doc.jobAddress.trim()

  /** "Agregar la dirección del trabajo": only while the document has none and can still be changed. */
  fun offersAddress(doc: Doc): Boolean = jobAddress(doc).isEmpty() && EditLogic.canEdit(doc.kind, doc.status)
  fun addAddress(w: Words): String = w("Agregar la dirección del trabajo", "Add the job address")
  fun openMap(w: Words): String = w("Abrir en Mapas", "Open in Maps")

  /** The address for the phone's own maps app, and for Google Maps on the web when there is none. */
  fun mapGeo(address: String): String = "geo:0,0?q=" + encoded(address)
  fun mapWeb(address: String): String = "https://www.google.com/maps/search/?api=1&query=" + encoded(address)

  private fun encoded(text: String): String = java.net.URLEncoder.encode(text.trim(), "UTF-8").replace("+", "%20")

  /**
   * An address that breaks after a comma: each piece between commas stays whole (its spaces are
   * made unbreakable) unless it is long enough to need its own line breaks.
   */
  fun commaBreaks(line: String): String {
    if (!line.contains(",") || line.contains("@")) return line
    return line.split(", ").joinToString(", ") { piece -> if (piece.length > 24) piece else piece.replace(" ", "\u00A0") }
  }

  /** The late charge that counts today: only on an invoice that is still to be paid. */
  fun late(detail: DocDetail): Int {
    val doc = detail.doc
    return if (doc.kind == DocKind.INVOICE && doc.status != DocStatus.PAID && doc.status != DocStatus.VOID) maxOf(0, detail.lateFeeCents) else 0
  }

  /** The amount on the card and in the band: the total, plus the late charge when there is one. */
  fun dueCents(detail: DocDetail): Int {
    val charge = late(detail)
    return if (charge > 0) detail.doc.totalCents + charge else detail.doc.totalCents
  }

  /** The card's small label: "TOTAL A PAGAR" on an invoice to pay, "TOTAL" on an estimate, "PAGADA" when paid. */
  fun cardLabel(kind: DocKind, status: DocStatus, w: Words): String = when {
    status == DocStatus.PAID -> w("Pagada", "Paid")
    kind == DocKind.INVOICE -> w("Total a pagar", "Amount due")
    else -> w("Total", "Total")
  }.uppercase()

  /** The two dates on the card, short: "25 dic 2026". */
  fun dateRows(doc: Doc, w: Words): List<Pair<String, String>> = listOf(
    w("Fecha", "Date") to Dates.shortYear(doc.issueDate, w.lang),
    (if (doc.kind == DocKind.INVOICE) w("Vence", "Due") else w("Válido hasta", "Valid until")) to Dates.shortYear(doc.dueDate, w.lang),
  )

  /** The words over the lines. On a phone the quantity and price sit under each description. */
  fun descriptionLabel(w: Words): String = w("Descripción", "Description").uppercase()
  fun amountLabel(w: Words): String = w("Importe", "Amount").uppercase()

  /** A row above the band. `strong` is the total before a late charge. */
  data class SumRow(val label: String, val cents: Int, val strong: Boolean = false)

  fun sumRows(detail: DocDetail, w: Words): List<SumRow> {
    val doc = detail.doc
    val rows = ArrayList<SumRow>()
    rows.add(SumRow(w("Subtotal", "Subtotal"), doc.subtotalCents))
    if (doc.taxCents > 0) rows.add(SumRow(DocsLogic.taxLabel(doc.taxRate, doc.state, w.lang), doc.taxCents))
    val charge = late(detail)
    if (charge > 0) {
      rows.add(SumRow(w("Total", "Total"), doc.totalCents, strong = true))
      rows.add(SumRow(w("Recargo por pago tardío", "Late fee"), charge))
    }
    return rows
  }

  /** The band's words: "Total a pagar" on an invoice still to pay, "Total" on an estimate or once paid. */
  fun bandLabel(kind: DocKind, status: DocStatus, w: Words): String =
    if (kind == DocKind.INVOICE && status != DocStatus.PAID) w("Total a pagar", "Amount due") else w("Total", "Total")

  /** What comes after the sums: how to pay, the late-charge terms, the notes. Empty ones are left out. */
  data class Section(val label: String, val lines: List<String>)

  fun sections(doc: Doc, w: Words): List<Section> {
    val out = ArrayList<Section>()
    val pay = DocsLogic.paymentLines(doc.paymentMethods, w.lang)
    if (pay.isNotEmpty()) out.add(Section(w("Cómo pagar", "How to pay").uppercase(), pay))
    val terms = DocsLogic.lateFeeTerms(doc.lateFee, doc.kind, w.lang)
    if (terms.isNotEmpty()) out.add(Section(w("Recargo por pago tardío", "Late fee").uppercase(), listOf(terms)))
    val notes = doc.notes.trim()
    if (notes.isNotEmpty()) out.add(Section(w("Notas", "Notes").uppercase(), listOf(notes)))
    return out
  }

  fun thankYou(w: Words): String = w("¡Gracias por su preferencia!", "Thank you for your business!")
}
