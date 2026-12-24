package com.loroai.app.root

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.create.CreateModel
import com.loroai.app.create.CreateOutcome
import com.loroai.app.create.CreateRules
import com.loroai.app.data.Answer
import com.loroai.app.data.DocKind
import com.loroai.app.data.FollowUp
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.Settings
import com.loroai.app.data.Words
import com.loroai.app.voice.ListenWording
import com.loroai.app.voice.Persona
import com.loroai.app.voice.VoiceEngine
import com.loroai.app.voice.VoicePhase
import com.loroai.app.voice.VoiceState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlin.coroutines.coroutineContext

// One conversation with Loro by voice: listen, answer out loud at once, work out the invoice, ask
// what's missing, and hand the finished draft to the review screen. It joins the voice engine to
// the create flow; the voice screen just draws what this says.

class VoiceSession(
  context: Context,
  service: LoroService,
  settings: Settings,
  val lang: Lang,
  /** Where the conversation's work runs; it ends when the signed-in screen goes away. */
  private val scope: CoroutineScope,
) {
  val engine = VoiceEngine(context.applicationContext, service, lang)
  val create = CreateModel(service, settings, lang)
  /** How Loro words things for this person: his country's way, or neutral. */
  private val persona = Persona(settings)
  /** The line he'll answer with this time, made ready before it's needed. */
  private var nextAck: String = persona.ack()
  /** The draft is ready: open the review (Loro keeps talking over it). */
  var onReady: ((CreateModel, CreateOutcome) -> Unit)? = null

  var phase by mutableStateOf<VoicePhase>(VoicePhase.Idle)
    private set
  var reply by mutableStateOf("")
    private set
  /** Everything said about the job so far, across turns. */
  var transcript by mutableStateOf("")
    private set
  var kind by mutableStateOf<DocKind?>(null)

  private var questions: List<FollowUp> = emptyList()
  private val answers = mutableListOf<Answer>()
  private var asking by mutableStateOf<Int?>(null)
  private var busy: Job? = null

  init {
    engine.onTurnEnd = { text -> busy = scope.launch { turnEnded(text) } }
    // The first thing he'll say is ready before it's needed.
    engine.prepare(listOf(nextAck))
  }

  /** What the voice screen shows right now. */
  val state: VoiceState
    get() {
      var p = phase
      if (engine.listening) p = if (engine.heard.isEmpty()) VoicePhase.Listening else VoicePhase.Hearing
      // He tapped "Listo" (or went quiet): the last words are still being written down.
      if (engine.finishing) p = VoicePhase.Transcribing
      val live = if (engine.listening) engine.heard else ""
      val shown = if (asking == null) listOf(transcript, live).filter { it.isNotEmpty() }.joinToString(" ") else live
      return VoiceState(phase = p, lang = lang, heard = shown, reply = if (engine.listening) "" else reply, level = engine.level, kind = kind)
    }

  // MARK: What the person does

  /** Tap Loro or the microphone: cut him off if he's talking, and listen. */
  fun talk() {
    val cutting = engine.speaking
    engine.interrupt()
    busy?.cancel()
    phase = if (cutting) VoicePhase.Interrupted else VoicePhase.Starting
    scope.launch {
      if (!engine.listen()) cantListen()
    }
  }

  /** The microphone didn't open: say why, in words. */
  private fun cantListen() {
    phase = VoicePhase.Error(ListenWording.cantListen(engine.problem, Words(lang)))
  }

  fun done() = engine.done()

  /** Leaves the conversation: nothing keeps listening or talking. */
  fun close() {
    busy?.cancel()
    engine.cancel()
    engine.interrupt()
    phase = VoicePhase.Idle
  }

  /** Closes for good and frees the microphone and the player. */
  fun release() {
    close()
    engine.release()
  }

  // MARK: Turns

  private suspend fun turnEnded(text: String) {
    val i = asking
    if (i != null) {
      answered(i, text)
      return
    }
    val all = listOf(transcript, text).filter { it.isNotEmpty() }.joinToString(" ")
    transcript = all
    if (CreateRules.tooLittle(all, spoken = true)) {
      speakThenListen(CreateRules.tooLittleSpoken(all, lang))
      return
    }
    // He answers at once; the invoice is worked out while he's saying it.
    val ack = nextAck
    reply = ack
    phase = VoicePhase.Speaking
    // A different line is ready for the next time, so he doesn't repeat himself.
    nextAck = persona.acks.filter { it != ack }.randomOrNull() ?: ack
    engine.prepare(listOf(nextAck))
    val outcome = coroutineScope {
      val saying = async { engine.say(ack) }
      val work = async { create.understand(all, chosenKind = kind, spoken = true) }
      saying.await()
      if (phase == VoicePhase.Speaking) phase = VoicePhase.Thinking
      work.await()
    }
    coroutineContext.ensureActive()
    handle(outcome)
  }

  private suspend fun handle(outcome: CreateOutcome) {
    when (outcome) {
      is CreateOutcome.TooLittle -> {
        transcript = ""
        speakThenListen(outcome.sayThis)
      }
      is CreateOutcome.Failed -> {
        phase = VoicePhase.Error(outcome.message)
        reply = ""
        engine.say(persona.flavor(CreateRules.voiceFailure(lang)))
      }
      is CreateOutcome.NotSetUp -> {
        phase = VoicePhase.Error(outcome.message)
        reply = ""
      }
      is CreateOutcome.Questions -> {
        questions = outcome.questions
        answers.clear()
        ask(0)
      }
      is CreateOutcome.Ready -> {
        val said = persona.flavor(outcome.summary)
        reply = said
        phase = VoicePhase.Done
        onReady?.invoke(create, outcome)
        engine.say(said)
      }
    }
  }

  private suspend fun ask(i: Int) {
    if (i >= questions.size) {
      asking = null
      phase = VoicePhase.Thinking
      val outcome = create.answer(answers.toList())
      coroutineContext.ensureActive()
      handle(outcome)
      return
    }
    asking = i
    speakThenListen(CreateRules.spokenQuestion(questions[i].question, index = i, conversation = true, lang = lang))
  }

  private suspend fun answered(i: Int, text: String) {
    // Silence skips the question.
    if (text.isNotEmpty()) answers.add(Answer(questions[i].question, text))
    ask(i + 1)
  }

  private suspend fun speakThenListen(plain: String) {
    val line = persona.flavor(plain)
    reply = line
    phase = VoicePhase.Speaking
    engine.say(line)
    coroutineContext.ensureActive()
    phase = VoicePhase.Starting
    if (!engine.listen()) cantListen()
  }
}
