package com.loroai.app.voice

import com.loroai.app.data.Lang
import com.loroai.app.data.Settings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The iPhone app's voice checks (native/Sources/LoroChecks/VoiceChecks.swift), one for one:
 * how Loro talks (the same cases as the web app's tests/persona.test.ts), the listening sound,
 * and cutting what he says into pieces so he starts on the first sentence while the rest is
 * still being made into sound.
 */
class VoiceChecksTest {
  private val pe = Persona(lang = Lang.ES, country = "PE", local = true)
  private val hn = Persona(lang = Lang.ES, country = "HN", local = true)
  private val neutral = Persona(lang = Lang.ES, country = "PE", local = false)
  private val en = Persona(lang = Lang.EN, country = "PE", local = false)
  private val summary = "Listo. Una factura para María: Pintura de sala, \$450. Total: \$450."

  // MARK: Persona

  @Test
  fun whatFriendsAreCalled() {
    assertEquals("causa", pe.friend)
    assertEquals("maje", hn.friend)
    assertTrue(neutral.friend.isEmpty())
    assertTrue(en.friend.isEmpty())
  }

  @Test
  fun noSlangForTheUS() {
    assertTrue(Persona(lang = Lang.ES, country = "US", local = true).friend.isEmpty())
  }

  @Test
  fun answersInHisManner() {
    assertEquals("Ya, causa, ahorita te la armo.", pe.ack(pick = 0))
    assertEquals("Dale, maje, ya te la armo.", hn.ack(pick = 0))
  }

  @Test
  fun neutralAndEnglish() {
    assertEquals("Dale, ya te la armo.", neutral.ack(pick = 0))
    assertEquals("Got it, putting it together.", en.ack(pick = 0))
  }

  @Test
  fun notAlwaysTheSameWords() {
    assertEquals(3, (0 until 3).map { pe.ack(pick = it) }.toSet().size)
  }

  @Test
  fun onlyTheOpenerChanges() {
    assertEquals("¡Listo, causa! Una factura para María: Pintura de sala, \$450. Total: \$450.", pe.flavor(summary, pick = 0))
  }

  @Test
  fun neutralKeepsTheStandardWording() {
    assertEquals(summary, neutral.flavor(summary, pick = 1))
  }

  @Test
  fun englishKeepsItToo() {
    val line = "Done. An invoice for Maria: Painting, \$450. Total: \$450."
    assertEquals(line, en.flavor(line, pick = 0))
  }

  @Test
  fun didntHear() {
    assertEquals("No te escuché, maje. Toca a Loro.", hn.flavor("No te escuché. Toca a Loro."))
  }

  @Test
  fun neutralLeavesIt() {
    assertEquals("No te escuché. Toca a Loro.", neutral.flavor("No te escuché. Toca a Loro."))
  }

  @Test
  fun beforeAQuestion() {
    assertEquals("Va, causa. ¿Cuántas manos de pintura?", pe.flavor("Bien. ¿Cuántas manos de pintura?", pick = 0))
  }

  @Test
  fun otherLinesUntouched() {
    assertEquals("¿Cuántas manos de pintura?", pe.flavor("¿Cuántas manos de pintura?"))
  }

  @Test
  fun notAppliedTwice() {
    val once = pe.flavor("Listo. Total: \$450.", pick = 0)
    assertEquals(once, pe.flavor(once, pick = 3))
  }

  @Test
  fun hisCountrysWayByDefault() {
    val s = Settings(lang = Lang.ES, country = "PE")
    assertTrue(Persona(s).local)
  }

  @Test
  fun neutralWhenHePickedTheUSLatinoVoice() {
    val s = Settings(lang = Lang.ES, country = "PE", voiceName = "openai:cedar:us")
    assertFalse(Persona(s).local)
  }

  @Test
  fun localWhenHePickedHisCountrysAccent() {
    val s = Settings(lang = Lang.ES, country = "PE", voiceName = "openai:marin:local")
    assertTrue(Persona(s).local)
  }

  @Test
  fun neutralInTheUS() {
    val s = Settings(lang = Lang.ES, country = "US", voiceName = "")
    assertFalse(Persona(s).local)
  }

  // Not in the iPhone's list, but the same rule: every line he can pick is one of his own.

  @Test
  fun everyPickIsOneOfHisLines() {
    for (p in listOf(pe, hn, neutral, en)) {
      for (n in -7..7) assertTrue(p.acks.contains(p.ack(pick = n)))
      assertEquals(3, p.acks.size)
      assertEquals(3, p.readies.size)
      assertEquals(2, p.gos.size)
    }
  }

  @Test
  fun englishNeverSpeaksLocal() {
    assertFalse(Persona(Settings(lang = Lang.EN, country = "PE")).local)
    assertFalse(Persona(Settings(lang = Lang.EN, country = "PE", voiceName = "openai:marin:local")).local)
    // An English voice picked while the account is in Spanish: his country's way still.
    assertTrue(Persona(Settings(lang = Lang.ES, country = "MX", voiceName = "openai:ash:en")).local)
  }

  // MARK: The listening sound

  @Test
  fun theListeningSoundIsARealWav() {
    val up = Earcon.tone(rising = true)
    assertTrue(up.size > 44)
    assertEquals("RIFF", String(up.copyOfRange(0, 4), Charsets.US_ASCII))
    assertEquals("WAVE", String(up.copyOfRange(8, 12), Charsets.US_ASCII))
  }

  @Test
  fun openingAndClosingSoundDifferent() {
    assertFalse(Earcon.tone(rising = false).contentEquals(Earcon.tone(rising = true)))
  }

  @Test
  fun theSoundIsTwoSoftNotes() {
    val up = Earcon.samples(rising = true)
    // Two notes of 85 ms at 44.1 kHz, and the WAV is those samples after a 44-byte header.
    assertEquals(2 * (Earcon.RATE * Earcon.NOTE_SECONDS).toInt(), up.size)
    assertEquals(44 + up.size * 2, Earcon.tone(rising = true).size)
    // It starts and ends in silence (no click) and never gets loud.
    assertEquals(0, up.first().toInt())
    assertTrue(kotlin.math.abs(up.last().toInt()) < 400)
    assertTrue(up.all { kotlin.math.abs(it.toInt()) <= (0.32 * Short.MAX_VALUE).toInt() + 1 })
    assertTrue(up.any { kotlin.math.abs(it.toInt()) > 5000 })
    assertEquals(170L, Earcon.millis())
  }

  // MARK: Pieces

  @Test
  fun piecesNothing() {
    assertEquals(emptyList<String>(), VoicePieces.split(""))
    assertEquals(emptyList<String>(), VoicePieces.split("   \n "))
  }

  @Test
  fun oneShortSentenceStaysWhole() {
    assertEquals(listOf("Hola."), VoicePieces.split("Hola."))
  }

  @Test
  fun aLongReplyIsCut() {
    val text = "Listo. Una factura para María Fernanda Rodríguez: pintura interior de sala y comedor, \$450, y materiales, \$120. Total: \$570. Revisa los precios sugeridos antes de seguir, por favor."
    val p = VoicePieces.split(text)
    assertTrue(p.size >= 2)
    // The first piece isn't a stub.
    assertTrue(p.first().length >= 25)
    // Nothing lost.
    assertEquals(text, p.joinToString(" "))
  }

  @Test
  fun aShortReplyIsOneBreath() {
    // 170 characters or fewer: one request to the voice, one piece of sound, however many sentences.
    val text = "Listo. Una factura para María: pintura de sala, \$450. Total: \$450. Revisa los precios sugeridos antes de seguir."
    assertEquals(listOf(text), VoicePieces.split(text))
    assertEquals(listOf("¡De nada, causa! Aquí estoy."), VoicePieces.split("  ¡De nada, causa!\n Aquí estoy. "))
    val edge = "a".repeat(VoicePieces.ONE_BREATH - 1) + "."
    assertEquals(1, VoicePieces.split(edge).size)
  }

  @Test
  fun aDecimalPointDoesntEndASentence() {
    assertEquals(1, VoicePieces.split("El total es \$1,350.50 y vence el 4.").size)
  }

  @Test
  fun laterPiecesMergeUpToTheLimit() {
    val sentence = "Esta es una oración de relleno que mide bastante."
    val text = List(8) { sentence }.joinToString(" ")
    val p = VoicePieces.split(text)
    assertEquals(text, p.joinToString(" "))
    // The first piece is one sentence; the rest are as long as they can be, never over the limit.
    assertEquals(sentence, p.first())
    assertTrue(p.drop(1).all { it.length <= VoicePieces.LATER_MAX })
    assertTrue(p.size < 8)
  }

  @Test
  fun aShortOpenerJoinsTheNextSentence() {
    assertEquals(
      listOf("Bien. ¿Cuántas manos de pintura?"),
      VoicePieces.split("Bien. ¿Cuántas manos de pintura?"),
    )
    assertEquals(listOf("¡Listo!"), VoicePieces.split("  ¡Listo!  "))
  }
}
