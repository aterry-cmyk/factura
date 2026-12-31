package com.loroai.app.docs

import com.loroai.app.create.CreateDraft
import com.loroai.app.create.CreateModel
import com.loroai.app.data.*
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Loro's price guide: the numbers and words of the website's lib/price-guide.ts (its checks are in
// tests/price-guide.test.ts, repeated here case for case), then how "Mis precios" and a
// document's lines ask for it and use it.

/** A stand-in server for the guide: answers what each check tells it to and remembers what it was asked. */
private class GuideServer(private val base: SampleService = SampleService()) : LoroService by base {
  val asked = ArrayList<List<GuideAsk>>()
  var fails: ApiError? = null
  var answer: (GuideAsk) -> PriceGuide? = { Sample.guide(it) }
  var yours: (GuideAsk) -> OwnPrice? = { null }
  var state = "MD"

  override suspend fun priceGuide(items: List<GuideAsk>): GuideAnswer {
    asked.add(items)
    fails?.let { throw it }
    return GuideAnswer(items.map(answer), items.map(yours), state)
  }
}

class GuideTest {
  private val es = Words(Lang.ES)
  private val en = Words(Lang.EN)
  private val explain: (Throwable) -> String = { es.error(it) }

  // MARK: The numbers (lib/price-guide.ts)

  @Test
  fun itOnlySpeaksUpWhenHeIsFarOutsideTheRange() {
    val g = PriceGuide(25_000, 45_000, "")
    assertEquals(GuideLogic.Against.OK, GuideLogic.against(30_000, g))
    // Exactly 60% of the low end, and exactly 160% of the high end, are still within reason.
    assertEquals(GuideLogic.Against.OK, GuideLogic.against(15_000, g))
    assertEquals(GuideLogic.Against.LOW, GuideLogic.against(14_999, g))
    assertEquals(GuideLogic.Against.OK, GuideLogic.against(72_000, g))
    assertEquals(GuideLogic.Against.HIGH, GuideLogic.against(72_001, g))
    assertEquals("", GuideLogic.warning(30_000, g, es))
    assertEquals("Tu precio está muy por debajo de lo típico. Revisa que cubra tu tiempo y los materiales.", GuideLogic.warning(9000, g, es))
    assertEquals("Tu precio está muy por encima de lo típico. Si es por algo especial del trabajo, dilo en el detalle.", GuideLogic.warning(90_000, g, es))
    assertEquals("Your price is well under what's typical. Check that it covers your time and materials.", GuideLogic.warning(9000, g, en))
    assertEquals("Your price is well over what's typical. If the job calls for it, say why in the detail.", GuideLogic.warning(90_000, g, en))
  }

  @Test
  fun theMiddleIsAPriceSomeoneWouldActuallyQuote() {
    assertEquals(350, GuideLogic.mid(PriceGuide(250, 450)))
    assertEquals("\$77.50 becomes \$78", 7800, GuideLogic.mid(PriceGuide(6000, 9500)))
    assertEquals(67_500, GuideLogic.mid(PriceGuide(45_000, 90_000)))
    assertEquals(540_000, GuideLogic.mid(PriceGuide(380_000, 700_000)))
    assertEquals("never outside the range", 120, GuideLogic.mid(PriceGuide(110, 120)))
    // Quarters under $10, dollars under $100, fives under $1,000, twenty-fives above.
    assertEquals(325, GuideLogic.mid(PriceGuide(250, 390)))
    assertEquals(5200, GuideLogic.mid(PriceGuide(4500, 5850)))
    assertEquals(52_500, GuideLogic.mid(PriceGuide(45_000, 59_900)))
    assertEquals(252_500, GuideLogic.mid(PriceGuide(180_000, 324_000)))
    // The three amounts to tap, each once.
    assertEquals(listOf(250, 350, 450), GuideLogic.amounts(PriceGuide(250, 450)))
    assertEquals(listOf(110, 120), GuideLogic.amounts(PriceGuide(110, 120)))
    assertEquals(listOf(300), GuideLogic.amounts(PriceGuide(300, 300)))
  }

  @Test
  fun theRangeAndHisOwnNumberAreReadPlainly() {
    assertEquals("\$2.50–\$4.50 por pie² en MD", GuideLogic.range(PriceGuide(250, 450), PriceUnit.SQFT, "MD", Lang.ES))
    assertEquals("\$450–\$900 per job", GuideLogic.range(PriceGuide(45_000, 90_000), PriceUnit.JOB, "", Lang.EN))
    assertEquals("\$45–\$75 por hora en MD", GuideLogic.range(PriceGuide(4500, 7500), PriceUnit.HOUR, "MD", Lang.ES))
    assertEquals("✦ Lo típico: \$2.50–\$4.50 por pie² en MD.", GuideLogic.lead(GuideLogic.range(PriceGuide(250, 450), PriceUnit.SQFT, "MD", Lang.ES), es))
    assertEquals("✦ Typical: \$450–\$900 per job.", GuideLogic.lead(GuideLogic.range(PriceGuide(45_000, 90_000), PriceUnit.JOB, "", Lang.EN), en))
    assertEquals("En tu lista: \$3 por pie².", GuideLogic.ownText(OwnPrice(300, PriceUnit.SQFT, "list"), Lang.ES))
    assertEquals("You charged \$2,200 for this before.", GuideLogic.ownText(OwnPrice(220_000, PriceUnit.JOB, "past"), Lang.EN))
    assertEquals("Cobraste \$2,200 por esto antes.", GuideLogic.ownText(OwnPrice(220_000, PriceUnit.JOB, "past"), Lang.ES))
    assertEquals("On your list: \$65 per hour.", GuideLogic.ownText(OwnPrice(6500, PriceUnit.HOUR, "list"), Lang.EN))
    // Under a document's line: no unit, " por unidad" only when the line is for more than one.
    assertEquals("\$1,800–\$3,200 en MD", GuideLogic.lineRange(PriceGuide(180_000, 320_000), 1.0, "MD", Lang.ES))
    assertEquals("\$60–\$120 por unidad en MD", GuideLogic.lineRange(PriceGuide(6000, 12_000), 4.0, "MD", Lang.ES))
    assertEquals("\$60–\$120 per unit", GuideLogic.lineRange(PriceGuide(6000, 12_000), 2.5, "", Lang.EN))
    assertEquals("\$60–\$120", GuideLogic.lineRange(PriceGuide(6000, 12_000), null, "", Lang.EN))
    assertEquals("Sube con techos altos. Cobraste \$2,200 por esto antes.", GuideLogic.detail(" Sube con techos altos. ", OwnPrice(220_000, PriceUnit.JOB, "past"), Lang.ES))
    assertEquals("Sube con techos altos.", GuideLogic.detail("Sube con techos altos.", null, Lang.ES))
    assertEquals("", GuideLogic.detail("", null, Lang.ES))
    // The units after a range are the website's, word for word.
    assertEquals(
      listOf("por trabajo", "por hora", "por día", "por pie²", "por pie lineal", "por cuarto", "cada uno"),
      listOf(PriceUnit.JOB, PriceUnit.HOUR, PriceUnit.DAY, PriceUnit.SQFT, PriceUnit.LF, PriceUnit.ROOM, PriceUnit.EACH).map { it.guidePer(Lang.ES) },
    )
    assertEquals(
      listOf("per job", "per hour", "per day", "per sq ft", "per linear ft", "per room", "each"),
      listOf(PriceUnit.JOB, PriceUnit.HOUR, PriceUnit.DAY, PriceUnit.SQFT, PriceUnit.LF, PriceUnit.ROOM, PriceUnit.EACH).map { it.guidePer(Lang.EN) },
    )
  }

  @Test
  fun theAnswerIsReadAsTheServerSendsIt() {
    val json = "{\"guides\":[{\"lowCents\":250,\"highCents\":450,\"note\":\"Sube con techos altos y mucha preparación.\"},null]," +
      "\"yours\":[{\"cents\":300,\"unit\":\"sqft\",\"from\":\"list\"},null],\"state\":\"MD\"}"
    val answer = LoroJson.decodeFromString(GuideAnswer.serializer(), json)
    assertEquals(listOf(PriceGuide(250, 450, "Sube con techos altos y mucha preparación."), null), answer.guides)
    assertEquals(listOf(OwnPrice(300, PriceUnit.SQFT, "list"), null), answer.yours)
    assertTrue(answer.yours[0]!!.fromList)
    assertEquals("MD", answer.state)
    // What is asked: the unit by its server name, the quantity only when there is one.
    assertEquals("{\"description\":\"Pintura interior\",\"unit\":\"sqft\"}", LoroJson.encodeToString(GuideAsk.serializer(), GuideAsk("Pintura interior", PriceUnit.SQFT)))
    assertEquals("{\"description\":\"Ventanas\",\"unit\":\"job\",\"quantity\":4.0}", LoroJson.encodeToString(GuideAsk.serializer(), GuideAsk("Ventanas", PriceUnit.JOB, 4.0)))
  }

  @Test
  fun whyTheGuideCouldNotBeAsked() {
    assertEquals("No hay conexión. Revisa tu internet e intenta otra vez.", GuideLogic.failure(ApiError.offline(), es))
    assertEquals(es.message("limit_ai"), GuideLogic.failure(ApiError("limit_ai", 402), es))
    assertEquals(es.message("trial_over"), GuideLogic.failure(ApiError("trial_over", 402), es))
    assertEquals("Loro no está conectado todavía (falta la clave de IA).", GuideLogic.failure(ApiError("ai_setup", 501), es))
    // A server from before the guide: it isn't there yet, said plainly.
    assertEquals("La guía de precios todavía no está disponible.", GuideLogic.failure(ApiError("not_found", 404), es))
    assertEquals("The price guide isn't available yet.", GuideLogic.failure(ApiError("", 405), en))
    assertEquals("La guía de precios todavía no está disponible.", GuideLogic.failure(ApiError("setup", 501), es))
    assertEquals("Loro no pudo dar la guía esta vez. Intenta otra vez.", GuideLogic.failure(ApiError("guide_failed", 502), es))
    assertEquals("Loro couldn't give the guide this time. Try again.", GuideLogic.failure(ApiError("invalid", 400), en))
    assertEquals("Loro no pudo dar la guía esta vez. Intenta otra vez.", GuideLogic.failure(IllegalStateException("x"), es))
  }

  @Test
  fun oneTapAsksAboutTheJobsWithoutAGuideTheOnesWithoutAPriceFirst() {
    val rows = listOf(
      GuideLogic.Row("a", "Pintura interior", PriceUnit.SQFT, priced = true),
      GuideLogic.Row("b", "  ", PriceUnit.JOB, priced = false),
      GuideLogic.Row("c", "Pintura exterior", PriceUnit.SQFT, priced = false),
      GuideLogic.Row("d", "ab", PriceUnit.JOB, priced = false),
      GuideLogic.Row("e", "Gabinetes", PriceUnit.EACH, priced = true),
      GuideLogic.Row("f", "Cerca", PriceUnit.LF, priced = false),
    )
    assertEquals(listOf("c", "f", "a", "e"), GuideLogic.toAsk(rows) { false }.map { it.id })
    assertEquals("the ones that have a guide are left alone", listOf("f", "a"), GuideLogic.toAsk(rows) { it == "c" || it == "e" }.map { it.id })
    val many = (1..30).map { GuideLogic.Row("r$it", "Trabajo $it", PriceUnit.JOB, priced = it <= 5) }
    val first = GuideLogic.toAsk(many) { false }
    assertEquals(12, first.size)
    assertEquals("r6", first.first().id)
    val seen = first.map { it.id }.toSet()
    assertEquals("tap again for the rest", "r18", GuideLogic.toAsk(many) { it in seen }.first().id)
    assertEquals("interior  painting|sqft", GuideLogic.key(" Interior  Painting ", PriceUnit.SQFT))
    assertEquals("cambio de calentador|4.0", GuideLogic.lineKey(" Cambio  de calentador ", 4.0))
    assertNull(GuideLogic.lineQuantity(1.0))
    assertNull(GuideLogic.lineQuantity(null))
    assertNull(GuideLogic.lineQuantity(0.0))
    assertEquals(2.5, GuideLogic.lineQuantity(2.5)!!, 1e-9)
  }

  // MARK: Mis precios

  @Test
  fun inMisPreciosAGroupsButtonBringsTheGuideUnderEachOfItsLines() = runTest {
    val server = GuideServer()
    val m = MyPricesModel(server, Lang.ES, explain, preloaded = Sample.prices)
    val painting = m.groups.first { it.lines.any { l -> l.id == "p1" } }.id
    assertTrue(m.offersGuide(painting))
    assertTrue(m.canAskGuide(painting))
    assertFalse(m.showsGuideCaution)
    assertNull(m.guideFor("p1", "Pintura interior", PriceUnit.SQFT))

    assertTrue(m.askGuide(painting))
    assertEquals(
      listOf(listOf(GuideAsk("Pintura interior", PriceUnit.SQFT), GuideAsk("Pintura de un cuarto", PriceUnit.ROOM))),
      server.asked,
    )
    val guide = m.guideFor("p1", "Pintura interior", PriceUnit.SQFT) as GuideView.Ok
    assertEquals(PriceGuide(250, 450, "Sube con techos altos y mucha preparación."), guide.guide)
    assertEquals("MD", m.guideState)
    assertTrue(m.showsGuideCaution)
    assertFalse("every line of the group has its guide: nothing left to ask", m.canAskGuide(painting))
    assertFalse(m.askGuide(painting))
    assertEquals(1, server.asked.size)

    // A tap on an amount fills the price box; nothing is saved until Guardar.
    m.useGuide("p1", 350)
    val line = m.lines.first { it.id == "p1" }
    assertEquals("3.50", line.price)
    assertTrue(PricesLogic.changed(line))
    assertEquals(listOf(PriceDraft(id = "p1", description = "Pintura interior", unit = PriceUnit.SQFT, unitPriceCents = 350, trade = "painting")), m.pending)

    // The guide belongs to the job and the unit it was asked about.
    assertNull(m.guideFor("p1", "Pintura interior", PriceUnit.ROOM))
    assertNull(m.guideFor("p1", "Pintura de techos", PriceUnit.SQFT))
    assertTrue(m.guideFor("p1", " pintura INTERIOR ", PriceUnit.SQFT) is GuideView.Ok)
  }

  @Test
  fun theCommonJobsGetTheGuideTooAndATapFillsTheirPrice() = runTest {
    val server = GuideServer()
    val m = MyPricesModel(server, Lang.ES, explain, preloaded = Sample.prices)
    assertTrue(m.offersGuide(MyPricesModel.COMMON))
    assertTrue(m.askGuide(MyPricesModel.COMMON))
    assertEquals(Sample.prices.starters.map { GuideAsk(it.description, it.unit) }, server.asked.single())
    val exterior = MyPricesModel.starterRow("painting.exterior")
    assertTrue(m.guideFor(exterior, "Pintura exterior", PriceUnit.SQFT) is GuideView.Ok)
    // Loro has no guide for one of them: it says so instead of showing a range.
    val patch = MyPricesModel.starterRow("drywall.patch")
    assertEquals(GuideView.None(GuideLogic.key("Reparación de drywall", PriceUnit.EACH)), m.guideFor(patch, "Reparación de drywall", PriceUnit.EACH))
    m.useGuide(exterior, 450)
    assertEquals("4.50", m.starterPrices["painting.exterior"])
    assertEquals(450, m.pending.single().unitPriceCents)
  }

  @Test
  fun aGuideThatCannotBeAskedSaysWhyAndLeavesNothingBehind() = runTest {
    val server = GuideServer()
    val heard = ArrayList<Throwable>()
    val m = MyPricesModel(server, Lang.ES, { heard.add(it); es.error(it) }, preloaded = Sample.prices)
    val painting = m.groups.first { it.lines.any { l -> l.id == "p1" } }.id
    server.fails = ApiError("not_found", 404)
    assertFalse(m.askGuide(painting))
    assertEquals("La guía de precios todavía no está disponible.", m.guideNote)
    assertTrue("no row is left saying Loro is looking", m.guides.isEmpty())
    assertFalse(m.guideBusy(painting))
    assertEquals("the app hears about it (an ended session signs out)", 1, heard.size)
    assertEquals("what he had typed is untouched", Sample.prices.items.map { it.id }, m.lines.map { it.id })
    // And trying again works, and takes the sentence down.
    server.fails = null
    assertTrue(m.askGuide(painting))
    assertNull(m.guideNote)
  }

  @Test
  fun aNewLineIsAskedAboutOnceItSaysWhatTheJobIs() = runTest {
    val server = GuideServer()
    val m = MyPricesModel(server, Lang.ES, explain, preloaded = MyPrices())
    val id = m.add()
    val group = m.groups.single().id
    assertFalse("an empty line has nothing to ask about", m.offersGuide(group))
    m.setLine(id) { it.copy(description = "Mano de obra", unit = PriceUnit.HOUR) }
    assertTrue(m.offersGuide(group))
    assertTrue(m.askGuide(group))
    assertEquals(listOf(GuideAsk("Mano de obra", PriceUnit.HOUR)), server.asked.single())
    m.useGuide(id, 6000)
    assertEquals("60", m.lines.single().price)
    // Changing the unit puts the question back: that range was per hour.
    m.setLine(id) { it.copy(unit = PriceUnit.DAY) }
    assertNull(m.guideFor(id, "Mano de obra", PriceUnit.DAY))
  }

  // MARK: Under a document's line

  @Test
  fun underALineLoroSaysWhatIsTypicalAndATapSetsThePriceAsHisOwn() = runTest {
    val server = GuideServer()
    server.answer = { PriceGuide(180_000, 320_000, "Sube si hay que cambiar tubería.") }
    server.yours = { OwnPrice(220_000, PriceUnit.JOB, "past") }
    val draft = CreateDraft(Sample.settings, Lang.ES).copy(
      lines = listOf(
        CreateDraft.Line(description = "Cambio de calentador de agua", price = "900", source = PriceSource.SUGGESTED, basis = "x", confirmed = false),
        CreateDraft.Line(description = "ab"),
      ),
    )
    val m = CreateModel(server, Sample.settings, Lang.ES, draft = draft)
    val line = m.draft.lines[0]
    assertTrue(m.offersGuide(line))
    assertFalse("two letters don't say what the work is", m.offersGuide(m.draft.lines[1]))
    assertFalse(m.askLineGuide(m.draft.lines[1].id))
    assertNull(m.lineGuide(line))

    assertTrue(m.askLineGuide(line.id))
    assertEquals("one line, per job, no quantity when it is one", listOf(listOf(GuideAsk("Cambio de calentador de agua", PriceUnit.JOB))), server.asked)
    val seen = m.lineGuide(line) as GuideView.Ok
    assertEquals("MD", seen.state)
    assertEquals("\$1,800–\$3,200 en MD", GuideLogic.lineRange(seen.guide, line.quantityValue, seen.state, Lang.ES))
    assertEquals("Sube si hay que cambiar tubería. Cobraste \$2,200 por esto antes.", GuideLogic.detail(seen.guide.note, seen.yours, Lang.ES))
    assertEquals("\$900 is under 60% of \$1,800", GuideLogic.Against.LOW, GuideLogic.against(line.cents!!, seen.guide))

    m.useLineGuide(line.id, 250_000)
    val priced = m.draft.lines[0]
    assertEquals("2500", priced.price)
    assertEquals("a tapped amount is his own price", PriceSource.TYPED, priced.source)
    assertTrue(priced.confirmed)
    assertNull(priced.basis)
    assertTrue("the price changed, the job didn't: the guide stays", m.lineGuide(priced) is GuideView.Ok)

    // Change the words or the quantity and the question comes back.
    m.draft = m.draft.withLine(line.id) { it.copy(quantity = "2") }
    assertNull(m.lineGuide(m.draft.lines[0]))
    assertTrue(m.askLineGuide(line.id))
    assertEquals(GuideAsk("Cambio de calentador de agua", PriceUnit.JOB, 2.0), server.asked.last().single())
    m.draft = m.draft.withLine(line.id) { it.copy(description = "Cambio de calentador de gas") }
    assertNull(m.lineGuide(m.draft.lines[0]))
  }

  @Test
  fun underALineNoGuideAndAFailureEachSaySo() = runTest {
    val server = GuideServer()
    server.answer = { null }
    val draft = CreateDraft(Sample.settings, Lang.ES).copy(lines = listOf(CreateDraft.Line(description = "Trabajo raro", price = "100")))
    val m = CreateModel(server, Sample.settings, Lang.ES, draft = draft)
    val line = m.draft.lines[0]
    assertFalse(m.askLineGuide(line.id))
    assertEquals(GuideView.None(GuideLogic.lineKey("Trabajo raro", 1.0)), m.lineGuide(line))
    assertEquals("the price is untouched", "100", m.draft.lines[0].price)

    server.fails = ApiError("limit_ai", 402)
    m.draft = m.draft.withLine(line.id) { it.copy(description = "Trabajo muy raro") }
    assertFalse(m.askLineGuide(line.id))
    val bad = m.lineGuide(m.draft.lines[0]) as GuideView.Bad
    assertEquals(es.message("limit_ai"), bad.text)
    assertEquals(ApiError("limit_ai", 402), m.lastError)
    // The question can be asked again once it can be answered.
    server.fails = null
    server.answer = { PriceGuide(10_000, 20_000, "") }
    assertTrue(m.askLineGuide(line.id))
    assertTrue(m.lineGuide(m.draft.lines[0]) is GuideView.Ok)
  }
}
