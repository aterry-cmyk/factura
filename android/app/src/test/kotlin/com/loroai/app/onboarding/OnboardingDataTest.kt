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
    assertEquals("two plans; nobody picks a free one any more", listOf("invoicing", "crm"), PlanOption.all.map { it.id })
    assertEquals("at the web's prices", listOf("$49", "$250"), PlanOption.all.map { it.price })
    assertTrue("three lines each, in both languages", PlanOption.all.all { it.perksEs.size == 3 && it.perksEn.size == 3 })
    assertEquals("Invoicing is the popular one", listOf("invoicing"), PlanOption.all.filter { it.popular }.map { it.id })
    assertEquals(14, PlanOption.TRIAL_DAYS)
    assertEquals("each plan says the trial and the price after it", "14 días gratis, luego $49 al mes", PlanOption.invoicing.offer(es))
    assertEquals("14 días gratis, luego $250 al mes", PlanOption.crm.offer(es))
    assertEquals("and in English", "14 days free, then $49 a month", PlanOption.invoicing.offer(Lang.EN))
    assertEquals("free today comes first", "14 días gratis", PlanOption.trialWords(es))
    assertEquals(", then $250 a month", PlanOption.crm.afterTrial(Lang.EN))
    assertEquals(
      "Sin tarjeta. Al terminar la prueba, el equipo de Loro activa tu plan; el pago con tarjeta todavía no está en la app.",
      PlanOption.trialNote(es),
    )
    assertTrue(PlanOption.trialNote(Lang.EN).startsWith("No card needed.") && PlanOption.trialNote(Lang.EN).contains("card payments aren't in the app yet"))
    assertEquals("\"free\" is no longer something to pick", "plan_invalid", Signup.problem(SignupStep.PLAN, SignupAnswers(plan = "free")))
    assertNull(Signup.problem(SignupStep.PLAN, SignupAnswers()))
    assertEquals("Invoicing is picked to begin with", PlanOption.invoicing, PlanOption.find(PlanOption.DEFAULT_ID))
    assertNull("the free plan is gone from the choices", PlanOption.find("free"))
    assertNull(PlanOption.find("enterprise"))
    assertEquals("a new sign-up asks for Invoicing unless he picks the other", "invoicing", SignupAnswers().plan)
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
