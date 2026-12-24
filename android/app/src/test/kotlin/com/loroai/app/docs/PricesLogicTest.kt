package com.loroai.app.docs

import com.loroai.app.data.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// "Mis precios": the list's rules (PricesLogic.kt), check for check the iPhone app's
// native/Sources/LoroChecks/PricesChecks.swift (`priceRuleChecks`).

class PricesLogicTest {
  private val items = Sample.prices.items
  private val lines = items.map { PriceLine(it) }
  private val starters = Sample.prices.starters
  private val missingPrice = listOf(PricesLogic.Missing.PRICE)

  /** A complete line that was never saved. */
  private fun washing(): PriceLine = PriceLine(description = " Lavado a presión ", price = "95", unit = PriceUnit.HOUR)

  /** The saved lines with one changed, one new and complete, and two that can't be sent yet. */
  private fun mixed(): List<PriceLine> {
    val out = lines.toMutableList()
    out[1] = out[1].copy(price = "475")
    out.add(washing())
    out.add(PriceLine(description = "Sin precio"))
    out.add(PriceLine(price = "20"))
    return out
  }

  @Test
  fun aTypedPrice() {
    assertEquals(300, PricesLogic.cents("3"))
    assertEquals(6550, PricesLogic.cents(" 65.50 "))
    assertEquals("what Money.parse accepts", 125_000, PricesLogic.cents("\$1,250"))
    assertNull("nothing isn't a price", PricesLogic.cents(""))
    assertNull("zero isn't a price", PricesLogic.cents("0"))
    assertNull(PricesLogic.cents("0.00"))
    assertNull("words aren't a price", PricesLogic.cents("tres"))
    assertNull(PricesLogic.cents("."))
    assertEquals("up to \$1,000,000 a unit", 100_000_000, PricesLogic.cents("1000000"))
    assertNull(PricesLogic.cents("1000000.01"))
    // The number pad's comma is the decimal key.
    assertEquals("3.5", PricesLogic.cleanPrice("3,5"))
    assertEquals("3.", PricesLogic.cleanPrice("3,"))
    assertEquals("0.75", PricesLogic.cleanPrice("0,75"))
    // A thousands comma is dropped.
    assertEquals("1250", PricesLogic.cleanPrice("1,250"))
    assertEquals("1250.00", PricesLogic.cleanPrice("1,250.00"))
    assertEquals("12500000", PricesLogic.cleanPrice("12,500,000"))
    // Digits and one dot, two decimals.
    assertEquals("65.50", PricesLogic.cleanPrice("\$ 65.509"))
    assertEquals("6.55", PricesLogic.cleanPrice("6.5.5"))
    assertEquals("", PricesLogic.cleanPrice("abc"))
    assertEquals("450", PricesLogic.cleanPrice("450"))
  }

  @Test
  fun aSavedLineReadsAsItIsAndIsntUnsavedUntilSomethingChanges() {
    assertEquals("a saved line fills its fields from the server", "3", lines[0].price)
    assertEquals(300, lines[0].cents)
    assertEquals("450", lines[1].price)
    assertFalse(lines[0].isNew)
    assertTrue("saved lines have nothing to send", lines.all { !PricesLogic.changed(it) && PricesLogic.complete(it) && PricesLogic.draft(it) == null })

    var edited = lines[0].copy(price = "3.50")
    assertTrue(PricesLogic.changed(edited))
    assertEquals(
      "a changed price is sent with the line's id",
      PriceDraft(id = "p1", description = "Pintura interior", unit = PriceUnit.SQFT, unitPriceCents = 350, trade = "painting"),
      PricesLogic.draft(edited),
    )
    edited = edited.copy(price = "3.00")
    assertFalse("typing the same amount another way isn't a change", PricesLogic.changed(edited))
    edited = edited.copy(unit = PriceUnit.LF)
    assertTrue("a changed unit is a change", PricesLogic.changed(edited) && PricesLogic.draft(edited)?.unit == PriceUnit.LF)
    edited = lines[0].copy(description = "  Pintura interior  ")
    assertFalse("spaces around the description don't count", PricesLogic.changed(edited))
    edited = edited.copy(price = "")
    assertTrue(PricesLogic.changed(edited))
    assertEquals(missingPrice, PricesLogic.missing(edited))
    assertFalse(PricesLogic.complete(edited))
    assertNull("a line without a price is incomplete and isn't sent", PricesLogic.draft(edited))
  }

  @Test
  fun newLines() {
    var fresh = PriceLine()
    assertTrue("a new line starts empty", fresh.isNew && PricesLogic.isBlank(fresh))
    assertEquals("and incomplete", listOf(PricesLogic.Missing.DESCRIPTION, PricesLogic.Missing.PRICE), PricesLogic.missing(fresh))
    assertNull(PricesLogic.draft(fresh))
    fresh = fresh.copy(description = " Lavado a presión ")
    assertEquals("with a name it still needs a price", missingPrice, PricesLogic.missing(fresh))
    assertFalse(PricesLogic.isBlank(fresh))
    fresh = fresh.copy(price = "0")
    assertEquals("zero isn't a price", missingPrice, PricesLogic.missing(fresh))
    fresh = fresh.copy(price = "95", unit = PriceUnit.HOUR)
    assertTrue(PricesLogic.complete(fresh))
    assertEquals(
      "a complete new line is sent without an id or a trade",
      PriceDraft(description = "Lavado a presión", unit = PriceUnit.HOUR, unitPriceCents = 9500),
      PricesLogic.draft(fresh),
    )
    assertEquals("Escribe el trabajo.", PricesLogic.Missing.DESCRIPTION.message(Lang.ES))
    assertEquals("Enter a price above zero.", PricesLogic.Missing.PRICE.message(Lang.EN))
  }

  @Test
  fun whatGoesToTheServer() {
    val sent = PricesLogic.drafts(mixed())
    assertEquals("only complete, unsaved lines are sent", 2, sent.size)
    assertEquals("p2", sent[0].id)
    assertEquals(47_500, sent[0].unitPriceCents)
    assertEquals("Lavado a presión", sent[1].description)

    val withStarters = PricesLogic.drafts(lines, starters, mapOf("painting.exterior" to "4.25", "drywall.patch" to "0", "drywall.hang" to ""))
    assertEquals(
      "a common job with a price is a line to save; zero and empty aren't",
      listOf(PriceDraft(description = "Pintura exterior", unit = PriceUnit.SQFT, unitPriceCents = 425, trade = "painting")),
      withStarters,
    )
    assertNull(PricesLogic.draft(starters[0], ""))
    assertEquals("a common job keeps its trade", "drywall", PricesLogic.draft(starters[2], "85")?.trade)
  }

  @Test
  fun commonJobsAlreadyInTheListArentOfferedAgain() {
    val has = lines + PriceLine(description = "PINTURA  exterior", price = "4", unit = PriceUnit.SQFT)
    assertEquals(
      "a common job already listed (any capitals) is not offered",
      listOf("painting.cabinets", "drywall.patch", "drywall.hang"),
      PricesLogic.openStarters(starters, has).map { it.key },
    )
    val other = lines + PriceLine(description = "Pintura exterior", price = "400", unit = PriceUnit.JOB)
    assertEquals("the same name with another unit is a different job", 4, PricesLogic.openStarters(starters, other).size)
    assertEquals(
      "same job: description and unit, whatever the capitals and spaces",
      PricesLogic.key("pintura interior", PriceUnit.SQFT),
      PricesLogic.key("  Pintura   Interior ", PriceUnit.SQFT),
    )
    assertTrue(PricesLogic.key("Pintura interior", PriceUnit.SQFT) != PricesLogic.key("Pintura interior", PriceUnit.ROOM))
  }

  @Test
  fun whatLoroRead() {
    val read = listOf(
      PriceDraft(description = "pintura INTERIOR", unit = PriceUnit.SQFT, unitPriceCents = 350),
      PriceDraft(description = "Mano de obra", unit = PriceUnit.HOUR, unitPriceCents = 6500),
      PriceDraft(description = "Pintura exterior", unit = PriceUnit.SQFT, unitPriceCents = 425),
      PriceDraft(description = "Lavado a presión", unit = PriceUnit.JOB, unitPriceCents = 28_000, trade = "cleaning"),
      PriceDraft(description = "lavado a presión", unit = PriceUnit.JOB, unitPriceCents = 30_000),
      PriceDraft(description = "   ", unit = PriceUnit.JOB, unitPriceCents = 100),
    )
    val merged = PricesLogic.merge(read, lines, starters)
    assertEquals("no second row for a job already there, none for an empty one", 5, merged.size)
    assertTrue(
      "a job he has gets the new price, and is now unsaved",
      merged[0].id == "p1" && merged[0].price == "3.50" && merged[0].description == "Pintura interior" && PricesLogic.changed(merged[0]),
    )
    assertFalse("the same price as saved changes nothing", PricesLogic.changed(merged[2]))
    assertTrue(
      "a new one that is a common job takes its trade",
      merged[3].isNew && merged[3].description == "Pintura exterior" && merged[3].trade == "painting" && merged[3].price == "4.25",
    )
    assertTrue("said twice, the last price wins", merged[4].isNew && merged[4].trade == "cleaning" && merged[4].price == "300")
    assertEquals("what was read is no longer offered as a common job", 3, PricesLogic.openStarters(starters, merged).size)
    assertEquals(
      "no price heard leaves the price to fill in",
      "",
      PricesLogic.merge(listOf(PriceDraft(description = "Algo", unit = PriceUnit.EACH, unitPriceCents = 0)), emptyList())[0].price,
    )
  }

  @Test
  fun afterTheServerAnswers() {
    val mixed = mixed()
    val afterSave = PricesLogic.refreshed(mixed, items + PriceItem("n1", "Lavado a presión", PriceUnit.HOUR, 9500)) { !PricesLogic.complete(it) }
    assertEquals("after a save: the server's list, then the lines that couldn't be sent", listOf("p1", "p2", "p3", "n1"), afterSave.map { it.id }.take(4))
    assertEquals(6, afterSave.size)
    assertTrue(
      "after a save: incomplete lines stay; sent ones are now saved",
      afterSave[4].description == "Sin precio" && afterSave[5].price == "20" && !afterSave[3].isNew,
    )

    val half = lines.toMutableList()
    half[0] = half[0].copy(price = "")
    val kept = PricesLogic.refreshed(half, items) { !PricesLogic.complete(it) }
    assertTrue(
      "after a save: a saved line left without a price stays as he left it",
      kept[0].price == "" && kept[0].saved?.id == "p1" && PricesLogic.changed(kept[0]),
    )

    val refreshed = PricesLogic.refreshed(mixed, items.drop(1)) { true }
    assertEquals("after a refresh: a line removed elsewhere is gone", listOf("p2", "p3"), refreshed.map { it.id }.take(2))
    assertEquals("after a refresh: unsaved changes are kept", "475", refreshed[0].price)
    assertEquals("after a refresh: new lines are kept", 5, refreshed.size)
  }

  @Test
  fun groups() {
    // The same twelve ids the setup offers, in its order (the server's own ids for the trades).
    assertEquals(
      listOf("painting", "remodeling", "roofing", "landscaping", "cleaning", "plumbing", "electrical", "flooring", "drywall", "hvac", "concrete", "other"),
      PricesLogic.tradeIds,
    )
    assertEquals("Pintura", PricesLogic.tradeName("painting", Lang.ES))
    assertEquals("HVAC", PricesLogic.tradeName("hvac", Lang.EN))
    assertEquals("none is General", "General", PricesLogic.tradeName("", Lang.ES))
    assertEquals("one the app doesn't know is General", "General", PricesLogic.tradeName("carpentry", Lang.EN))

    val all = listOf(
      PriceLine(PriceItem("a", "Mano de obra", PriceUnit.HOUR, 6500)),
      PriceLine(PriceItem("b", "Parche", PriceUnit.EACH, 8500, "drywall")),
      PriceLine(description = "Nuevo", price = "10"),
      PriceLine(PriceItem("c", "Pintura interior", PriceUnit.SQFT, 300, "painting")),
      PriceLine(PriceItem("d", "Otra cosa", PriceUnit.JOB, 100, "carpentry")),
    )
    val groups = PricesLogic.groups(all, Lang.ES)
    assertEquals("not saved yet, then the trades in order, then General", listOf("new", "painting", "drywall", "general"), groups.map { it.id })
    assertEquals(listOf("Nuevos", "Pintura", "Drywall", "General"), groups.map { it.title })
    assertEquals("no trade and unknown trades share General", listOf("a", "d"), groups[3].lines.map { it.id })
    assertEquals(1, groups[0].lines.size)
    assertEquals("in English", listOf("New", "Painting", "Drywall", "General"), PricesLogic.groups(all, Lang.EN).map { it.title })
    assertTrue("none for an empty list", PricesLogic.groups(emptyList(), Lang.ES).isEmpty())

    val changedSaved = all.toMutableList()
    changedSaved[3] = changedSaved[3].copy(price = "3.25")
    assertEquals("a saved line being changed stays in its trade", "c", PricesLogic.groups(changedSaved, Lang.ES)[1].lines[0].id)
  }

  @Test
  fun whyReadingFailed() {
    val es = Words(Lang.ES)
    assertEquals("a plan limit uses the plan's own sentence", es.message("limit_ai"), PricesLogic.readFailure(ApiError("limit_ai", 402), es))
    assertTrue("nothing found says how to say it", PricesLogic.readFailure(ApiError("not_understood", 422), es)?.startsWith("No encontré precios ahí.") == true)
    assertEquals(
      "not connected says he can type them",
      "Loro isn't connected yet. You can type your prices below.",
      PricesLogic.readFailure(ApiError("ai_setup", 501), Words(Lang.EN)),
    )
    assertNull("anything else falls to the usual sentence", PricesLogic.readFailure(ApiError.offline(), es))
  }

  @Test
  fun hisPricesAreAScreenOfTheAppMaterialPricesAreTheWebPage() {
    assertEquals("the path the app's root shows MyPricesView for", "app:prices", MorePaths.pricesPath)
    assertTrue(MorePaths.pricesPath != MorePaths.storyPath)
    assertEquals("the web page is named for what it is", "Precios de materiales", WebTitles.title("/prices", Words(Lang.ES)))
  }
}
