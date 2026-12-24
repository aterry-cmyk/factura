package com.loroai.app.docs

import com.loroai.app.data.*

// The rules of Más → Soporte, as plain functions (no screen here, so they can be checked): what a
// message needs before it is sent, how a ticket's topic, status and date read, what the app says
// about itself with each message, and the sentence for every way sending can fail.

object SupportLogic {
  /** What the message is about. `raw` is what the server stores. */
  enum class Topic(val raw: String) {
    PROBLEM("problem"), QUESTION("question"), IDEA("idea");

    fun label(w: Words): String = when (this) {
      PROBLEM -> w("Problema", "Problem")
      QUESTION -> w("Pregunta", "Question")
      IDEA -> w("Idea", "Idea")
    }

    companion object {
      /** Anything the app doesn't know reads as a problem, the server's own default. */
      fun of(raw: String): Topic = entries.firstOrNull { it.raw == raw } ?: PROBLEM
    }
  }

  const val MIN = 5
  const val MAX = 2000

  /** Where he was when he wrote: the server keeps it with the ticket. */
  const val SCREEN = "Más → Soporte"

  /** The message as it is sent: no empty lines or spaces around it. */
  fun trimmed(message: String): String = message.trim()

  /** The server's code for a message that can't be sent as it is; null when it can. */
  fun problem(message: String): String? {
    val length = trimmed(message).length
    if (length < MIN) return "message_missing"
    if (length > MAX) return "message_long"
    return null
  }

  /** "1950 / 2000", shown only when the end is near; null before that. */
  fun counter(message: String): String? {
    val length = trimmed(message).length
    return if (length >= MAX - 200) "$length / $MAX" else null
  }

  // MARK: What the app says about itself

  /** "2.0 (2017)": the version people see and the build number, at most 40 characters. */
  fun appVersion(name: String?, code: Long): String {
    val shown = name.orEmpty().trim()
    val text = if (shown.isEmpty()) "($code)" else "$shown ($code)"
    return text.take(40)
  }

  /** "Google Pixel 7 · Android 15", at most 80 characters. Empty parts are left out. */
  fun device(manufacturer: String?, model: String?, release: String?): String {
    val maker = manufacturer.orEmpty().trim()
    val name = model.orEmpty().trim()
    // Many phones repeat the maker in the model ("samsung", "samsung SM-S911U").
    val phone = when {
      name.isEmpty() -> maker
      maker.isEmpty() || name.lowercase().startsWith(maker.lowercase()) -> name
      else -> "${maker.replaceFirstChar { it.uppercase() }} $name"
    }
    val system = release.orEmpty().trim().let { if (it.isEmpty()) "Android" else "Android $it" }
    return (if (phone.isEmpty()) system else "$phone · $system").take(80)
  }

  /** The body of the request for what he wrote. */
  fun ticket(message: String, topic: Topic, appVersion: String, device: String): NewTicket = NewTicket(
    message = trimmed(message),
    topic = topic.raw,
    screen = SCREEN,
    appVersion = appVersion.take(40).ifEmpty { null },
    device = device.take(80).ifEmpty { null },
  )

  // MARK: How a ticket reads

  fun statusLabel(status: String, w: Words): String = when (status) {
    "answered" -> w("Respondido", "Answered")
    "closed" -> w("Cerrado", "Closed")
    else -> w("Abierto", "Open")
  }

  /** True when the team has answered: the pill turns green. */
  fun answered(status: String): Boolean = status == "answered"

  /** True when nothing more is expected on it. */
  fun closed(status: String): Boolean = status == "closed"

  /** "S-0012 · Problema" */
  fun title(ticket: SupportTicket, w: Words): String {
    val topic = Topic.of(ticket.topic).label(w)
    return if (ticket.number.isEmpty()) topic else "${ticket.number} · $topic"
  }

  /** "22 dic" / "Dec 22" from the ticket's timestamp; "" when there is none. */
  fun date(iso: String, lang: Lang): String = if (iso.length < 10) "" else Dates.short(iso, lang)

  // MARK: When it fails

  /** True when the server doesn't have support yet (an older server): say so, never crash. */
  fun unavailable(e: ApiError): Boolean = e.status == 404 || e.status == 405 || e.notSetUp

  fun unavailableText(w: Words): String = w(
    "El soporte todavía no está disponible. Intenta más tarde.",
    "Support isn't available yet. Try again later.",
  )

  /** The sentence for a failed send or a failed list. */
  fun failure(e: ApiError, w: Words): String = when {
    e.code == "message_missing" || e.code == "message_long" -> w.message(e.code)
    // Ten a day per person; the same code means something else when signing in.
    e.code == "too_many" || e.status == 429 -> w("Ya mandaste varios mensajes hoy. Mañana puedes mandar más.", "You've sent several messages today. You can send more tomorrow.")
    unavailable(e) -> unavailableText(w)
    else -> w.error(e)
  }

  fun received(w: Words): String = w("Recibido. Te respondemos aquí mismo.", "Received. We'll answer you right here.")
}
