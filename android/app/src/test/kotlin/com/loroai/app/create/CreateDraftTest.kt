package com.loroai.app.create

import com.loroai.app.data.Customer
import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.LateFee
import com.loroai.app.data.LineItem
import com.loroai.app.data.LoroJson
import com.loroai.app.data.Money
import com.loroai.app.data.NewDocument
import com.loroai.app.data.ParsedRequest
import com.loroai.app.data.PaymentMethods
import com.loroai.app.data.PriceDraft
import com.loroai.app.data.PriceSource
import com.loroai.app.data.PriceUnit
import com.loroai.app.data.Sample
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// The draft being put together, held to the iPhone app's checks
// (native/Sources/LoroChecks/CreateChecks.swift: `createDraftChecks`, `createDetailChecks`; and the
// rule half of `reviewPriceChecks` in PricesChecks.swift).

class CreateDraftTest {
  private val r = CreateRules
  private val es = Lang.ES
  private val en = Lang.EN
  private val settings = Sample.settings.copy(taxEnabled = true, taxRate = 8.875, lateFee = LateFee.Flat(amountCents = 2500, graceDays = 5))

  /** A complete draft: nothing stops it from being saved. */
  private val good = CreateDraft(Sample.settings, es).let {
    it.copy(customer = it.customer.copy(name = "Juan"), lines = listOf(CreateDraft.Line(description = "Pintar la cocina", quantity = "1", price = "2,200")))
  }

  private fun problems(change: (CreateDraft) -> CreateDraft): List<String> = r.validate(change(good))

  private fun firstLine(d: CreateDraft, change: (CreateDraft.Line) -> CreateDraft.Line): CreateDraft = d.withLine(d.lines[0].id, change)

  // Terms come from the saved settings.
  @Test
  fun termsComeFromSettings() {
    val d = CreateDraft(settings, en)
    assertEquals("a new draft is an invoice", DocKind.INVOICE, d.kind)
    assertTrue("…with no lines", d.lines.isEmpty())
    assertEquals("…and no client", Customer(), d.customer)
    assertEquals("the state comes from settings", "MD", d.state)
    assertTrue(d.taxEnabled)
    assertEquals("8.875", d.taxRate)
    assertEquals(15, d.dueDays)
    assertEquals(7, d.reminderDays)
    assertEquals("the late fee comes from settings", LateFee.Flat(amountCents = 2500, graceDays = 5), d.lateFee)
    assertEquals("the ways to pay come from settings", settings.paymentMethods, d.payment)
    assertEquals("the business snapshot", settings.business, d.business)
    assertEquals("the app's language for the document", en, d.docLang)
    assertEquals("no saved rate leaves the field empty", "", CreateDraft(Sample.settings, es).taxRate)
  }

  // What Loro understood goes on the draft.
  @Test
  fun whatLoroUnderstood() {
    var d = CreateDraft(settings, en).applied(Sample.parsed, chosenKind = null)
    assertEquals(DocKind.INVOICE, d.kind)
    assertEquals("María", d.customer.name)
    assertEquals(2, d.lines.size)
    assertEquals("1", d.lines[0].quantity)
    assertEquals("450", d.lines[0].price)
    assertEquals(PriceSource.SAID, d.lines[0].source)
    assertTrue("apply: a said price is confirmed", d.lines[0].confirmed)
    assertEquals("120", d.lines[1].price)
    assertEquals(PriceSource.SUGGESTED, d.lines[1].source)
    assertFalse("apply: a fresh suggestion isn't confirmed", d.lines[1].confirmed)
    assertTrue(d.lines[1].needsConfirm)
    assertEquals("apply: keeps why it was suggested", "No escuché este precio con claridad; confírmalo.", d.lines[1].basis)
    assertEquals("apply: remembers which model wrote it", NewDocument.AI(model = "sample", promptVersion = "sample"), d.ai)

    val start = CreateDraft(Sample.settings, es)
    val chosen = start.copy(customer = start.customer.copy(name = "Ana")).applied(parsed(customer = "", prices = listOf(1000)), chosenKind = DocKind.ESTIMATE)
    assertEquals("the kind picked on screen wins over Loro's guess", DocKind.ESTIMATE, chosen.kind)
    assertEquals("an empty heard name keeps the one already there", "Ana", chosen.customer.name)

    // Loro's summary is built from the lines on screen, tax left out.
    assertEquals(
      "summary of the sample draft",
      "Listo. Una factura para María: Pintura interior de sala y comedor, \$450; Materiales, \$120, precio sugerido. Total: \$570. Revisa los precios sugeridos antes de seguir.",
      d.summary(es),
    )

    // Typing a price makes it the person's own.
    val suggested = d.lines[1].id
    d = d.setPrice(suggested, "135.50")
    assertEquals("135.50", d.lines[1].price)
    assertEquals("typing a price: typed", PriceSource.TYPED, d.lines[1].source)
    assertTrue("typing a price: confirmed", d.lines[1].confirmed)
    assertNull("typing a price: no basis", d.lines[1].basis)
    assertEquals("typing a price keeps the line's id", suggested, d.lines[1].id)
    d = d.addLine()
    val added = d.lines.last().id
    assertEquals(3, d.lines.size)
    assertEquals("a new line: quantity 1", "1", d.lines[2].quantity)
    assertEquals("", d.lines[2].price)
    assertEquals("a new line is typed", PriceSource.TYPED, d.lines[2].source)
    assertTrue(d.lines[2].confirmed)
    assertTrue("a blank line", d.lines[2].isBlank)
    assertNull("a blank line has no amount", d.lines[2].totalCents)
    d = d.removeLine(added)
    assertEquals("removing a line", 2, d.lines.size)
    val before = d
    assertEquals("a line that isn't there changes nothing", before, d.setPrice("no-such-line", "9").setConfirmed("no-such-line", false).removeLine("no-such-line"))
  }

  // tests/money.test.ts — "adds lines and tax in whole cents"
  @Test
  fun totals() {
    fun totals(lines: List<Pair<String, String>>, rate: String): Money.Totals =
      CreateDraft(Sample.settings, es).copy(
        lines = lines.map { CreateDraft.Line(description = "x", quantity = it.first, price = it.second) },
        taxEnabled = rate.isNotEmpty(),
        taxRate = rate,
      ).totals

    var sums = totals(listOf("1" to "2200", "1" to "350"), rate = "")
    assertEquals("totals without tax", Money.Totals(255_000, 0, 255_000), sums)
    sums = totals(listOf("1" to "100"), rate = "6")
    assertEquals("totals with 6% tax", Money.Totals(10_000, 600, 10_600), sums)
    sums = totals(listOf("2.5" to "33.33"), rate = "8.875")
    assertEquals("rounding once per line and once for tax", Money.Totals(8333, 740, 9073), sums)
    sums = totals(listOf("1" to "100", "" to "50", "1" to "abc", "2" to ""), rate = "")
    assertEquals("lines that don't make sense yet aren't counted", 10_000, sums.totalCents)
    // The same sums as the shared Money, wherever an Int of cents can hold them.
    assertEquals(Money.totals(listOf(1.0 to 45_000, 2.0 to 6_000), 6.0), r.totals(listOf(1.0 to 45_000, 2.0 to 6_000), 6.0))
    assertEquals(Money.lineTotal(200.5, 3), r.lineTotal(200.5, 3))
    // A line too big for an Int of cents is held at the top, never shown as a negative number.
    assertEquals(Int.MAX_VALUE, r.lineTotal(100_000.0, 100_000_000))
    assertEquals(Int.MAX_VALUE, totals(listOf("100000" to "1000000"), rate = "").totalCents)
  }

  // The body sent to the server (docs/native-api-contract.md, POST /api/documents).
  @Test
  fun bodySentToTheServer() {
    var inv = CreateDraft(settings, es).copy(transcript = "Factura para María").applied(Sample.parsed, chosenKind = null)
    inv = firstLine(inv) { it.copy(description = "  Pintura de sala  ") }
    inv = inv.setConfirmed(inv.lines[1].id, true).copy(notes = "Gracias")
    val body = inv.newDocument()
    assertEquals(DocKind.INVOICE, body.kind)
    assertEquals("body: the document's language", es, body.lang)
    assertEquals("María", body.customer.name)
    assertEquals("body: the business", settings.business, body.business)
    assertEquals(
      "body: items trimmed, in cents, with source, basis and confirmed",
      listOf(
        NewDocument.Item(description = "Pintura de sala", quantity = 1.0, unitPriceCents = 45_000, source = PriceSource.SAID, basis = null, confirmed = true, detail = Sample.parsed.items[0].detail),
        NewDocument.Item(description = "Materiales", quantity = 1.0, unitPriceCents = 12_000, source = PriceSource.SUGGESTED, basis = "No escuché este precio con claridad; confírmalo.", confirmed = true),
      ),
      body.items,
    )
    assertEquals("MD", body.state)
    assertTrue(body.taxEnabled)
    assertEquals(8.875, body.taxRate, 0.0)
    assertEquals(15, body.dueDays)
    assertEquals("body: an invoice sends its reminders", 7, body.reminderDays)
    assertEquals("body: an invoice sends its late fee", LateFee.Flat(amountCents = 2500, graceDays = 5), body.lateFee)
    assertEquals(settings.paymentMethods, body.paymentMethods)
    assertEquals("Gracias", body.notes)
    assertEquals("body: the words", "Factura para María", body.transcript)
    assertEquals("body: ai when Loro wrote it", NewDocument.AI(model = "sample", promptVersion = "sample"), body.ai)

    val est = inv.copy(kind = DocKind.ESTIMATE).newDocument()
    assertEquals(DocKind.ESTIMATE, est.kind)
    assertEquals("body: an estimate sends reminderDays 0", 0, est.reminderDays)
    assertEquals("body: an estimate sends no late fee", LateFee.None, est.lateFee)
    assertEquals("body: an estimate keeps its days", 15, est.dueDays)
    assertEquals("body: an estimate keeps its tax", 8.875, est.taxRate, 0.0)

    val text = LoroJson.encodeToString(NewDocument.serializer(), est)
    assertTrue("body JSON: estimate reminders", text.contains("\"reminderDays\":0"))
    assertTrue("body JSON: estimate late fee", text.contains("\"lateFee\":{\"type\":\"none\"}"))
    assertTrue("body JSON: ways to pay", text.contains("\"paymentMethods\":{") && text.contains("\"zelle\":{"))
    assertFalse("body JSON: only the ways to pay that are on", text.contains("\"venmo\""))
    assertTrue("body JSON: item fields", text.contains("\"unitPriceCents\":45000") && text.contains("\"confirmed\":true") && text.contains("\"source\":\"suggested\""))

    val hand = CreateDraft(Sample.settings, es).addLine()
    val handText = LoroJson.encodeToString(NewDocument.serializer(), hand.newDocument())
    assertFalse("body JSON: no ai for a document typed by hand", handText.contains("\"ai\""))
    assertFalse("body JSON: no basis for a document typed by hand", handText.contains("\"basis\""))
  }

  // The server's checks, run here first (lib/validate.ts).
  @Test
  fun validate() {
    assertTrue("a complete draft has no problems", r.validate(good).isEmpty())
    assertEquals("validate: client name", listOf("customer.name: The customer needs a name."), problems { it.copy(customer = it.customer.copy(name = "  ")) })
    assertEquals("validate: client email", listOf("customer.email: That email doesn't look right."), problems { it.copy(customer = it.customer.copy(email = "juan@")) })
    assertTrue("validate: a good email, any case", problems { it.copy(customer = it.customer.copy(email = " Juan@Example.com ")) }.isEmpty())
    assertEquals("validate: client phone", listOf("customer.phone: Use a 10-digit US cell number."), problems { it.copy(customer = it.customer.copy(phone = "555-0100")) })
    assertTrue("validate: a good phone, any format", problems { it.copy(customer = it.customer.copy(phone = "(301) 555-0100")) }.isEmpty())
    assertEquals("validate: business name", listOf("business.name: Your business needs a name."), problems { it.copy(business = it.business.copy(name = "")) })
    assertEquals("validate: business phone", listOf("business.phone: Use a 10-digit US phone number."), problems { it.copy(business = it.business.copy(phone = "123")) })
    assertEquals("validate: at least one item", listOf("items: Add at least one item."), problems { it.copy(lines = emptyList()) })
    assertEquals("validate: fifty items at most", listOf("items: 50 items at most."), problems { d -> d.copy(lines = List(51) { d.lines[0] }) })
    assertEquals("validate: description", listOf("items.0: Every item needs a description."), problems { d -> firstLine(d) { it.copy(description = " ") } })
    assertEquals("validate: quantity 0", listOf("items.0: Quantity must be more than 0."), problems { d -> firstLine(d) { it.copy(quantity = "0") } })
    assertEquals("validate: quantity not a number", listOf("items.0: Quantity must be more than 0."), problems { d -> firstLine(d) { it.copy(quantity = "dos") } })
    assertEquals("validate: quantity too big", listOf("items.0: Quantity must be more than 0."), problems { d -> firstLine(d) { it.copy(quantity = "100001") } })
    assertEquals("validate: no price", listOf("items.0: The price isn't a valid amount."), problems { d -> firstLine(d) { it.copy(price = "") } })
    assertEquals("validate: price over a million", listOf("items.0: The price isn't a valid amount."), problems { d -> firstLine(d) { it.copy(price = "1000000.01") } })
    assertTrue("validate: a million is fine", problems { d -> firstLine(d) { it.copy(price = "1000000") } }.isEmpty())
    assertTrue("validate: zero is fine", problems { d -> firstLine(d) { it.copy(price = "0") } }.isEmpty())
    assertEquals(
      "validate: an unconfirmed suggestion",
      listOf("items.1: Confirm the suggested price for \"Materiales\"."),
      problems { it.copy(lines = it.lines + CreateDraft.Line(description = "Materiales", quantity = "1", price = "120", source = PriceSource.SUGGESTED, basis = "x", confirmed = false)) },
    )
    assertEquals("validate: state", listOf("state: Pick a state from the list."), problems { it.copy(state = "ZZ") })
    assertTrue("validate: no state is fine", problems { it.copy(state = "") }.isEmpty())
    assertEquals("validate: tax on needs a rate", listOf("taxRate: Enter a tax rate between 0 and 30%."), problems { it.copy(taxEnabled = true, taxRate = "") })
    assertEquals("validate: rate over 30", listOf("taxRate: Enter a tax rate between 0 and 30%."), problems { it.copy(taxEnabled = true, taxRate = "31") })
    assertTrue("validate: a good rate", problems { it.copy(taxEnabled = true, taxRate = "6") }.isEmpty())
    assertTrue("validate: any rate when tax is off", problems { it.copy(taxEnabled = false, taxRate = "99") }.isEmpty())
    assertEquals("validate: due days", listOf("dueDays: Choose when it's due."), problems { it.copy(dueDays = 121) })
    assertEquals("validate: reminder days", listOf("reminderDays: Choose how often to remind."), problems { it.copy(reminderDays = 5) })
    assertTrue("validate: an estimate sends 0 reminders, whatever is saved", problems { it.copy(kind = DocKind.ESTIMATE, reminderDays = 5) }.isEmpty())
    assertEquals("validate: flat late fee needs an amount", listOf("lateFee: Enter the late fee amount."), problems { it.copy(lateFee = LateFee.Flat(amountCents = 0, graceDays = 5)) })
    assertEquals("validate: flat late fee limit", listOf("lateFee: Enter the late fee amount."), problems { it.copy(lateFee = LateFee.Flat(amountCents = 1_000_001, graceDays = 5)) })
    assertEquals(
      "validate: percent late fee",
      listOf("lateFee: The monthly percent must be between 0 and 10.", "lateFee: Grace days must be 0 to 90."),
      problems { it.copy(lateFee = LateFee.Percent(percent = 11.0, graceDays = 91)) },
    )
    assertTrue("validate: an estimate carries no late fee", problems { it.copy(kind = DocKind.ESTIMATE, lateFee = LateFee.Percent(percent = 11.0, graceDays = 91)) }.isEmpty())
    assertEquals("validate: a way to get paid", listOf("payment: Choose at least one way to get paid."), problems { it.copy(payment = PaymentMethods()) })
    assertEquals(
      "validate: a way that's off doesn't count",
      listOf("payment: Choose at least one way to get paid."),
      problems { it.copy(payment = PaymentMethods(zelle = PaymentMethods.Handle(enabled = false, handle = ""))) },
    )
    assertEquals("validate: Zelle needs its handle", listOf("payment.zelle: Fill in your Zelle email or phone."), problems { it.copy(payment = it.payment.copy(zelle = PaymentMethods.Handle(true, " "))) })
    assertEquals("validate: Venmo", listOf("payment.venmo: Fill in your Venmo username."), problems { it.copy(payment = it.payment.copy(venmo = PaymentMethods.Handle(true, ""))) })
    assertEquals("validate: check", listOf("payment.check: Fill in who checks are payable to."), problems { it.copy(payment = it.payment.copy(check = PaymentMethods.Check(true, ""))) })
    assertEquals("validate: bank", listOf("payment.bank: Fill in your bank details."), problems { it.copy(payment = it.payment.copy(bank = PaymentMethods.Bank(true, ""))) })
    assertEquals("validate: card link missing", listOf("payment.card: Fill in your payment link."), problems { it.copy(payment = it.payment.copy(card = PaymentMethods.CardLink(true, ""))) })
    assertEquals(
      "validate: card link must be https",
      listOf("payment.card: The payment link must start with https://"),
      problems { it.copy(payment = it.payment.copy(card = PaymentMethods.CardLink(true, "square.link/x"))) },
    )
    assertTrue("validate: a good card link", problems { it.copy(payment = it.payment.copy(card = PaymentMethods.CardLink(true, "https://square.link/x"))) }.isEmpty())
    assertEquals("validate: other", listOf("payment.other: Fill in the payment instructions."), problems { it.copy(payment = it.payment.copy(other = PaymentMethods.Other(true, ""))) })
  }

  // What the review screen shows about them.
  @Test
  fun problemsOnScreen() {
    var open = good.copy(
      customer = good.customer.copy(name = ""),
      lines = good.lines +
        CreateDraft.Line(description = "Materiales", quantity = "1", price = "120", source = PriceSource.SUGGESTED, confirmed = false) +
        CreateDraft.Line(description = "Otro", quantity = "1", price = "80", source = PriceSource.SUGGESTED, confirmed = false),
      payment = PaymentMethods(),
    )
    val p = r.problems(open, es)
    assertFalse("problems: something is open", p.isEmpty)
    assertTrue("problems: a price is unconfirmed", p.unconfirmed)
    assertTrue("problems: the details need a look", p.inTerms)
    assertEquals("problems: the client comes first", "Falta el nombre del cliente.", p.reason)
    assertEquals(
      "problems: page order, unconfirmed prices said once",
      listOf("Falta el nombre del cliente.", "Confirma o cambia los precios sugeridos para continuar.", "Escoge por lo menos una forma de pago."),
      p.sentences,
    )
    assertEquals("problems: by field", "Falta el nombre del cliente.", p.sentence("customer.name"))
    assertNull(p.sentence("customer.email"))
    assertEquals("problems: under a field", listOf("Escoge por lo menos una forma de pago."), p.sentencesUnder("payment"))
    assertEquals(listOf("Escoge por lo menos una forma de pago."), p.termsSentences)
    open = open.copy(customer = open.customer.copy(name = "Juan"))
    assertEquals("problems: the web's line for unconfirmed prices", "Confirma o cambia los precios sugeridos para continuar.", r.problems(open, es).reason)
    assertEquals("problems: in English", "Confirm or change the suggested prices to continue.", r.problems(open, en).reason)
    assertTrue("problems: none", r.problems(good, es).isEmpty)
    assertNull(r.problems(good, es).reason)
  }

  // Something typed on a line that can't be right (the sentence under the line on the review page).
  @Test
  fun lineProblems() {
    assertNull("a new empty line has nothing wrong yet", r.lineProblem(CreateDraft.Line(), es))
    assertNull("a good line", r.lineProblem(CreateDraft.Line(description = "Pintar", quantity = "2", price = "450"), es))
    assertEquals("a quantity of 0", "La cantidad tiene que ser mayor que 0.", r.lineProblem(CreateDraft.Line(description = "Pintar", quantity = "0", price = "450"), es))
    assertEquals("no quantity on a line with something in it", "La cantidad tiene que ser mayor que 0.", r.lineProblem(CreateDraft.Line(description = "Pintar", quantity = "", price = ""), es))
    assertEquals("a price that isn't an amount", "Ese precio no es una cantidad válida.", r.lineProblem(CreateDraft.Line(description = "Pintar", quantity = "1", price = "dos"), es))
    assertEquals("a price over the limit", "El precio por unidad llega hasta \$1,000,000.", r.lineProblem(CreateDraft.Line(description = "Pintar", quantity = "1", price = "1000000.01"), es))
    assertEquals("…in English", "The price per unit goes up to \$1,000,000.", r.lineProblem(CreateDraft.Line(description = "Paint", quantity = "1", price = "99999999999"), en))
  }

  // The details, in plain words.
  @Test
  fun termsInPlainWords() {
    assertEquals("terms: the sample invoice", "Vence en 15 días · Recordatorio cada 7 días · Sin impuesto · Zelle, efectivo", r.termsLine(good, es))
    assertEquals(
      "terms: in English, with the document's language when it differs",
      "Due in 15 days · A reminder every 7 days · No sales tax · Zelle, cash · Document in Spanish",
      r.termsLine(good, en),
    )
    var terms = good.copy(
      dueDays = 0, reminderDays = 0, taxEnabled = true, taxRate = "6",
      lateFee = LateFee.Percent(percent = 1.5, graceDays = 5),
      payment = PaymentMethods(check = PaymentMethods.Check(true, "x"), cash = PaymentMethods.Cash(true)),
    )
    assertEquals(
      "terms: on receipt, tax, late fee",
      "Vence al recibirla · Sin recordatorios · Impuesto de 6% · Recargo de 1.5% al mes tras 5 días de gracia · Cheque, efectivo",
      r.termsLine(terms, es),
    )
    terms = terms.copy(kind = DocKind.ESTIMATE, dueDays = 30, notes = "No incluye materiales")
    assertEquals("terms: an estimate has no reminders or late fee", "Vale por 30 días · Impuesto de 6% · Cheque, efectivo", r.termsLine(terms, es))
    assertEquals("terms: notes get their own line", "Notas: No incluye materiales", r.terms(terms, es).last().text)
    assertEquals("terms: no way to get paid", "Falta cómo te pagan", r.payLine(PaymentMethods(), es))
    assertEquals(
      "terms: a flat late fee with no grace",
      "Recargo de \$25 si pagan tarde",
      r.terms(good.copy(lateFee = LateFee.Flat(amountCents = 2500, graceDays = 0)), es).first { it.kind == CreateRules.TermKind.LATE_FEE }.text,
    )
  }

  // Naming a draft, and knowing when there's work to lose.
  @Test
  fun labelAndWork() {
    assertEquals("label, the web's way", "Factura para Juan · \$2,200.00", good.label(es))
    assertEquals("label of an empty estimate", "Estimate", CreateDraft(Sample.settings, es, DocKind.ESTIMATE).label(en))
    assertTrue(good.hasWork)
    assertFalse("an empty hand-typed draft isn't work yet", CreateDraft(Sample.settings, es).addLine().hasWork)
  }

  // The professional sentences Loro writes under a line's title go from the server to the saved document.
  @Test
  fun lineDetail() {
    val json = """
      {"kind":"invoice","customerName":"Ana","items":[
        {"description":"Wall Painting Services","detail":"Provided professional wall painting services, including surface preparation, paint application and finishing work.","quantity":1,"unitPriceCents":20000,"source":"said","needsConfirm":false},
        {"description":"Materiales","quantity":1,"unitPriceCents":5000,"source":"said","needsConfirm":false}
      ],"notes":"","questions":[],"model":"m","promptVersion":"v"}
    """.trimIndent()
    val p = LoroJson.decodeFromString(ParsedRequest.serializer(), json)
    assertTrue("the detail Loro wrote is read from the server", p.items[0].detail?.startsWith("Provided professional wall painting") == true)
    assertNull("a line without a detail still decodes", p.items[1].detail)
    val line = CreateDraft.Line.from(p.items[0])
    assertEquals("the review line carries the detail", p.items[0].detail, line.detail)
    assertTrue("a line without one starts empty", CreateDraft.Line.from(p.items[1]).detail.isEmpty())
    val draft = CreateDraft(Sample.settings, es).copy(lines = listOf(line, CreateDraft.Line.from(p.items[1]), CreateDraft.Line(description = "Extra", price = "10", detail = "   ")))
    val doc = draft.newDocument()
    assertEquals("the saved document keeps the detail", p.items[0].detail, doc.items[0].detail)
    assertNull("no detail sends none", doc.items[1].detail)
    assertNull("only spaces sends none", doc.items[2].detail)
    val sent = LoroJson.encodeToString(NewDocument.Item.serializer(), doc.items[1])
    assertFalse("a line without a detail doesn't send the field", sent.contains("detail"))
    val long = CreateDraft(Sample.settings, es).copy(lines = listOf(CreateDraft.Line(description = "Largo", price = "10", detail = "x".repeat(450))))
    assertEquals("a detail is cut at 400 characters", 400, long.newDocument().items[0].detail?.length)
    val saved = "{\"description\":\"Wall Painting Services\",\"detail\":\"Painted the wall.\",\"quantity\":1,\"unitPriceCents\":20000,\"source\":\"said\"}"
    assertEquals("a saved document's line shows its detail", "Painted the wall.", LoroJson.decodeFromString(LineItem.serializer(), saved).detail)
    val old = "{\"description\":\"Pintar\",\"quantity\":1,\"unitPriceCents\":20000,\"source\":\"said\"}"
    assertNull("an older document's line has none", LoroJson.decodeFromString(LineItem.serializer(), old).detail)
  }

  // "Guardar como mi precio": which lines offer it, and what it would save.
  @Test
  fun saveAsMyPriceRules() {
    assertEquals(
      "save as my price: a typed line, as the price of the job",
      PriceDraft(description = "Pintar la cocina", unit = PriceUnit.JOB, unitPriceCents = 220_000),
      r.myPriceDraft(CreateDraft.Line(description = " Pintar la cocina ", price = "2,200", source = PriceSource.TYPED)),
    )
    assertNotNull("save as my price: a price he said", r.myPriceDraft(CreateDraft.Line(description = "Pintar", price = "450", source = PriceSource.SAID)))
    assertNotNull("save as my price: a suggestion he confirmed", r.myPriceDraft(CreateDraft.Line(description = "Materiales", price = "120", source = PriceSource.SUGGESTED, confirmed = true)))
    assertNull("save as my price: not a suggestion still waiting", r.myPriceDraft(CreateDraft.Line(description = "Materiales", price = "120", source = PriceSource.SUGGESTED, confirmed = false)))
    assertNull("save as my price: not one that came from his own list", r.myPriceDraft(CreateDraft.Line(description = "Cocina", price = "845", source = PriceSource.CATALOG)))
    assertNull("save as my price: needs a description", r.myPriceDraft(CreateDraft.Line(description = "", price = "100")))
    assertNull("save as my price: needs a price", r.myPriceDraft(CreateDraft.Line(description = "Algo", price = "")))
    assertNull("save as my price: needs a price above zero", r.myPriceDraft(CreateDraft.Line(description = "Algo", price = "0")))
    assertNull("save as my price: needs a real price", r.myPriceDraft(CreateDraft.Line(description = "Algo", price = "dos")))
  }
}
