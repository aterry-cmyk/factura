package com.loroai.app.docs

import com.loroai.app.data.*
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// "Mis precios": the list's model, check for check the iPhone app's
// native/Sources/LoroChecks/PricesChecks.swift (`priceModelChecks`).

/** A stand-in server that remembers what it was asked about prices; everything else is the sample's. */
private class PriceServer(private val base: SampleService = SampleService()) : LoroService by base {
  var list: MyPrices = Sample.prices
  var fails: ApiError? = null
  var readReply: List<PriceDraft> = emptyList()
  val saved = ArrayList<List<PriceDraft>>()
  val deleted = ArrayList<String>()
  var loads = 0

  private fun step() {
    val e = fails
    if (e != null) throw e
  }

  override suspend fun myPrices(): MyPrices {
    loads += 1
    step()
    return list
  }

  override suspend fun saveMyPrices(lines: List<PriceDraft>): List<PriceItem> {
    step()
    saved.add(lines)
    val items = list.items.toMutableList()
    lines.forEachIndexed { n, l ->
      val i = items.indexOfFirst { it.id == l.id }
      if (i >= 0) {
        items[i] = items[i].copy(description = l.description, unit = l.unit, unitPriceCents = l.unitPriceCents)
      } else {
        items.add(PriceItem("s${saved.size}-$n", l.description, l.unit, l.unitPriceCents, l.trade ?: ""))
      }
    }
    list = list.copy(items = items)
    return items
  }

  override suspend fun deleteMyPrice(id: String) {
    step()
    deleted.add(id)
    list = list.copy(items = list.items.filter { it.id != id })
  }

  override suspend fun readMyPrices(text: String): List<PriceDraft> {
    step()
    return readReply
  }
}

class MyPricesModelTest {
  private val explain: (Throwable) -> String = { Words(Lang.ES).error(it) }
  private val missingPrice = listOf(PricesLogic.Missing.PRICE)

  @Test
  fun theListsModel() = runTest {
    // Loading
    val server = PriceServer()
    val m = MyPricesModel(server, Lang.ES, explain)
    assertTrue("opens loading, with nothing to save", m.phase == LoadPhase.Loading && m.lines.isEmpty() && !m.canSave)
    m.load()
    assertTrue("the list and the common jobs arrive", m.phase == LoadPhase.Ready && m.lines.size == 3 && m.openStarters.size == 4 && !m.canSave)
    assertEquals("grouped by trade", listOf("Pintura", "General"), m.groups.map { it.title })
    assertEquals(3, m.savedCount)

    // Common jobs: a price beside one makes it something to save
    m.setStarterPrice("painting.exterior", "4.25")
    m.setStarterPrice("drywall.patch", "0")
    assertTrue("a filled common job can be saved", m.canSave && m.pending.size == 1)
    assertEquals("a zero says so", "Pon un precio mayor que cero.", m.starterProblem(Sample.prices.starters[2]))
    assertNull(m.starterProblem(Sample.prices.starters[0]))

    // Telling Loro
    server.readReply = listOf(
      PriceDraft(description = "pintura interior", unit = PriceUnit.SQFT, unitPriceCents = 350),
      PriceDraft(description = "Ayudante", unit = PriceUnit.HOUR, unitPriceCents = 0),
    )
    m.text = "  "
    assertFalse(m.read())
    assertTrue("nothing typed, nothing read", m.lines.size == 3 && !m.reading)
    m.text = "cobro 3.50 el pie de pintura interior"
    assertTrue("with words in the box, Leer reads", m.canRead)
    assertTrue(m.read())
    assertTrue(
      "what Loro read joins the list, not saved, at the top",
      m.lines.size == 4 && m.text.isEmpty() && m.readError == null && m.groups.first().id == "new",
    )
    assertTrue("reading saves nothing", server.saved.isEmpty())
    val helper = m.lines[3]
    assertEquals("a read line without a price says what it needs", missingPrice, m.missing(helper))
    assertTrue(m.missing(m.lines[0]).isEmpty())

    // Saving: only the complete ones go, the list becomes the server's, the rest stay
    assertTrue(m.save())
    assertEquals(1, server.saved.size)
    assertEquals(
      "Guardar sends the changed line and the filled common job, nothing else",
      listOf("Pintura interior", "Pintura exterior"),
      server.saved[0].map { it.description },
    )
    assertEquals("p1", server.saved[0][0].id)
    assertEquals(350, server.saved[0][0].unitPriceCents)
    assertEquals("says Guardado", MyPricesModel.Notice(true, "Guardado"), m.notice)
    assertEquals(5, m.lines.size)
    assertEquals("the incomplete line stays, not saved", listOf("Ayudante"), m.lines.filter { it.isNew }.map { it.description })
    assertEquals("the saved common job leaves the offers", 3, m.openStarters.size)
    assertNull(m.starterPrices["painting.exterior"])
    assertEquals("the zero stays to fix", "0", m.starterPrices["drywall.patch"])
    assertTrue(!m.canSave && m.triedSave)
    assertEquals(4, m.savedCount)

    // "Guardado" leaves when the screen says its moment is over; another notice is left alone.
    m.dismiss(MyPricesModel.Notice(false, "otra cosa"))
    assertEquals(MyPricesModel.Notice(true, "Guardado"), m.notice)
    m.dismiss(MyPricesModel.Notice(true, "Guardado"))
    assertNull(m.notice)

    // Editing in place
    val added = m.add()
    assertTrue("Agregar opens a new empty line, with no complaint yet", m.editing == added && m.lines.size == 6 && m.missing(m.lines[5]).isEmpty())
    m.edit("p3")
    assertTrue("opening another line closes the empty one and drops it", m.editing == "p3" && m.lines.size == 5)
    m.setLine("p3") { it.copy(price = "70") }
    assertTrue(m.canSave)
    assertEquals(
      "an edited line is what Guardar would send",
      listOf(PriceDraft(id = "p3", description = "Mano de obra", unit = PriceUnit.HOUR, unitPriceCents = 7000)),
      m.pending,
    )
    m.closeEditor()
    assertTrue("Listo closes the editor and keeps the change", m.editing == null && m.lines.size == 5)

    // Removing
    assertTrue("removing asks first only when something saved would be lost", m.asksBeforeRemoving("p2") && !m.asksBeforeRemoving(helper.id))
    assertTrue(m.remove(helper.id))
    assertTrue("an unsaved line just goes away", m.lines.size == 4 && server.deleted.isEmpty())
    assertTrue(m.remove("p2"))
    assertEquals("a saved line is removed on the server too", listOf("p2"), server.deleted)
    assertTrue(m.lines.none { it.id == "p2" })

    // A refresh keeps what isn't saved
    m.load()
    assertEquals("a refresh doesn't throw away an unsaved change", "70", m.lines.first { it.id == "p3" }.price)
    assertTrue(m.canSave)

    // Failures
    server.fails = ApiError.offline()
    assertFalse(m.save())
    assertEquals(
      "a failed save says why",
      MyPricesModel.Notice(false, "No hay conexión. Revisa tu internet e intenta otra vez."),
      m.notice,
    )
    assertTrue("and keeps everything", m.canSave && !m.saving)
    assertFalse(m.remove("p1"))
    assertTrue("a failed removal leaves the line", m.lines.any { it.id == "p1" } && m.notice?.ok == false)
    assertNull(m.removing)
    m.text = "algo"
    server.fails = ApiError("not_understood", 422)
    assertFalse(m.read())
    assertTrue("nothing understood says how to say it", m.readError?.startsWith("No encontré precios ahí.") == true)
    assertEquals("and keeps his words", "algo", m.text)
    server.fails = ApiError("limit_ai", 402)
    assertFalse(m.read())
    assertEquals("a plan limit is explained", Words(Lang.ES).message("limit_ai"), m.readError)
    server.fails = null
    server.readReply = listOf(PriceDraft(description = "", unit = PriceUnit.JOB, unitPriceCents = 0))
    assertFalse(m.read())
    assertTrue("an empty answer is «no prices found», not a blank row", m.readError?.startsWith("No encontré precios ahí.") == true)
    assertFalse(m.reading)
  }

  @Test
  fun aFailedFirstLoadIsTheErrorPageARefreshKeepsTheList() = runTest {
    var told = 0
    val down = MyPricesModel(SampleService(failWith = ApiError.offline()), Lang.EN, {
      told += 1
      "explained"
    })
    down.load()
    assertEquals("a failed first load is the error page, in the app's words", LoadPhase.Failed("explained"), down.phase)
    assertEquals(1, told)

    val preloaded = MyPricesModel(SampleService(failWith = ApiError.offline()), Lang.ES, explain, preloaded = Sample.prices)
    preloaded.load()
    assertTrue("a failed refresh keeps the list", preloaded.phase == LoadPhase.Ready && preloaded.lines.size == 3)

    assertEquals(
      "can open on the error page",
      LoadPhase.Failed("x"),
      MyPricesModel(SampleService(), Lang.ES, explain, preloaded = MyPrices(), failed = "x").phase,
    )

    down.retry()
    assertEquals("trying again asks again", 2, told)
  }
}
