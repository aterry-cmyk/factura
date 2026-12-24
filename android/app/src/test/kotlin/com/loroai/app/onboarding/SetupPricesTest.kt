package com.loroai.app.onboarding

import com.loroai.app.data.ApiError
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.MyPrices
import com.loroai.app.data.PriceDraft
import com.loroai.app.data.PriceItem
import com.loroai.app.data.PriceUnit
import com.loroai.app.data.Sample
import com.loroai.app.data.SampleService
import com.loroai.app.data.SetupBody
import com.loroai.app.kit.LoroMood
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// The setup's "¿Cuánto cobras?" step (native/Sources/LoroChecks/PricesChecks.swift, the part that
// checks SetupPrices): its price rules, its own model, and its place inside the setup.

/** A stand-in server that remembers what it was asked about prices. */
private class PriceServer(private val base: SampleService = SampleService()) : LoroService by base {
  var list: MyPrices = Sample.prices
  var fails: ApiError? = null
  var readReply: List<PriceDraft> = emptyList()
  val saved = mutableListOf<List<PriceDraft>>()
  var setups = 0
  var loads = 0

  override suspend fun myPrices(): MyPrices {
    loads += 1
    fails?.let { throw it }
    return list
  }

  override suspend fun saveMyPrices(lines: List<PriceDraft>): List<PriceItem> {
    fails?.let { throw it }
    saved.add(lines)
    val added = lines.mapIndexed { n, l -> PriceItem("s${saved.size}-$n", l.description, l.unit, l.unitPriceCents, l.trade ?: "") }
    list = list.copy(items = list.items + added)
    return list.items
  }

  override suspend fun readMyPrices(text: String): List<PriceDraft> {
    fails?.let { throw it }
    return readReply
  }

  override suspend fun setup(body: SetupBody) {
    setups += 1
  }
}

class SetupPricesTest {
  private val starters = Sample.prices.starters

  @Test
  fun thePriceRules() {
    assertEquals(6500, SetupPrices.cents("65"))
    assertNull(SetupPrices.cents("0"))
    assertNull(SetupPrices.cents(""))
    assertEquals(100_000_000, SetupPrices.cents("1000000"))
    assertNull("over a million a unit isn't a price", SetupPrices.cents("1000000.01"))
    assertEquals("3.5", SetupPrices.cleanPrice("3,5"))
    assertEquals("the same price rules as the list", "1250", SetupPrices.cleanPrice("1,250"))
    assertEquals("1250.50", SetupPrices.cleanPrice("$1,250.50"))
    assertEquals("two decimals at most, one dot", "3.25", SetupPrices.cleanPrice("3.2.59"))

    val lines = starters.map { SetupPriceLine.of(it) }.toMutableList()
    assertEquals(starters.map { "starter-" + it.key }, lines.map { it.id })
    assertTrue(lines.all { it.price.isEmpty() && it.origin == SetupPriceLine.Origin.STARTER })
    assertTrue("common jobs come with no price, and nothing to save", SetupPrices.drafts(lines).isEmpty())
    lines[0] = lines[0].copy(price = "4.25")
    lines[1] = lines[1].copy(price = "0")
    lines.add(SetupPriceLine(description = "", price = "50"))
    lines.add(SetupPriceLine(description = " Lavado a presión ", unit = PriceUnit.HOUR, price = "95"))
    assertEquals(
      "only complete lines are saved",
      listOf(
        PriceDraft(description = "Pintura exterior", unit = PriceUnit.SQFT, unitPriceCents = 425, trade = "painting"),
        PriceDraft(description = "Lavado a presión", unit = PriceUnit.HOUR, unitPriceCents = 9500),
      ),
      SetupPrices.drafts(lines),
    )
    assertTrue("a zero is flagged", SetupPrices.badPrice(lines[1]))
    assertFalse(SetupPrices.badPrice(lines[0]))
    assertFalse("an empty price isn't", SetupPrices.badPrice(lines[2]))
    assertFalse(SetupPrices.complete(lines[4]))
    assertTrue(lines[4].id.startsWith("new-") && lines[4].id != lines[5].id)

    val merged = SetupPrices.merge(
      listOf(
        PriceDraft(description = "pintura de GABINETES", unit = PriceUnit.EACH, unitPriceCents = 12_000),
        PriceDraft(description = "Mano de obra", unit = PriceUnit.HOUR, unitPriceCents = 6500),
        PriceDraft(description = " ", unit = PriceUnit.JOB, unitPriceCents = 5),
      ),
      lines,
    )
    assertEquals(lines.size + 1, merged.size)
    assertEquals("what Loro read fills a common job", "120", merged[1].price)
    assertEquals(SetupPriceLine.Origin.STARTER, merged[1].origin)
    assertEquals("or adds a line", SetupPriceLine.Origin.READ, merged.last().origin)
    assertEquals("65", merged.last().price)

    assertEquals(
      "the same sentence as the list when nothing is found",
      "No encontré precios ahí. Dímelos con el trabajo y el precio: «pintura interior a 3 el pie».",
      SetupPrices.readFailure(ApiError("not_understood", 422), Lang.ES),
    )
    assertEquals(
      "and when Loro isn't connected",
      "Loro isn't connected yet. You can type your prices below.",
      SetupPrices.readFailure(ApiError("ai_setup", 501), Lang.EN),
    )
    assertEquals(
      "a plan limit is explained, not called an error",
      "You've reached your plan's assistant limit this month. You can still type the invoice yourself.",
      SetupPrices.readFailure(ApiError("limit_ai", 402), Lang.EN),
    )
    assertEquals("No hay conexión. Revisa tu internet e intenta otra vez.", SetupPrices.readFailure(ApiError.offline(), Lang.ES))
  }

  @Test
  fun theStepsOwnModel() = runTest {
    val server = PriceServer()
    val p = SetupPricesModel(server)
    assertEquals(SetupPricesModel.Load.IDLE, p.load)
    assertTrue("nothing asked until the step shows", p.lines.isEmpty())
    p.loadStarters()
    p.loadStarters()
    assertEquals(SetupPricesModel.Load.READY, p.load)
    assertEquals(4, p.lines.size)
    assertEquals("the common jobs are asked for once", 1, server.loads)
    assertTrue(p.save(Lang.ES))
    assertTrue("nothing filled in saves nothing and moves on", server.saved.isEmpty())

    server.readReply = listOf(
      PriceDraft(description = "Pintura exterior", unit = PriceUnit.SQFT, unitPriceCents = 400),
      PriceDraft(description = "Mano de obra", unit = PriceUnit.HOUR, unitPriceCents = 6500),
    )
    p.text = "cobro 4 el pie de exterior y 65 la hora"
    assertTrue(p.canRead)
    assertTrue(p.read(Lang.ES))
    assertEquals(5, p.lines.size)
    assertEquals("4", p.lines[0].price)
    assertTrue(p.text.isEmpty())
    assertNull("Leer fills the step, saving nothing", p.readError)
    assertFalse(p.canRead)

    server.readReply = emptyList()
    p.text = "hola"
    assertFalse(p.read(Lang.ES))
    assertEquals("nothing found is said in words, and what he wrote stays", "hola", p.text)
    assertTrue(p.readError != null)
    p.text = ""

    val typed = p.add()
    assertEquals(6, p.lines.size)
    assertEquals("Agregar adds an empty line to type", SetupPriceLine.Origin.TYPED, p.lines.last().origin)
    p.change(typed) { it.copy(description = "Lavado", price = "95") }
    assertEquals("95", p.lines.last().price)
    p.remove(typed)
    assertEquals("and it can be taken off", 5, p.lines.size)

    server.fails = ApiError.offline()
    assertFalse(p.save(Lang.ES))
    assertTrue("a failed save stays on the step and says why", p.saveError?.startsWith("No hay conexión.") == true)
    assertFalse(p.saving)
    server.fails = null
    assertTrue(p.save(Lang.ES))
    assertEquals("Next saves the filled lines", listOf("Pintura exterior", "Mano de obra"), server.saved.last().map { it.description })
    assertNull(p.saveError)

    val failing = SetupPricesModel(SampleService(failWith = ApiError.offline()))
    failing.loadStarters()
    assertEquals(SetupPricesModel.Load.FAILED, failing.load)
    assertTrue("without the common jobs the step still stands", failing.lines.isEmpty())
    assertEquals(SetupPricesModel.Load.FAILED, SetupPricesModel(server, loadFailed = true).load)
    assertEquals("can be drawn loaded or failed", SetupPricesModel.Load.READY, SetupPricesModel(server, starters = starters).load)
  }

  @Test
  fun insideTheSetup() = runTest {
    // After the answers are saved, never part of what `setup` sends.
    val s = SetupAnswers(lang = Lang.ES, name = "Pintura Hernández", trade = "painting", legalEntity = "llc", hasEin = true, hasSite = false, state = "MD")
    val flowServer = PriceServer()
    val flow = SetupModel(flowServer, s, step = SetupStep.VOICE)
    flow.next()
    assertEquals(SetupStep.PRICES, flow.step)
    assertEquals(1, flowServer.setups)
    assertTrue("the answers are saved once, before the prices step", flowServer.saved.isEmpty())
    assertEquals(LoroMood.Curious, flow.mood(SetupStep.PRICES))
    assertTrue("Loro is curious about prices, and not again on the logo", flow.mood(SetupStep.LOGO) != LoroMood.Curious)
    flow.prices.loadStarters()
    flow.prices.change(flow.prices.lines[0].id) { it.copy(price = "4.25") }
    flow.next()
    assertEquals(SetupStep.LOGO, flow.step)
    assertEquals(
      "Next on the prices step saves the prices (not the setup again) and moves on",
      listOf(listOf(PriceDraft(description = "Pintura exterior", unit = PriceUnit.SQFT, unitPriceCents = 425, trade = "painting"))),
      flowServer.saved.toList(),
    )
    assertEquals(1, flowServer.setups)

    val stuck = SetupModel(
      flowServer, s, step = SetupStep.PRICES,
      prices = SetupPricesModel(SampleService(failWith = ApiError.offline()), lines = listOf(SetupPriceLine(description = "Algo", price = "10"))),
    )
    var heard = 0
    stuck.onError = { heard += 1 }
    stuck.next()
    assertEquals(SetupStep.PRICES, stuck.step)
    assertTrue(stuck.prices.saveError != null)
    assertEquals(LoroMood.Sorry, stuck.mood(SetupStep.PRICES))
    assertEquals("a failed save of prices stays, with Loro sorry, and tells the app", 1, heard)
    stuck.skipPrices()
    assertEquals("and Saltar still gets him out", SetupStep.LOGO, stuck.step)
  }
}
