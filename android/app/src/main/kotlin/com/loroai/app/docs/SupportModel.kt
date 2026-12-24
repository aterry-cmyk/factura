package com.loroai.app.docs

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.*

// What the "Soporte" screen knows: the message being written, and the ones he already sent with
// the team's answers. The form is always there; only the list waits on the server, so a server
// that doesn't have support yet shows a sentence under the form instead of an empty screen.

class SupportModel(
  val service: LoroService,
  lang: Lang,
  /** Turns a failed call into a sentence. Pass `app::handle` so an ended session signs the app out. */
  private val explain: (Throwable) -> String,
  /** "2.0 (2017)", sent with each message. */
  private val appVersion: String = "",
  /** "Google Pixel 7 · Android 15", sent with each message. */
  private val device: String = "",
  /** Draws a known list at once (pictures and tests). */
  preloaded: List<SupportTicket>? = null,
  /** The time put on a message just sent, until the server's list replaces it. */
  private val now: () -> String = { java.time.Instant.now().toString() },
) {
  /** A sentence above the button: received, or why not. */
  data class Notice(val ok: Boolean, val text: String)

  var lang by mutableStateOf(lang)

  var topic by mutableStateOf(SupportLogic.Topic.PROBLEM)
  var message by mutableStateOf("")
  var sending by mutableStateOf(false)
    private set
  var notice by mutableStateOf<Notice?>(null)
    private set

  /** His messages, newest first. */
  var tickets by mutableStateOf<List<SupportTicket>>(preloaded ?: emptyList())
    private set

  /** Where the list stands. A failed load never takes the form away. */
  var phase: LoadPhase by mutableStateOf<LoadPhase>(if (preloaded == null) LoadPhase.Loading else LoadPhase.Ready)
    private set

  /** The list failed because this server has no support yet: there is nothing to try again. */
  var unavailable by mutableStateOf(false)
    private set

  private val w: Words get() = Words(lang)

  /** Enviar does something: there are words and nothing is on its way. */
  val canSend: Boolean get() = !sending && SupportLogic.trimmed(message).isNotEmpty()

  /** "1950 / 2000" when the end is near. */
  val counter: String? get() = SupportLogic.counter(message)
  val tooLong: Boolean get() = SupportLogic.problem(message) == "message_long"

  // MARK: The list

  suspend fun load() {
    try {
      tickets = service.supportTickets()
      unavailable = false
      phase = LoadPhase.Ready
    } catch (e: ApiError) {
      // The app hears about every failure (an ended session); the sentence is this screen's own.
      explain(e)
      unavailable = SupportLogic.unavailable(e)
      // A failed refresh keeps what is on screen; only a first load says why there is no list.
      if (phase != LoadPhase.Ready) phase = LoadPhase.Failed(SupportLogic.failure(e, w))
    }
  }

  suspend fun retry() {
    phase = LoadPhase.Loading
    load()
  }

  // MARK: Sending

  /** Changing the words takes down the last sentence about them. */
  fun type(text: String) {
    message = text
    if (notice?.ok == false) notice = null
  }

  /**
   * Sends what he wrote. A message that is too short or too long never leaves the phone. True
   * when the team has it: the box empties and the message joins his list.
   */
  suspend fun send(): Boolean {
    if (sending) return false
    val problem = SupportLogic.problem(message)
    if (problem != null) {
      notice = Notice(false, w.message(problem))
      return false
    }
    val body = SupportLogic.ticket(message, topic, appVersion, device)
    sending = true
    notice = null
    try {
      val sent = service.sendSupport(body)
      // It shows at once; the server's list (asked for by the screen next) is the truth.
      tickets = listOf(SupportTicket(id = sent.id, number = sent.number, topic = body.topic, message = body.message, status = "open", createdAt = now())) +
        tickets.filter { it.id != sent.id || sent.id.isEmpty() }
      if (phase != LoadPhase.Ready) phase = LoadPhase.Ready
      unavailable = false
      message = ""
      topic = SupportLogic.Topic.PROBLEM
      notice = Notice(true, SupportLogic.received(w))
      return true
    } catch (e: ApiError) {
      explain(e)
      notice = Notice(false, SupportLogic.failure(e, w))
      return false
    } finally {
      sending = false
    }
  }
}
