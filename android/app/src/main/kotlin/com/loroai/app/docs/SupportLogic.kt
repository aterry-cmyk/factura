package com.loroai.app.docs

import com.loroai.app.data.*
import java.time.Instant
import java.time.ZoneId

// "Soporte" as plain rules (the iPhone app's SupportLogic.swift): when a message can be sent,
// what goes to the server with it, what each refusal says, how a ticket's status and date read.
// No screen, no server.

object SupportLogic {
  /** What the message is about. `raw` is what the server stores. */
  enum class Topic(val raw: String) {
    PROBLEM("problem"), QUESTION("question"), IDEA("idea");

    companion object {
      /** A topic this build doesn't know reads as a problem: the server's own default. */
      fun of(raw: String): Topic = entries.firstOrNull { it.raw == raw } ?: PROBLEM
    }
  }

  /** The server's limits on a message (POST /api/support). */
  const val MIN_CHARS = 5
  const val MAX_CHARS = 2000

  /** From here on the screen says how much room is left. */
  const val COUNTER_FROM = 1800

  /** How many messages come back at most; one more sent pushes the oldest off. */
  const val LIST_LIMIT = 30

  /** Longer than this and a ticket shows its start, with a way to read the rest. */
  const val LONG_FROM = 220

  /** Where he was when he wrote: sent as `screen`, the same in both languages so the team can count them. */
  const val SCREEN_NAME = "Más → Soporte"

  fun trimmed(text: String): String = text.trim()

  /** How long the message is, the way the server counts it (JavaScript's `length`), after trimming. */
  fun length(text: String): Int = trimmed(text).length

  /** What stops this message, as the server's own code, or null when it can go. */
  fun problem(text: String): String? {
    val n = length(text)
    if (n < MIN_CHARS) return "message_missing"
    if (n > MAX_CHARS) return "message_long"
    return null
  }

  /**
   * False only while nothing is written: anything else is checked on Enviar, so he is told what's
   * wrong instead of facing a dead button.
   */
  fun hasText(text: String): Boolean = trimmed(text).isNotEmpty()

  /** "1,850 de 2,000" once the message is near the limit; null before that. */
  fun counter(text: String, w: Words): String? {
    val n = length(text)
    if (n < COUNTER_FROM) return null
    return w("${grouped(n)} de ${grouped(MAX_CHARS)}", "${grouped(n)} of ${grouped(MAX_CHARS)}")
  }

  fun overLimit(text: String): Boolean = length(text) > MAX_CHARS

  /** 1850 → "1,850": the same in both languages, the way the app writes money. */
  fun grouped(n: Int): String = n.toString().reversed().chunked(3).joinToString(",").reversed()

  /** What goes to POST /api/support. A blank version or device isn't sent at all. */
  fun body(text: String, topic: Topic, appVersion: String, device: String): NewTicket {
    fun clip(s: String, max: Int): String? = trimmed(s).take(max).ifEmpty { null }
    return NewTicket(message = trimmed(text), topic = topic.raw, screen = clip(SCREEN_NAME, 80), appVersion = clip(appVersion, 40), device = clip(device, 80))
  }

  /** The ticket to show on top right after the server took it: his words, and the server's number. */
  fun ticket(sent: SupportSent, body: NewTicket, now: Instant): SupportTicket =
    SupportTicket(id = sent.id, number = sent.number, topic = body.topic, message = body.message, status = "open", reply = "", createdAt = now.toString(), answeredAt = null)

  /** The list with a just-sent ticket on top, never twice, never longer than the server's own list. */
  fun adding(ticket: SupportTicket, list: List<SupportTicket>): List<SupportTicket> =
    (listOf(ticket) + list.filter { it.id != ticket.id }).take(LIST_LIMIT)

  // MARK: Words

  fun topicName(topic: Topic, w: Words): String = when (topic) {
    Topic.PROBLEM -> w("Problema", "Problem")
    Topic.QUESTION -> w("Pregunta", "Question")
    Topic.IDEA -> w("Idea", "Idea")
  }

  /** The example in the empty box: it asks for what the team needs to know for that kind of message. */
  fun placeholder(topic: Topic, w: Words): String = when (topic) {
    Topic.PROBLEM -> w("¿Qué estabas haciendo y qué pasó?", "What were you doing, and what happened?")
    Topic.QUESTION -> w("¿Qué quieres saber?", "What would you like to know?")
    Topic.IDEA -> w("¿Qué te gustaría que Loro hiciera?", "What would you like Loro to do?")
  }

  /** A status this build doesn't know reads as still open, so nothing looks finished that isn't. */
  fun statusName(status: String, w: Words): String = when (status) {
    "answered" -> w("Respondido", "Answered")
    "closed" -> w("Cerrado", "Closed")
    else -> w("Abierto", "Open")
  }

  /** How a status is coloured: waiting on the team is amber, an answer is green, a closed one is quiet. */
  enum class Tone { WAIT, GOOD, NEUTRAL }

  fun statusTone(status: String): Tone = when (status) {
    "answered" -> Tone.GOOD
    "closed" -> Tone.NEUTRAL
    else -> Tone.WAIT
  }

  /** "Problema · S-0012"; just the word when the number didn't come. */
  fun label(ticket: SupportTicket, w: Words): String {
    val topic = topicName(Topic.of(ticket.topic), w)
    return if (ticket.number.isEmpty()) topic else "$topic · ${ticket.number}"
  }

  /** What the sent line says. The contract's own words. */
  fun received(w: Words): String = w("Recibido. Te respondemos aquí mismo.", "Got it. We'll answer you right here.")

  /**
   * A refusal of this screen's own, in words. `underBox` says the sentence is about what he wrote
   * (it goes under the box); otherwise it is about sending at all.
   */
  data class Refusal(val underBox: Boolean, val text: String)

  /** True when the server doesn't have support yet (an older one, or the demo). */
  fun notHere(e: ApiError): Boolean = e.notSetUp || e.status == 404

  /** Null: nothing special, the app's general sentence for that error is right. */
  fun failure(error: Throwable, w: Words): Refusal? {
    val e = error as? ApiError ?: return null
    return when (e.code) {
      "message_missing" -> Refusal(true, w("Cuéntanos un poco más: por lo menos $MIN_CHARS letras.", "Tell us a little more: at least $MIN_CHARS characters."))
      "message_long" -> Refusal(true, w("Tu mensaje es muy largo. Acórtalo a ${grouped(MAX_CHARS)} caracteres.", "Your message is too long. Shorten it to ${grouped(MAX_CHARS)} characters."))
      // The general "too_many" is about sign-in tries and says to wait 15 minutes; here it is a day's worth of messages.
      "too_many" -> Refusal(
        false,
        w(
          "Ya nos escribiste 10 veces hoy. Mañana puedes mandar más; los que ya llegaron los vamos a responder.",
          "You've written to us 10 times today. You can send more tomorrow; we'll answer the ones we already have.",
        ),
      )
      // A server that doesn't have support yet: say that, not "something failed".
      else -> if (notHere(e)) Refusal(false, w("El soporte todavía no está conectado aquí. Intenta más tarde.", "Support isn't connected here yet. Try again later.")) else null
    }
  }

  // MARK: Dates

  /** A server timestamp, with or without fractions of a second (JavaScript sends them). */
  fun instant(iso: String): Instant? = try {
    Instant.parse(iso)
  } catch (_: Exception) {
    null
  }

  /**
   * "Hoy", "Ayer", "20 dic", or "20 dic 2025" for another year: the day on his own clock.
   * "" when the server sent no date.
   */
  fun whenText(iso: String, lang: Lang, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): String {
    val day = (instant(iso) ?: return "").atZone(zone).toLocalDate()
    val today = now.atZone(zone).toLocalDate()
    val w = Words(lang)
    if (day == today) return w("Hoy", "Today")
    if (day == today.minusDays(1)) return w("Ayer", "Yesterday")
    val short = Dates.short(day.toString(), lang)
    return if (day.year == today.year) short else "$short ${day.year}"
  }

  // MARK: What he is using

  /** "2.0 (2017)": the version people see and the build number; "" when neither is known. */
  fun appVersion(name: String?, code: Long?): String {
    val version = name.orEmpty().trim()
    val build = if (code != null && code > 0) code.toString() else ""
    if (version.isEmpty()) return if (build.isEmpty()) "" else "($build)"
    return if (build.isEmpty()) version else "$version ($build)"
  }

  /** "Google Pixel 7 · Android 15": the phone as it names itself, and its system. */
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
    return if (phone.isEmpty()) system else "$phone · $system"
  }
}
