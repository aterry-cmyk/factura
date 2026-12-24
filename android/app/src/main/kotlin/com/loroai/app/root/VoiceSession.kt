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
import com.loroai.app.data.SpokenTurn
import com.loroai.app.data.VoiceReply
import com.loroai.app.data.ApiError
import com.loroai.app.data.message
import com.loroai.app.data.Words
import com.loroai.app.voice.ListenWording
import com.loroai.app.voice.Persona
import com.loroai.app.voice.VoiceEngine
import com.loroai.app.voice.VoicePhase
import com.loroai.app.voice.VoiceState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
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
  private val service: LoroService,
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

  /** The last things said by both, so Loro's next answer follows from the conversation. */
  private val log = mutableListOf<SpokenTurn>()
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
    // Only silence gets "I didn't hear you": anything he says, even two words, is answered.
    if (text.isBlank()) {
      speakThenListen(CreateRules.tooLittleSpoken("", lang))
      return
    }
    val all = listOf(transcript, text).filter { it.isNotEmpty() }.joinToString(" ")
    val heard = SpokenTurn("owner", text)
    var failure: ApiError? = null
    val turn: VoiceReply? = coroutineScope {
      // When his words sound like a job, Loro says "on it" at once and the invoice is worked out
      // while he is saying it. For anything else he just answers: nobody says "on it" to a thank-you.
      var saying: Deferred<Unit>? = null
      if (CreateRules.likelyJob(text)) {
        val ack = nextAck
        reply = ack
        phase = VoicePhase.Speaking
        saying = async { engine.say(ack) }
        // A different line is ready for the next time, so he doesn't repeat himself.
        nextAck = persona.acks.filter { it != ack }.randomOrNull() ?: ack
        engine.prepare(listOf(nextAck))
      } else {
        phase = VoicePhase.Thinking
      }
      val got = try {
        service.voiceTurn(said = text, transcript = all, log = log.toList())
      } catch (e: ApiError) {
        failure = e
        null
      }
      saying?.await()
      got
    }
    coroutineContext.ensureActive()
    val failed = failure
    if (turn == null) {
      if (failed != null && (failed.notSetUp || failed.status == 404)) {
        // A server from before the conversation: his words are read as a job, the way it always was.
        understandAsJob(all)
      } else {
        phase = VoicePhase.Error(Words(lang).message(failed?.code ?: "failed"))
        reply = ""
        engine.say(persona.flavor(CreateRules.voiceFailure(lang)))
      }
      return
    }
    remember(heard)
    when (turn) {
      is VoiceReply.Talk -> {
        // Talk doesn't become part of the job he may be describing.
        remember(SpokenTurn("loro", turn.say))
        speakThenListen(turn.say.ifEmpty { CreateRules.voiceFailure(lang) })
      }
      is VoiceReply.Job -> {
        transcript = all
        if (phase == VoicePhase.Speaking) phase = VoicePhase.Thinking
        handle(create.take(turn.parsed, transcript = all, chosenKind = kind))
      }
    }
  }

  /** The way it worked before the server could tell talk from work: everything is a job. */
  private suspend fun understandAsJob(all: String) {
    transcript = all
    if (CreateRules.tooLittle(all, spoken = true)) {
      speakThenListen(CreateRules.tooLittleSpoken(all, lang))
      return
    }
    phase = VoicePhase.Thinking
    val outcome = create.understand(all, chosenKind = kind, spoken = true)
    coroutineContext.ensureActive()
    handle(outcome)
  }

  private fun remember(turn: SpokenTurn) {
    log.add(turn)
    while (log.size > LOG_TURNS) log.removeAt(0)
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
        remember(SpokenTurn("loro", said))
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
    // The first question in Loro's own words when the server wrote them; the plain question otherwise.
    val lead = if (i == 0) (create.spokenLead ?: "").trim() else ""
    speakThenListen(lead.ifEmpty { CreateRules.spokenQuestion(questions[i].question, index = i, conversation = true, lang = lang) })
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

  private companion object {
    /** How much of the conversation is kept and sent along with each turn. */
    const val LOG_TURNS = 8
  }
}
