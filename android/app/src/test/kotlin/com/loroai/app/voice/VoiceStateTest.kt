package com.loroai.app.voice

import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.Words
import com.loroai.app.kit.LoroMood
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the voice screen and Home show in each state, and the words on them. */
class VoiceStateTest {
  private val es = Words(Lang.ES)
  private val en = Words(Lang.EN)

  private val phases: List<VoicePhase> = listOf(
    VoicePhase.Idle, VoicePhase.Starting, VoicePhase.Listening, VoicePhase.Hearing, VoicePhase.Transcribing,
    VoicePhase.Thinking, VoicePhase.Speaking, VoicePhase.Interrupted, VoicePhase.Error("No pude abrir el micrófono."), VoicePhase.Done,
  )

  // MARK: Phases

  @Test
  fun whenTheMicrophoneIsOpen() {
    val open = phases.filter { it.micOpen }
    assertEquals(listOf(VoicePhase.Starting, VoicePhase.Listening, VoicePhase.Hearing, VoicePhase.Interrupted), open)
  }

  @Test
  fun whenLoroIsBusy() {
    assertEquals(listOf(VoicePhase.Transcribing, VoicePhase.Thinking), phases.filter { it.busy })
    // Never both: a busy Loro isn't listening.
    assertTrue(phases.none { it.busy && it.micOpen })
  }

  @Test
  fun lorosMoodFollowsThePhase() {
    assertEquals(LoroMood.Idle, VoicePhase.Idle.mood)
    assertEquals(LoroMood.Listening, VoicePhase.Starting.mood)
    assertEquals(LoroMood.Listening, VoicePhase.Listening.mood)
    assertEquals(LoroMood.Listening, VoicePhase.Hearing.mood)
    assertEquals(LoroMood.Listening, VoicePhase.Interrupted.mood)
    assertEquals(LoroMood.Thinking, VoicePhase.Transcribing.mood)
    assertEquals(LoroMood.Thinking, VoicePhase.Thinking.mood)
    assertEquals(LoroMood.Talking(0.6), VoicePhase.Speaking.mood)
    assertEquals(LoroMood.Sorry, VoicePhase.Error("x").mood)
    assertEquals(LoroMood.Celebrating, VoicePhase.Done.mood)
  }

  @Test
  fun whileHeSpeaksHisBeakFollowsTheLevel() {
    assertEquals(LoroMood.Talking(0.83), VoiceState(phase = VoicePhase.Speaking, level = 0.83).mood)
    // The level is the person's own voice while listening: Loro just listens.
    assertEquals(LoroMood.Listening, VoiceState(phase = VoicePhase.Hearing, level = 0.83).mood)
    assertEquals(LoroMood.Thinking, VoiceState(phase = VoicePhase.Thinking, level = 0.5).mood)
  }

  @Test
  fun errorsCarryTheirSentence() {
    assertEquals(VoicePhase.Error("a"), VoicePhase.Error("a"))
    assertNotEquals(VoicePhase.Error("a"), VoicePhase.Error("b"))
    assertEquals("a", VoicePhase.Error("a").message)
  }

  @Test
  fun aNewVoiceStateIsQuiet() {
    val s = VoiceState()
    assertEquals(VoicePhase.Idle, s.phase)
    assertEquals(Lang.ES, s.lang)
    assertEquals("", s.heard)
    assertEquals("", s.reply)
    assertEquals(0.0, s.level, 0.0)
    assertNull(s.kind)
  }

  // MARK: The line under Loro

  @Test
  fun statusInSpanish() {
    fun status(p: VoicePhase, heard: String = "") = VoiceWording.status(VoiceState(phase = p, heard = heard), es)
    assertEquals("Toca a Loro para hablar", status(VoicePhase.Idle))
    assertEquals("Toca a Loro para seguir hablando", status(VoicePhase.Idle, heard = "Factura para Juan"))
    assertEquals("Te escucho…", status(VoicePhase.Starting))
    assertEquals("Te escucho", status(VoicePhase.Listening))
    assertEquals("Te escucho", status(VoicePhase.Hearing))
    assertEquals("Escribiendo lo que dijiste…", status(VoicePhase.Transcribing))
    assertEquals("Armando tu factura…", status(VoicePhase.Thinking))
    assertEquals("Toca a Loro para interrumpir", status(VoicePhase.Speaking))
    assertEquals("Dime", status(VoicePhase.Interrupted))
    assertEquals("No pude abrir el micrófono. Intenta otra vez.", status(VoicePhase.Error("No pude abrir el micrófono. Intenta otra vez.")))
    assertEquals("¡Listo!", status(VoicePhase.Done))
  }

  @Test
  fun statusInEnglish() {
    fun status(p: VoicePhase, heard: String = "") = VoiceWording.status(VoiceState(phase = p, lang = Lang.EN, heard = heard), en)
    assertEquals("Tap Loro to talk", status(VoicePhase.Idle))
    assertEquals("Tap Loro to keep talking", status(VoicePhase.Idle, heard = "Invoice for John"))
    assertEquals("Listening…", status(VoicePhase.Starting))
    assertEquals("I'm listening", status(VoicePhase.Listening))
    assertEquals("I'm listening", status(VoicePhase.Hearing))
    assertEquals("Writing down what you said…", status(VoicePhase.Transcribing))
    assertEquals("Putting it together…", status(VoicePhase.Thinking))
    assertEquals("Tap Loro to cut in", status(VoicePhase.Speaking))
    assertEquals("Go ahead", status(VoicePhase.Interrupted))
    assertEquals("Done!", status(VoicePhase.Done))
  }

  @Test
  fun everyPhaseSaysSomething() {
    for (p in phases) {
      assertTrue(VoiceWording.status(VoiceState(phase = p), es).isNotBlank())
      assertTrue(VoiceWording.status(VoiceState(phase = p), en).isNotBlank())
    }
  }

  @Test
  fun whatATapDoes() {
    assertEquals("Terminé", VoiceWording.loroLabel(VoicePhase.Listening, es))
    assertEquals("Done", VoiceWording.loroLabel(VoicePhase.Starting, en))
    assertEquals("Interrumpir y hablar", VoiceWording.loroLabel(VoicePhase.Speaking, es))
    assertEquals("Cut in and talk", VoiceWording.loroLabel(VoicePhase.Speaking, en))
    assertEquals("Hablar", VoiceWording.loroLabel(VoicePhase.Idle, es))
    assertEquals("Talk", VoiceWording.loroLabel(VoicePhase.Done, en))
    assertEquals("Listo", VoiceWording.micLabel(VoicePhase.Hearing, es))
    assertEquals("Done", VoiceWording.micLabel(VoicePhase.Interrupted, en))
    assertEquals("Hablar", VoiceWording.micLabel(VoicePhase.Idle, es))
    assertEquals("Talk", VoiceWording.micLabel(VoicePhase.Speaking, en))
  }

  @Test
  fun theButtonsAndTheChoiceAtTheTop() {
    assertEquals("Cerrar", VoiceWording.close(es))
    assertEquals("Close", VoiceWording.close(en))
    assertEquals("Escribir", VoiceWording.type(es))
    assertEquals("Type", VoiceWording.type(en))
    assertEquals("Empezar de nuevo", VoiceWording.startOver(es))
    assertEquals("Start over", VoiceWording.startOver(en))
    assertEquals("Loro decide", VoiceWording.kind(null, es))
    assertEquals("Loro decides", VoiceWording.kind(null, en))
    assertEquals("Factura", VoiceWording.kind(DocKind.INVOICE, es))
    assertEquals("Invoice", VoiceWording.kind(DocKind.INVOICE, en))
    assertEquals("Estimado", VoiceWording.kind(DocKind.ESTIMATE, es))
    assertEquals("Estimate", VoiceWording.kind(DocKind.ESTIMATE, en))
    assertEquals("Dime el trabajo como se lo dirías a tu cliente", VoiceWording.prompt(es))
    assertEquals("Say the job the way you'd tell your client", VoiceWording.prompt(en))
  }

  // MARK: His words, then Loro's

  @Test
  fun lorosLineShowsWhileHeSpeaksAndAfter() {
    val reply = "Listo. Una factura para María."
    for (p in listOf(VoicePhase.Speaking, VoicePhase.Idle, VoicePhase.Done)) {
      assertEquals(VoiceShown.Reply(reply), VoiceWording.shown(VoiceState(phase = p, heard = "Factura para María", reply = reply)))
    }
  }

  @Test
  fun hisWordsShowWhileHeTalksAndWhileLoroWorks() {
    val heard = "Factura para María por pintar la sala"
    assertEquals(VoiceShown.Heard(heard, quiet = false), VoiceWording.shown(VoiceState(phase = VoicePhase.Hearing, heard = heard)))
    assertEquals(VoiceShown.Heard(heard, quiet = true), VoiceWording.shown(VoiceState(phase = VoicePhase.Thinking, heard = heard)))
    assertEquals(VoiceShown.Heard(heard, quiet = true), VoiceWording.shown(VoiceState(phase = VoicePhase.Transcribing, heard = heard)))
    // An old line of Loro's doesn't cover what is being said now.
    assertEquals(VoiceShown.Heard(heard, quiet = false), VoiceWording.shown(VoiceState(phase = VoicePhase.Listening, heard = heard, reply = "Bien.")))
    assertEquals(VoiceShown.Heard(heard, quiet = false), VoiceWording.shown(VoiceState(phase = VoicePhase.Idle, heard = heard)))
  }

  @Test
  fun theHintShowsWhenNothingHasBeenSaid() {
    for (p in listOf(VoicePhase.Idle, VoicePhase.Starting, VoicePhase.Listening, VoicePhase.Interrupted)) {
      assertEquals(VoiceShown.Prompt, VoiceWording.shown(VoiceState(phase = p)))
    }
    assertEquals(VoiceShown.None, VoiceWording.shown(VoiceState(phase = VoicePhase.Thinking)))
    assertEquals(VoiceShown.None, VoiceWording.shown(VoiceState(phase = VoicePhase.Error("x"))))
    assertEquals(VoiceShown.None, VoiceWording.shown(VoiceState(phase = VoicePhase.Speaking)))
    // With nothing heard and a line that isn't being said, an error shows only itself.
    assertEquals(VoiceShown.None, VoiceWording.shown(VoiceState(phase = VoicePhase.Error("x"), reply = "Bien.")))
  }

  // MARK: The drawing's arithmetic

  @Test
  fun loroFitsTheScreen() {
    // A small phone: 36% of the height, never under 150.
    assertEquals(204.48, VoiceShapes.stageSide(568.0, 320.0, 32.0), 1e-6)
    assertEquals(150.0, VoiceShapes.stageSide(400.0, 320.0, 32.0), 1e-6)
    // A big one: never over 280, and never wider than the screen less its margins.
    assertEquals(280.0, VoiceShapes.stageSide(932.0, 430.0, 32.0), 1e-6)
    assertEquals(256.0, VoiceShapes.stageSide(900.0, 320.0, 32.0), 1e-6)
  }

  @Test
  fun theRingsSwellOnlyWhenSomeoneIsTalking() {
    assertEquals(0.0, VoiceShapes.ringBase(false, 1.0), 0.0)
    assertEquals(0.5, VoiceShapes.ringBase(true, 0.0), 1e-9)
    assertEquals(1.0, VoiceShapes.ringBase(true, 1.0), 1e-9)
    assertEquals(1.0, VoiceShapes.ringBase(true, 7.0), 1e-9)
    assertEquals(0.0, VoiceShapes.ringAlpha(false, 1.0, 0.0), 0.0)
    assertEquals(0.22, VoiceShapes.ringAlpha(true, 1.0, 0.0), 1e-9)
    assertEquals(0.02, VoiceShapes.ringAlpha(true, 1.0, 1.0), 1e-9)
    assertEquals(0.8, VoiceShapes.ringScale(1.0, 0.0), 1e-9)
    assertEquals(1.16, VoiceShapes.ringScale(1.0, 1.0), 1e-9)
    for (i in 0 until 3) {
      for (step in 0 until 100) {
        val phase = VoiceShapes.ringPhase(step * 0.137, i)
        assertTrue(phase >= 0.0 && phase < 1.0)
      }
    }
    // The three rings are a third of a swell apart.
    assertEquals(1.0 / 3, VoiceShapes.ringPhase(0.0, 1) - VoiceShapes.ringPhase(0.0, 0), 1e-9)
  }

  @Test
  fun theBarsAreTallerInTheMiddleAndNeverVanish() {
    assertEquals(23, VoiceShapes.BARS)
    // The ends are always the smallest a bar can be.
    assertEquals(4.0, VoiceShapes.barHeight(0, 1.0, 1.0), 1e-6)
    assertEquals(4.0, VoiceShapes.barHeight(VoiceShapes.BARS - 1, 1.0, 1.0), 1e-6)
    // In silence the middle still shows a little.
    assertEquals(7.36, VoiceShapes.barHeight(11, 0.0, 0.0), 1e-6)
    for (i in 0 until VoiceShapes.BARS) {
      for (step in 0 until 200) {
        val h = VoiceShapes.barHeight(i, step * 0.1, 1.0)
        assertTrue(h >= 4.0 && h <= 36.0)
      }
    }
    // Louder is taller.
    val quiet = (0 until 200).sumOf { VoiceShapes.barHeight(11, it * 0.1, 0.2) }
    val loud = (0 until 200).sumOf { VoiceShapes.barHeight(11, it * 0.1, 0.9) }
    assertTrue(loud > quiet)
  }

  @Test
  fun theDotsTakeTurns() {
    for (i in 0 until 3) {
      for (step in 0 until 100) {
        val p = VoiceShapes.dotPulse(i, step * 0.05)
        assertTrue(p in 0.0..1.0)
      }
    }
    assertNotEquals(VoiceShapes.dotPulse(0, 1.0), VoiceShapes.dotPulse(1, 1.0), 1e-6)
  }

  // MARK: Home

  @Test
  fun homeStartsEmpty() {
    val home = HomeState(name = "José Hernández")
    assertEquals(Lang.ES, home.lang)
    assertEquals("", home.draft)
    assertNull(home.resume)
    assertTrue(home.examples.isEmpty())
    assertFalse(home.hasText)
    assertEquals("J", home.initial)
  }

  @Test
  fun homeKnowsWhenThereIsSomethingToSend() {
    val home = HomeState(name = "ana")
    assertFalse(home.copy(draft = "   \n").hasText)
    assertTrue(home.copy(draft = "Factura para Juan").hasText)
    assertEquals("A", home.initial)
    assertEquals("", HomeState(name = "").initial)
    assertEquals(
      HomeState.Resume(DocKind.ESTIMATE, "Estimado para Ana"),
      home.copy(resume = HomeState.Resume(DocKind.ESTIMATE, "Estimado para Ana")).resume,
    )
  }

  @Test
  fun homesWords() {
    assertEquals("¿Qué hacemos hoy?", HomeWording.question(es))
    assertEquals("What are we making today?", HomeWording.question(en))
    assertEquals("Dime el trabajo y te hago la factura o el estimado.", HomeWording.hint(es))
    assertEquals("Tell me the job and I'll write the invoice or estimate.", HomeWording.hint(en))
    assertEquals("Dile a Loro el trabajo…", HomeWording.placeholder(es))
    assertEquals("Tell Loro the job…", HomeWording.placeholder(en))
    assertEquals("Te quedaste aquí", HomeWording.leftOff(es))
    assertEquals("You left off here", HomeWording.leftOff(en))
    assertEquals("Seguir", HomeWording.resume(es))
    assertEquals("Continue", HomeWording.resume(en))
    assertEquals("Descartar", HomeWording.discard(es))
    assertEquals("Por ejemplo", HomeWording.forExample(es))
    assertEquals("For example", HomeWording.forExample(en))
    assertEquals("Pregúntale a Loro", HomeWording.askLoro(es))
    assertEquals("Mi cuenta", HomeWording.account(es))
    assertEquals("Agregar foto o planos", HomeWording.attach(es))
    assertEquals("Add a photo or plans", HomeWording.attach(en))
    // The round button sends once something is typed, and talks otherwise.
    assertEquals("Enviar", HomeWording.mainButton(true, es))
    assertEquals("Hablar con Loro", HomeWording.mainButton(false, es))
    assertEquals("Send", HomeWording.mainButton(true, en))
    assertEquals("Talk to Loro", HomeWording.mainButton(false, en))
  }

  @Test
  fun homesActionsDoNothingUntilWired() {
    var said = ""
    val actions = HomeActions(send = { said = it })
    actions.talk()
    actions.attach()
    actions.account()
    actions.chat()
    actions.resume()
    actions.discard()
    actions.send("Factura para Juan")
    assertEquals("Factura para Juan", said)
    var closed = 0
    val voice = VoiceActions(close = { closed += 1 })
    voice.talk()
    voice.done()
    voice.keyboard()
    voice.close()
    assertEquals(1, closed)
  }
}
