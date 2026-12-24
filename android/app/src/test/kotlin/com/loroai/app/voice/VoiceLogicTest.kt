package com.loroai.app.voice

import com.loroai.app.data.Lang
import com.loroai.app.data.Words
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

/** The plain parts of the voice engine: how loud, which language, what an error means. */
class VoiceLogicTest {
  private val es = Words(Lang.ES)
  private val en = Words(Lang.EN)

  // MARK: How loud

  @Test
  fun theMicrophonesDecibelsBecomeALevel() {
    assertEquals(0.0, VoiceLevels.fromRmsDb(-2f), 1e-9)
    assertEquals(1.0, VoiceLevels.fromRmsDb(10f), 1e-9)
    assertEquals(0.5, VoiceLevels.fromRmsDb(4f), 1e-9)
    // Never outside 0…1, whatever a recognizer reports.
    assertEquals(0.0, VoiceLevels.fromRmsDb(-40f), 1e-9)
    assertEquals(1.0, VoiceLevels.fromRmsDb(25f), 1e-9)
    assertEquals(0.0, VoiceLevels.fromRmsDb(Float.NaN), 1e-9)
  }

  @Test
  fun theLevelRisesFastAndFallsSlowly() {
    assertEquals(0.6, VoiceLevels.follow(0.0, 1.0), 1e-9)
    assertEquals(0.82, VoiceLevels.follow(1.0, 0.0), 1e-9)
    assertEquals(0.4, VoiceLevels.follow(0.4, 0.4), 1e-9)
    // It gets there in the end.
    var level = 0.0
    repeat(30) { level = VoiceLevels.follow(level, 1.0) }
    assertTrue(level > 0.999)
    repeat(60) { level = VoiceLevels.follow(level, 0.0) }
    assertTrue(level < 0.001)
  }

  @Test
  fun lorosOwnLevelMovesAndStaysInRange() {
    val levels = (0 until 400).map { VoiceLevels.spoken(it * 0.045) }
    assertTrue(levels.all { it in 0.15..0.95 })
    // It moves like speech: well above a murmur at times, well below full voice at others.
    assertTrue(levels.max() > 0.75)
    assertTrue(levels.min() < 0.3)
    assertEquals(0.75, VoiceLevels.towards(0.5, 1.0), 1e-9)
    assertEquals(0.25, VoiceLevels.towards(0.5, 0.0), 1e-9)
  }

  @Test
  fun aSpokenPieceIsOverInTime() {
    // The web app's rule: 4 seconds plus 110 ms a character.
    assertEquals(4000L, VoiceLevels.spokenLimitMs(0))
    assertEquals(4000L + 110L * 160, VoiceLevels.spokenLimitMs(160))
    assertEquals(4000L, VoiceLevels.spokenLimitMs(-5))
  }

  // MARK: Which language

  @Test
  fun theRecognizerIsAskedForUSSpanishOrEnglish() {
    assertEquals("es-US", VoiceLocales.recognizerTag(Lang.ES))
    assertEquals("en-US", VoiceLocales.recognizerTag(Lang.EN))
  }

  @Test
  fun thePhonesVoiceIsTriedInOrder() {
    val spanish = VoiceLocales.speech(Lang.ES)
    assertEquals(listOf("es-US", "es-MX", "es"), spanish.map { it.toLanguageTag() })
    assertTrue(spanish.all { it.language == "es" })
    val english = VoiceLocales.speech(Lang.EN)
    assertEquals(Locale.US, english.first())
    assertTrue(english.all { it.language == "en" })
  }

  @Test
  fun whenThePhonesVoiceTookTheLanguage() {
    // TextToSpeech: 0 available, 1 with the country, 2 with the variant; −1 missing data, −2 not supported.
    assertTrue(VoiceLocales.usable(0))
    assertTrue(VoiceLocales.usable(1))
    assertTrue(VoiceLocales.usable(2))
    assertFalse(VoiceLocales.usable(-1))
    assertFalse(VoiceLocales.usable(-2))
  }

  // MARK: What an error means

  @Test
  fun silenceEndsTheTurnWithWhatWasHeard() {
    assertEquals(ListenEnd.Quiet, ListenErrors.kind(ListenErrors.NO_MATCH))
    assertEquals(ListenEnd.Quiet, ListenErrors.kind(ListenErrors.SPEECH_TIMEOUT))
    assertEquals(ListenProblem.None, ListenErrors.problem(ListenErrors.NO_MATCH))
    assertEquals(ListenProblem.None, ListenErrors.problem(ListenErrors.SPEECH_TIMEOUT))
  }

  @Test
  fun aBusyRecognizerIsWorthOneMoreTry() {
    assertEquals(ListenEnd.Busy, ListenErrors.kind(ListenErrors.RECOGNIZER_BUSY))
    assertEquals(ListenEnd.Busy, ListenErrors.kind(ListenErrors.CLIENT))
    assertEquals(ListenProblem.Failed, ListenErrors.problem(ListenErrors.RECOGNIZER_BUSY))
  }

  @Test
  fun otherErrorsHaveAReason() {
    assertEquals(ListenProblem.NoPermission, ListenErrors.problem(ListenErrors.INSUFFICIENT_PERMISSIONS))
    assertEquals(ListenProblem.Network, ListenErrors.problem(ListenErrors.NETWORK))
    assertEquals(ListenProblem.Network, ListenErrors.problem(ListenErrors.NETWORK_TIMEOUT))
    assertEquals(ListenProblem.Language, ListenErrors.problem(ListenErrors.LANGUAGE_NOT_SUPPORTED))
    assertEquals(ListenProblem.Language, ListenErrors.problem(ListenErrors.LANGUAGE_UNAVAILABLE))
    assertEquals(ListenProblem.Failed, ListenErrors.problem(ListenErrors.AUDIO))
    assertEquals(ListenProblem.Failed, ListenErrors.problem(ListenErrors.SERVER))
    assertEquals(ListenProblem.Failed, ListenErrors.problem(ListenErrors.TOO_MANY_REQUESTS))
    // A code Android adds later is still an answer, not a crash.
    assertEquals(ListenProblem.Failed, ListenErrors.problem(99))
    assertEquals(ListenProblem.Failed, ListenErrors.problem(-1))
  }

  @Test
  fun theErrorCodesAreAndroids() {
    // android.speech.SpeechRecognizer.ERROR_*: part of Android's public API.
    assertEquals(1, ListenErrors.NETWORK_TIMEOUT)
    assertEquals(2, ListenErrors.NETWORK)
    assertEquals(3, ListenErrors.AUDIO)
    assertEquals(4, ListenErrors.SERVER)
    assertEquals(5, ListenErrors.CLIENT)
    assertEquals(6, ListenErrors.SPEECH_TIMEOUT)
    assertEquals(7, ListenErrors.NO_MATCH)
    assertEquals(8, ListenErrors.RECOGNIZER_BUSY)
    assertEquals(9, ListenErrors.INSUFFICIENT_PERMISSIONS)
  }

  // MARK: The words as they arrive

  @Test
  fun theWordsSoFar() {
    assertEquals("Factura para Juan", VoiceText.live("Factura para", "Juan"))
    assertEquals("Factura para", VoiceText.live(" Factura para ", null))
    assertEquals("Juan", VoiceText.live("", "Juan"))
    assertEquals("", VoiceText.live(null, null))
  }

  @Test
  fun theTurnEndsWithTheFinalWordsOrWhatWasHeard() {
    assertEquals("Factura para Juan, 2200", VoiceText.ending(" Factura para Juan, 2200 ", "factura para"))
    assertEquals("factura para", VoiceText.ending("", " factura para "))
    assertEquals("factura para", VoiceText.ending(null, "factura para"))
    assertEquals("", VoiceText.ending(null, ""))
  }

  // MARK: What Loro says when he can't listen

  @Test
  fun whyHeCantListen() {
    assertEquals(
      "Loro necesita permiso para usar el micrófono. Dáselo en Ajustes del teléfono.",
      ListenWording.cantListen(ListenProblem.NoPermission, es),
    )
    assertEquals(
      "Loro needs permission to use the microphone. Allow it in the phone's Settings.",
      ListenWording.cantListen(ListenProblem.NoPermission, en),
    )
    assertEquals("No pude abrir el micrófono. Intenta otra vez.", ListenWording.cantListen(ListenProblem.Failed, es))
    assertEquals("I couldn't open the microphone. Try again.", ListenWording.cantListen(ListenProblem.Failed, en))
    assertEquals(ListenWording.cantListen(ListenProblem.Failed, es), ListenWording.cantListen(ListenProblem.None, es))
    // Every reason has its own sentence in both languages.
    for (problem in ListenProblem.entries) {
      assertTrue(ListenWording.cantListen(problem, es).isNotBlank())
      assertNotEquals(ListenWording.cantListen(problem, es), ListenWording.cantListen(problem, en))
    }
    assertNotEquals(ListenWording.cantListen(ListenProblem.NoRecognizer, es), ListenWording.cantListen(ListenProblem.Failed, es))
  }
}
