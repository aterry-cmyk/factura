package com.loroai.app.onboarding

import com.loroai.app.data.Lang
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// The fixed lists the questions choose from (native/Sources/LoroChecks/OnboardingChecks.swift).

class OnboardingDataTest {
  private val es = Lang.ES

  @Test
  fun thePlans() {
    assertEquals(listOf("free", "invoicing", "crm"), PlanOption.all.map { it.id })
    assertEquals("three plans, at the web's prices", listOf("$0", "$49", "$250"), PlanOption.all.map { it.price })
    assertTrue("three lines each, in both languages", PlanOption.all.all { it.perksEs.size == 3 && it.perksEn.size == 3 })
    assertEquals("Invoicing is the popular one", listOf("invoicing"), PlanOption.all.filter { it.popular }.map { it.id })
    assertFalse("Free isn't paid", PlanOption.free.paid)
    assertTrue(PlanOption.crm.paid)
    assertEquals("para empezar", PlanOption.free.priceNote(es))
    assertEquals("the words under the price", "a month", PlanOption.crm.priceNote(Lang.EN))
    assertEquals(PlanOption.invoicing, PlanOption.find(PlanOption.DEFAULT_ID))
    assertNull(PlanOption.find("enterprise"))
  }

  @Test
  fun thePlaces() {
    assertEquals(52, Places.states.size)
    assertEquals("50 states, DC and Puerto Rico, no repeats", 52, Places.states.map { it.code }.toSet().size)
    assertTrue(Places.state("PR") != null && Places.state("DC") != null)
    assertEquals(14, Places.countries.size)
    assertEquals("14 countries, the US first", "US", Places.countries.first().code)
    assertEquals("México", Places.country("MX")?.es)
    assertEquals("searching states by name", listOf("NH", "NJ", "NM", "NY"), Places.search(Places.states, "new", es).map { it.code })
    assertEquals("or by code", listOf("MD"), Places.search(Places.states, " md ", es).map { it.code })
    assertEquals(listOf("MX"), Places.search(Places.countries, "mexico", es).map { it.code })
    assertEquals("accents and capitals don't matter", listOf("PE"), Places.search(Places.countries, "PERU", es).map { it.code })
    assertEquals("nothing typed shows all", 52, Places.search(Places.states, "", es).size)
    assertTrue("nonsense shows none", Places.search(Places.states, "zzz", es).isEmpty())
  }

  @Test
  fun theTrades() {
    assertEquals(12, Trade.all.size)
    assertTrue(Trade.known("hvac"))
    assertFalse("the twelve trades", Trade.known("baking"))
    assertEquals("the known trades in saved text, once each", listOf("painting", "drywall"), Trade.list("painting, drywall,baking,painting"))
    assertTrue(Trade.list("").isEmpty())
    assertEquals("a second trade is added after the first", "painting,drywall", Trade.toggled("drywall", "painting"))
    assertEquals("tapping one again takes it off", "drywall", Trade.toggled("painting", "painting,drywall"))
    assertEquals("an unknown one changes nothing", "painting", Trade.toggled("baking", "painting"))
    assertEquals("", Trade.toggled("painting", "painting"))
  }

  @Test
  fun waysToGetPaidAndTheChoices() {
    assertEquals("ways to get paid, in the web's order", listOf("check", "zelle", "venmo", "cash", "bank", "card", "other"), PayKind.entries.map { it.raw })
    assertNull("cash asks nothing", PayKind.CASH.detailLabel(es))
    assertEquals("Zelle", PayKind.ZELLE.title(es))
    assertEquals("Al recibirla", SetupChoices.dueLabel(0, es))
    assertEquals("15 days", SetupChoices.dueLabel(15, Lang.EN))
    assertEquals("No recordar", SetupChoices.reminderLabel(0, es))
    assertEquals("due and reminder labels", "Cada 7 días", SetupChoices.reminderLabel(7, es))
    assertEquals("Todavía no", SetupChoices.legalLabel("none", es))
  }
}
