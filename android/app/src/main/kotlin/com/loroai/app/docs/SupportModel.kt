package com.loroai.app.docs

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.*
import com.loroai.app.kit.LoroMood
import java.time.Instant

// What the "Soporte" screen knows (the iPhone app's SupportModel.swift): the message he is
// writing, whether it is on its way, and the messages he has sent before with the team's answers.
// Writing never waits on the list: he can send while it loads, or when it failed to.

class SupportModel(
  val service: LoroService,
  lang: Lang,
  /** Turns a failed call into a sentence. Pass `app::handle` so an ended session signs the app out. */
  private val explain: (Throwable) -> String,
  /** "2.0 (2017)", sent with each message so the team knows what he was using. */
  val appVersion: String = "",
  /** "Google Pixel 7 · Android 15". */
  val device: String = "",
  /** Draws a known list at once (pictures, or one kept from before). */
  preloaded: List<SupportTicket>? = null,
  /** Opens with the list's error. */
  failed: String? = null,
  topic: SupportLogic.Topic = SupportLogic.Topic.PROBLEM,
  text: String = "",
  boxError: String? = null,
  notice: Notice? = null,
  /** "Now", for the dates and for the ticket shown right after sending. Fixed in pictures and tests. */
  var now: () -> Instant = { Instant.now() },
) {
  /** A sentence above the main button: received, or why it couldn't be sent. */
  data class Notice(val ok: Boolean, val text: String)

  var lang by mutableStateOf(lang)

  /** Where the list stands. A failed load never takes the box away. */
  var phase: LoadPhase by mutableStateOf<LoadPhase>(if (failed != null) LoadPhase.Failed(failed) else if (preloaded == null) LoadPhase.Loading else LoadPhase.Ready)
    private set

  /** His messages, newest first. */
  var tickets by mutableStateOf<List<SupportTicket>>(preloaded ?: emptyList())
    private set
  var topic by mutableStateOf(topic)

  /** What he is writing. Change it with [type]. */
  var text by mutableStateOf(text)
    private set
  var sending by mutableStateOf(false)
    private set

  /** The list is being asked for again while the old one stays on screen. */
  var refreshing by mutableStateOf(false)
    private set

  /** What's wrong with the message itself: shown under the box. */
  var boxError by mutableStateOf(boxError)
    private set
  var notice by mutableStateOf(notice)
    private set

  private val w: Words get() = Words(lang)

  // MARK: What the screen shows

  /** Enviar is live as soon as something is written; whether it is enough is said on pressing it. */
  val canSend: Boolean get() = !sending && SupportLogic.hasText(text)

  /** "1,850 de 2,000" near the limit. */
  val counter: String? get() = SupportLogic.counter(text, w)
  val overLimit: Boolean get() = SupportLogic.overLimit(text)

  /** What would go to the server right now. */
  val body: NewTicket get() = SupportLogic.body(text, topic, appVersion, device)

  /** How Loro looks beside the question: it follows what just happened. */
  val mood: LoroMood
    get() = when {
      sending -> LoroMood.Thinking
      boxError != null || notice?.ok == false -> LoroMood.Sorry
      notice?.ok == true -> LoroMood.Celebrating
      else -> LoroMood.Attentive
    }

  /** What he types. Changing the words clears what was said about the last try. */
  fun type(value: String) {
    if (value == text) return
    text = value
    boxError = null
    notice = null
  }

  // MARK: The list

  suspend fun load() {
    try {
      tickets = service.supportTickets()
      phase = LoadPhase.Ready
    } catch (e: ApiError) {
      // The app hears about every failure (an ended session); the sentence may be this screen's own.
      val general = explain(e)
      val sentence = SupportLogic.failure(e, w)?.text ?: general
      // A failed refresh keeps the list; only a first load shows the error in its place.
      if (phase != LoadPhase.Ready) phase = LoadPhase.Failed(sentence)
    }
  }

  suspend fun retry() {
    phase = LoadPhase.Loading
    load()
  }

  /** The refresh button: the list stays while the new one is on its way. */
  suspend fun refresh() {
    if (refreshing) return
    if (phase != LoadPhase.Ready) return retry()
    refreshing = true
    try {
      load()
    } finally {
      refreshing = false
    }
  }

  // MARK: Sending

  /** Sends the message. True when the server took it: the box empties and the ticket is on top. */
  suspend fun send(): Boolean {
    if (sending) return false
    // The same rules as the server, so a short or long message never costs a round trip.
    val code = SupportLogic.problem(text)
    if (code != null) {
      boxError = SupportLogic.failure(ApiError(code, 400), w)?.text
      notice = null
      return false
    }
    val sendingBody = body
    sending = true
    boxError = null
    notice = null
    try {
      val sent = service.sendSupport(sendingBody)
      tickets = SupportLogic.adding(SupportLogic.ticket(sent, sendingBody, now()), tickets)
      // He can see it in the list even if the list itself never loaded.
      phase = LoadPhase.Ready
      text = ""
      notice = Notice(true, SupportLogic.received(w))
      return true
    } catch (e: ApiError) {
      val general = explain(e)
      val own = SupportLogic.failure(e, w)
      if (own == null) {
        notice = Notice(false, general)
      } else if (own.underBox) {
        boxError = own.text
      } else {
        notice = Notice(false, own.text)
      }
      return false
    } finally {
      sending = false
    }
  }
}
