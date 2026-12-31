package com.loroai.app.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** How long Loro waits after the last word: longer while the thought looks unfinished. */
class VoicePauseTest {
  @Test
  fun aFinishedThoughtWaitsLessThanAnUnfinishedOne() {
    assertEquals(2.4, VoicePause.after("Factura para María por pintar la sala"), 1e-9)
    assertEquals(3.6, VoicePause.after("Factura para María por pintar la sala y"), 1e-9)
    assertEquals(2.4, VoicePause.after("Invoice for John, interior painting, 450 dollars"), 1e-9)
    assertEquals(3.6, VoicePause.after("Invoice for John, interior painting for"), 1e-9)
  }

  @Test
  fun fewerThanFourWordsIsBarelyStarted() {
    assertTrue(VoicePause.unfinished("Factura"))
    assertTrue(VoicePause.unfinished("Factura para María"))
    assertFalse(VoicePause.unfinished("Factura para María Rodríguez"))
    // Nothing heard yet counts as unfinished too (the nine seconds for a first word are the engine's).
    assertTrue(VoicePause.unfinished(""))
  }

  @Test
  fun theLastWordIsReadWithoutCapitalsOrPunctuation() {
    assertTrue(VoicePause.unfinished("Cambié el calentador de agua Y,"))
    assertTrue(VoicePause.unfinished("Le puse la llave nueva, también…"))
    assertTrue(VoicePause.unfinished("Pinté la sala, el total"))
    assertTrue(VoicePause.unfinished("El calentador nuevo me cuesta"))
    assertTrue(VoicePause.unfinished("I replaced the water heater and"))
    assertTrue(VoicePause.unfinished("The new heater and the labor COSTS:"))
    assertFalse(VoicePause.unfinished("Cambié el calentador de agua, mil doscientos."))
    assertFalse(VoicePause.unfinished("Replaced the water heater, twelve hundred dollars!"))
    assertEquals(listOf("pinté", "la", "sala", "450"), VoicePause.words("  Pinté la sala, \$450. "))
  }

  @Test
  fun everyWordOfTheSharedListCounts() {
    val es = "y e o u ni de del la el los las un una unos unas para por con en a al que más mas también tambien pero como son es cuesta cuestan vale cobré cobre total precio"
    val en = "and or the a an for to of with in at plus also but is was costs cost price total by"
    for (word in (es + " " + en).split(" ")) {
      assertTrue(word, VoicePause.unfinished("uno dos tres cuatro $word"))
    }
    assertEquals(56, VoicePause.trailing.size)
    assertFalse(VoicePause.unfinished("uno dos tres cuatro cinco"))
  }

  @Test
  fun whenTheRecognizerClosesASentenceEarlyTheRestOfThePauseIsStillListenedTo() {
    val done = "Factura para María por pintar la sala"
    val open = "Factura para María por pintar la sala y"
    // One second after the last word: 1.4 s left of 2.4, 2.6 s left of 3.6.
    assertEquals(1.4, VoicePause.keepListening(done, 1.0, 0)!!, 1e-9)
    assertEquals(2.6, VoicePause.keepListening(open, 1.0, 0)!!, 1e-9)
    // The pause is used up (or nearly): the turn is over.
    assertNull(VoicePause.keepListening(done, 2.4, 0))
    assertNull(VoicePause.keepListening(done, 2.2, 0))
    assertNull(VoicePause.keepListening(done, 30.0, 0))
    // Nothing was said: nothing to wait for.
    assertNull(VoicePause.keepListening("", 0.0, 0))
    assertNull(VoicePause.keepListening("   ", 0.0, 0))
    // A turn doesn't go back to listening for ever.
    assertEquals(3.6, VoicePause.keepListening(open, 0.0, VoicePause.MAX_SEGMENTS - 1)!!, 1e-9)
    assertNull(VoicePause.keepListening(open, 0.0, VoicePause.MAX_SEGMENTS))
    // A clock that went backwards never makes the wait longer than the rule.
    assertEquals(3.6, VoicePause.keepListening(open, -5.0, 0)!!, 1e-9)
  }

  @Test
  fun aTurnHeardInPiecesIsJoinedInOrder() {
    assertEquals("Factura para María por pintar la sala", VoiceText.join("Factura para María", "por pintar la sala"))
    assertEquals("Factura para María", VoiceText.join("Factura para María", ""))
    assertEquals("Factura para María", VoiceText.join("Factura para María", null))
    assertEquals("por pintar la sala", VoiceText.join("", " por pintar la sala "))
  }
}
