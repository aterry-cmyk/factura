package com.loroai.app.docs

import com.loroai.app.data.*
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// The invoice sheet's rules, against the PDF template (lib/pdf.ts) and the spec in
// loro-invoice-look.md: what each piece says and which numbers it shows.

class PaperTest {
  private val es = Words(Lang.ES)
  private val en = Words(Lang.EN)
  private val inv = DocKind.INVOICE
  private val est = DocKind.ESTIMATE

  @Test
  fun theTitleTheNumberAndTheTag() {
    assertEquals(listOf("Factura", "Estimado"), listOf(PaperLogic.title(inv, es), PaperLogic.title(est, es)))
    assertEquals(listOf("Invoice", "Estimate"), listOf(PaperLogic.title(inv, en), PaperLogic.title(est, en)))
    assertEquals("Número F-0042", PaperLogic.numberLine("F-0042", es))
    assertEquals("Number F-0042", PaperLogic.numberLine("F-0042", en))

    assertEquals(PaperLogic.Tag("PAGADA", PaperLogic.TagTone.GOOD), PaperLogic.tag(DocStatus.PAID, es))
    assertEquals(PaperLogic.Tag("ANULADA", PaperLogic.TagTone.BAD), PaperLogic.tag(DocStatus.VOID, es))
    assertEquals("PAID", PaperLogic.tag(DocStatus.PAID, en)?.text)
    assertEquals("VOID", PaperLogic.tag(DocStatus.VOID, en)?.text)
    for (status in listOf(DocStatus.DRAFT, DocStatus.SENT, DocStatus.ACCEPTED)) assertNull("nothing for any other state", PaperLogic.tag(status, es))
  }

  @Test
  fun theInitialsOfABusinessWithoutALogo() {
    assertEquals("the first letters of its first two words", "PH", PaperLogic.monogram("Pintura Hernández LLC"))
    assertEquals("a one-word name gives its first two letters", "HE", PaperLogic.monogram("Hernandez"))
    assertEquals("accents stay", "ÁN", PaperLogic.monogram("ángel"))
    assertEquals("signs and spaces don't count", "JR", PaperLogic.monogram("  J&A   Roofing "))
    assertEquals("M2", PaperLogic.monogram("Mario 24/7 Plumbing"))
    assertEquals("one letter is one letter", "X", PaperLogic.monogram("X"))
    assertEquals("no name, no tile", "", PaperLogic.monogram(" – "))
  }

  @Test
  fun whoItIsFromAndWhoItIsFor() {
    assertEquals(listOf("De", "Para"), listOf(PaperLogic.fromLabel(es), PaperLogic.toLabel(es)))
    assertEquals("the only new words", listOf("From", "Bill to"), listOf(PaperLogic.fromLabel(en), PaperLogic.toLabel(en)))

    assertEquals(
      "the owner, the address, the phone as people write it, the email",
      listOf("José Hernández", "1200 Main St, Rockville, MD", "(301) 555-0199", "jose@pinturahernandez.com"),
      PaperLogic.fromLines(Sample.business),
    )
    assertEquals("what isn't filled in isn't there", listOf("(301) 555-0199"), PaperLogic.fromLines(Business(name = "Hernandez", phone = "+13015550199")))
    assertEquals(
      "the company reads darker than the email and the phone",
      listOf(PaperLogic.PartyLine("Restaurante La Esquina", ink = true), PaperLogic.PartyLine("maria@example.com"), PaperLogic.PartyLine("(301) 555-0100")),
      PaperLogic.toLines(Sample.customer),
    )
    assertTrue(PaperLogic.toLines(Customer(name = "Ana")).isEmpty())

    // An address breaks after a comma: the spaces inside each piece don't break.
    assertEquals("4821\u00A0Columbia\u00A0Pike, Arlington, VA\u00A022204", PaperLogic.commaBreaks("4821 Columbia Pike, Arlington, VA 22204"))
    assertEquals("a line without commas is left alone", "José Hernández", PaperLogic.commaBreaks("José Hernández"))
    assertEquals("an email is never touched", "a,b@example.com", PaperLogic.commaBreaks("a,b@example.com"))
    val long = "Edificio Torre Empresarial del Norte Piso 14, Rockville"
    assertEquals("a piece too long for one line keeps its own breaks", long, PaperLogic.commaBreaks(long))
  }

  @Test
  fun theAmountCard() {
    assertEquals("TOTAL A PAGAR", PaperLogic.cardLabel(inv, DocStatus.SENT, es))
    assertEquals("a draft is still to pay", "TOTAL A PAGAR", PaperLogic.cardLabel(inv, DocStatus.DRAFT, es))
    assertEquals("TOTAL", PaperLogic.cardLabel(est, DocStatus.SENT, es))
    assertEquals("PAGADA", PaperLogic.cardLabel(inv, DocStatus.PAID, es))
    assertEquals(listOf("AMOUNT DUE", "TOTAL", "PAID"), listOf(PaperLogic.cardLabel(inv, DocStatus.SENT, en), PaperLogic.cardLabel(est, DocStatus.ACCEPTED, en), PaperLogic.cardLabel(inv, DocStatus.PAID, en)))

    assertEquals("no late charge: the total", 135_000, PaperLogic.dueCents(Sample.detail))
    assertEquals("with one: the total plus the charge", 145_600, PaperLogic.dueCents(Sample.detailLate))
    assertEquals(2_500, PaperLogic.late(Sample.detailLate))
    val paid = Sample.detailLate.copy(doc = Sample.detailLate.doc.copy(status = DocStatus.PAID))
    assertEquals("a paid invoice owes no late charge", listOf(0, 143_100), listOf(PaperLogic.late(paid), PaperLogic.dueCents(paid)))
    val void = Sample.detailLate.copy(doc = Sample.detailLate.doc.copy(status = DocStatus.VOID))
    assertEquals("nor a void one", 0, PaperLogic.late(void))
    val estimate = Sample.detailLate.copy(doc = Sample.detailLate.doc.copy(kind = est))
    assertEquals("nor an estimate", 0, PaperLogic.late(estimate))

    assertEquals("short dates, with the year", listOf("Fecha" to "20 dic 2026", "Vence" to "4 ene 2027"), PaperLogic.dateRows(Sample.doc, es))
    assertEquals(listOf("Date" to "Dec 20, 2026", "Valid until" to "Jan 31, 2027"), PaperLogic.dateRows(Sample.detailLong.doc, en))
    assertEquals("7 ene 2027", Dates.shortYear("2027-01-07", Lang.ES))
    assertEquals("Jan 7, 2027", Dates.shortYear("2027-01-07T10:00:00Z", Lang.EN))
    assertEquals("a date that can't be read is shown as it came", "pronto", Dates.shortYear("pronto", Lang.ES))
  }

  @Test
  fun theLinesAndTheSums() {
    assertEquals(listOf("DESCRIPCIÓN", "IMPORTE"), listOf(PaperLogic.descriptionLabel(es), PaperLogic.amountLabel(es)))
    assertEquals(listOf("DESCRIPTION", "AMOUNT"), listOf(PaperLogic.descriptionLabel(en), PaperLogic.amountLabel(en)))

    assertEquals("no tax, no late charge: only the subtotal above the band", listOf(PaperLogic.SumRow("Subtotal", 135_000)), PaperLogic.sumRows(Sample.detail, es))
    assertEquals(
      "with tax and a late charge: the total in bold, then the charge",
      listOf(
        PaperLogic.SumRow("Subtotal", 135_000), PaperLogic.SumRow("Impuesto (6% MD)", 8_100),
        PaperLogic.SumRow("Total", 143_100, strong = true), PaperLogic.SumRow("Recargo por pago tardío", 2_500),
      ),
      PaperLogic.sumRows(Sample.detailLate, es),
    )
    assertEquals("Late fee", PaperLogic.sumRows(Sample.detailLate, en).last().label)

    assertEquals("Total a pagar", PaperLogic.bandLabel(inv, DocStatus.SENT, es))
    assertEquals("Amount due", PaperLogic.bandLabel(inv, DocStatus.DRAFT, en))
    assertEquals("once paid it is just the total", "Total", PaperLogic.bandLabel(inv, DocStatus.PAID, es))
    assertEquals("an estimate has nothing to pay yet", "Total", PaperLogic.bandLabel(est, DocStatus.SENT, es))
  }

  @Test
  fun whatComesAfterTheSums() {
    val late = PaperLogic.sections(Sample.detailLate.doc, es)
    assertEquals(listOf("CÓMO PAGAR", "RECARGO POR PAGO TARDÍO", "NOTAS"), late.map { it.label })
    assertEquals(listOf("Zelle: 3015550199", "Efectivo"), late[0].lines)
    assertEquals(listOf("Recargo de \$25.00 si se paga más de 5 días después del vencimiento."), late[1].lines)
    assertEquals(listOf("Garantía de 1 año en mano de obra."), late[2].lines)
    assertEquals(listOf("HOW TO PAY", "LATE FEE", "NOTES"), PaperLogic.sections(Sample.detailLate.doc, en).map { it.label })

    assertEquals("no late charge, no terms", listOf("CÓMO PAGAR", "NOTAS"), PaperLogic.sections(Sample.doc, es).map { it.label })
    assertEquals("an estimate never carries late-charge terms", listOf("CÓMO PAGAR"), PaperLogic.sections(Sample.detailLate.doc.copy(kind = est, notes = "  "), es).map { it.label })
    assertTrue("nothing to say, nothing shown", PaperLogic.sections(Doc(), es).isEmpty())

    assertEquals("¡Gracias por su preferencia!", PaperLogic.thankYou(es))
    assertEquals("Thank you for your business!", PaperLogic.thankYou(en))
  }

  @Test
  fun theSamplesThePicturesUseAddUp() {
    for (detail in listOf(Sample.detail, Sample.detailLate, Sample.detailPaid, Sample.detailLong)) {
      val doc = detail.doc
      assertEquals("${doc.number}: the lines add up to the subtotal", doc.subtotalCents, doc.items.sumOf { it.totalCents })
      assertEquals("${doc.number}: subtotal and tax make the total", doc.totalCents, doc.subtotalCents + doc.taxCents)
    }
    assertEquals("PH", PaperLogic.monogram(Sample.detailLate.doc.business.name))
    assertEquals("HE", PaperLogic.monogram(Sample.detailPaid.doc.business.name))
  }

  @Test
  fun theLogoIsAskedForOnlyWhenThereIsOne() = runTest {
    class LogoServer(private val base: SampleService = SampleService()) : LoroService by base {
      var asked = 0
      var fails: ApiError? = null
      override suspend fun logo(): ByteArray? {
        asked += 1
        fails?.let { throw it }
        return byteArrayOf(1, 2, 3)
      }
    }
    val server = LogoServer()
    val without = DocumentModel(id = "d1", service = server, lang = Lang.ES, explain = { "x" }, detail = Sample.detail)
    without.loadLogo()
    assertEquals("a business without a logo is never asked for it", 0, server.asked)
    assertNull(without.logo)

    val with = DocumentModel(id = "d1", service = server, lang = Lang.ES, explain = { "x" }, detail = Sample.detail, hasLogo = true)
    with.loadLogo()
    with.loadLogo()
    assertEquals("asked once", 1, server.asked)
    assertArrayEquals(byteArrayOf(1, 2, 3), with.logo)

    server.fails = ApiError.offline()
    val offline = DocumentModel(id = "d1", service = server, lang = Lang.ES, explain = { "x" }, detail = Sample.detail, hasLogo = true)
    offline.loadLogo()
    assertNull("a logo that doesn't come is no error: the initials stand in", offline.logo)
    assertNull(offline.notice)
    assertNull("the sample stand-in has no logo", SampleService().logo())
  }
}
