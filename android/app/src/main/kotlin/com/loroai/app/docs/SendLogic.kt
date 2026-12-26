package com.loroai.app.docs

import com.loroai.app.data.*
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit

// The rules around sending, as plain functions (no screen, no server): the client's phone and
// email asked for before a send, sending later, and Loro's automatic follow-ups. Contract:
// loro-edit-schedule-followups-contract.md.

// MARK: The client's phone and email

object ContactLogic {
  /** What is wrong with what was typed, as the server's own code; null when it can be saved. */
  fun problem(phone: String, email: String): String? {
    val p = phone.trim()
    val e = email.trim()
    if (p.isEmpty() && e.isEmpty()) return "contact_missing"
    if (p.isNotEmpty() && Phone.digits(p) == null) return "phone_invalid"
    if (e.isNotEmpty() && !Email.valid(e)) return "invalid_email"
    return null
  }

  /** True when the client can't be reached at all: Enviar asks for a number or an email first. */
  fun missing(customer: Customer): Boolean = customer.phone.trim().isEmpty() && customer.email.trim().isEmpty()

  /** What goes to the server: only what changed. A field left as it was isn't sent. */
  data class Change(val phone: String?, val email: String?) {
    val nothing: Boolean get() = phone == null && email == null
  }

  fun change(customer: Customer, phone: String, email: String): Change {
    val p = Phone.digits(phone.trim()) ?: phone.trim()
    val e = email.trim()
    val before = Phone.digits(customer.phone.trim()) ?: customer.phone.trim()
    return Change(phone = if (p == before) null else p, email = if (e == customer.email.trim()) null else e)
  }

  fun title(kind: DocKind, w: Words): String =
    if (kind == DocKind.INVOICE) w("¿A dónde se la mandamos?", "Where should we send it?") else w("¿A dónde se lo mandamos?", "Where should we send it?")

  fun hint(w: Words): String = w(
    "Con uno basta: su celular para mandársela por texto, o su correo.",
    "One is enough: their cell number to text it, or their email.",
  )

  /** The sentence for a refusal; null when the app's general sentence is right. */
  fun failure(e: ApiError, w: Words): String? = when {
    e.code == "contact_missing" -> w("Escribe su celular o su correo.", "Enter their cell number or their email.")
    e.code == "phone_invalid" -> w("Ese celular no parece completo: son 10 dígitos.", "That cell number doesn't look complete: it takes 10 digits.")
    e.code == "invalid_email" -> w("Revisa el correo: parece que le falta algo.", "Check the email: something seems to be missing.")
    notHere(e) -> w("Guardar los datos del cliente desde aquí todavía no está disponible.", "Saving the client's details from here isn't available yet.")
    else -> null
  }

  /** True when the server doesn't have this yet (an older one): say so, never crash. */
  fun notHere(e: ApiError): Boolean = e.status == 404 || e.status == 405 || e.notSetUp
}

// MARK: Sending later

object LaterLogic {
  /** Times are offered in steps of this many minutes. */
  const val STEP = 15
  /** How many days ahead can be picked on screen (the server takes up to 60). */
  const val DAYS = 14
  private const val DAY_MINUTES = 24 * 60

  private val weekEs = listOf("lun", "mar", "mié", "jue", "vie", "sáb", "dom")
  private val weekEn = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

  /** The days offered: today and the ones after it. */
  fun days(today: LocalDate): List<LocalDate> = (0 until DAYS).map { today.plusDays(it.toLong()) }

  /** "Hoy", "Mañana", or "lun 28 dic" / "Mon, Dec 28". */
  fun dayLabel(day: LocalDate, today: LocalDate, lang: Lang): String {
    val w = Words(lang)
    if (day == today) return w("Hoy", "Today")
    if (day == today.plusDays(1)) return w("Mañana", "Tomorrow")
    val week = (if (lang == Lang.ES) weekEs else weekEn)[day.dayOfWeek.value - 1]
    return if (lang == Lang.ES) "$week ${Dates.short(day.toString(), lang)}" else "$week, ${Dates.short(day.toString(), lang)}"
  }

  /** "8:00 a. m." / "8:00 AM" from minutes after midnight. */
  fun timeLabel(minutes: Int, lang: Lang): String {
    val m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES
    val hour = m / 60
    val twelve = if (hour % 12 == 0) 12 else hour % 12
    val min = (m % 60).toString().padStart(2, '0')
    val half = if (lang == Lang.ES) (if (hour < 12) "a. m." else "p. m.") else (if (hour < 12) "AM" else "PM")
    return "$twelve:$min $half"
  }

  /** The time a step earlier or later, going around midnight. */
  fun stepped(minutes: Int, steps: Int): Int = (((minutes + steps * STEP) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES

  /** The quick times offered under the stepper: morning, noon, end of the day. */
  val quickTimes: List<Int> = listOf(8 * 60, 12 * 60, 17 * 60)

  /**
   * What the sheet opens on: tomorrow at 8:00 in the morning, the time most people mean by
   * "later"; before noon, today at 5:00 in the afternoon.
   */
  fun defaultChoice(now: ZonedDateTime): Pair<LocalDate, Int> =
    if (now.hour < 12) now.toLocalDate() to 17 * 60 else now.toLocalDate().plusDays(1) to 8 * 60

  /** The moment picked, in the phone's own time zone. */
  fun instant(day: LocalDate, minutes: Int, zone: ZoneId): Instant =
    ZonedDateTime.of(day, java.time.LocalTime.of(minutes / 60, minutes % 60), zone).toInstant()

  /** The server's code for a time it won't take; null when it will. */
  fun problem(at: Instant, now: Instant): String? {
    if (at.isBefore(now.plus(5, ChronoUnit.MINUTES))) return "bad_time"
    if (at.isAfter(now.plus(60, ChronoUnit.DAYS))) return "bad_time"
    return null
  }

  /** "por texto", "por correo", "por WhatsApp". */
  fun channelWords(channel: String?, w: Words): String = when (channel) {
    "email" -> w("por correo", "by email")
    "whatsapp" -> w("por WhatsApp", "on WhatsApp")
    else -> w("por texto", "by text")
  }

  /** The ways a document can be sent later: the same as now, without the owner's own WhatsApp (that one is a link he taps). */
  fun ways(options: List<DocsLogic.SendOption>): List<DocsLogic.SendOption> = options.filter { it.way.channel != null }

  /** "mañana a las 8:00 a. m." / "tomorrow at 8:00 AM" from a moment, on the phone's own clock. */
  fun whenWords(at: Instant, lang: Lang, now: Instant, zone: ZoneId): String {
    val w = Words(lang)
    val then = at.atZone(zone)
    val today = now.atZone(zone).toLocalDate()
    val day = then.toLocalDate()
    val time = timeLabel(then.hour * 60 + then.minute, lang)
    val dayWords = when (day) {
      today -> w("hoy", "today")
      today.plusDays(1) -> w("mañana", "tomorrow")
      else -> if (lang == Lang.ES) "el ${dayLabel(day, today, lang)}" else "on ${dayLabel(day, today, lang)}"
    }
    // Spanish says "a la 1:00" and "a las 2:00".
    val at = if (then.hour % 12 == 1) "a la" else "a las"
    return if (lang == Lang.ES) "$dayWords $at $time" else "$dayWords at $time"
  }

  /** "Programada: mañana a las 8:00 a. m., por texto"; null when nothing is scheduled (or the time can't be read). */
  fun scheduledLine(doc: Doc, lang: Lang, now: Instant, zone: ZoneId): String? {
    val iso = doc.scheduledSendAt ?: return null
    val at = try {
      Instant.parse(iso)
    } catch (_: Exception) {
      return null
    }
    val w = Words(lang)
    val head = if (doc.kind == DocKind.INVOICE) w("Programada", "Scheduled") else w("Programado", "Scheduled")
    return "$head: ${whenWords(at, lang, now, zone)}, ${channelWords(doc.scheduledChannel, w)}"
  }

  /** "Listo. Sale mañana a las 8:00 a. m., por texto." */
  fun done(at: Instant, channel: String, lang: Lang, now: Instant, zone: ZoneId): String {
    val w = Words(lang)
    return w("Listo. Sale ${whenWords(at, lang, now, zone)}, ${channelWords(channel, w)}.", "Done. It goes out ${whenWords(at, lang, now, zone)}, ${channelWords(channel, w)}.")
  }

  /** The sentence for a refusal; null when the app's general sentence is right. */
  fun failure(e: ApiError, w: Words): String? = when {
    e.code == "bad_time" -> w("Escoge una hora que todavía no haya pasado (y a lo mucho 60 días adelante).", "Pick a time that hasn't passed yet (and at most 60 days ahead).")
    e.code == "no_recipient" -> w("A este cliente le falta el celular o el correo para mandarla así.", "This client is missing the cell number or email to send it that way.")
    e.code == "no_consent" -> w("Este cliente no ha aceptado mensajes por WhatsApp.", "This client hasn't agreed to WhatsApp messages.")
    e.code == "closed" -> w.message("closed")
    e.code == "demo" -> w.message("demo")
    // "setup" with a 501 from the route itself means that way of sending isn't connected.
    e.code == "setup" && e.status == 501 -> w("Esa forma de enviar todavía no está conectada.", "That way of sending isn't connected yet.")
    ContactLogic.notHere(e) -> w("Enviar más tarde todavía no está disponible.", "Sending later isn't available yet.")
    else -> null
  }
}

// MARK: Loro's automatic follow-ups

object FollowUpLogic {
  /** The block shows on a sent document that is still open, once the server says where its follow-ups stand. */
  fun shows(detail: DocDetail): Boolean = detail.followUps != null && detail.doc.status == DocStatus.SENT

  fun title(w: Words): String = w("Seguimiento automático", "Automatic follow-up")

  /** Why the next one goes out, after "Loro le escribe el 3 de enero: ". */
  fun reason(kind: String, docKind: DocKind, w: Words): String = when (kind) {
    "unopened" -> if (docKind == DocKind.INVOICE) w("todavía no la ha abierto", "they haven't opened it yet") else w("todavía no lo ha abierto", "they haven't opened it yet")
    "due_soon" -> w("un día antes de que venza", "the day before it's due")
    "due" -> w("el día que vence", "the day it's due")
    "overdue" -> w("porque sigue sin pagar", "because it's still unpaid")
    "expiring" -> w("antes de que el estimado venza", "before the estimate expires")
    else -> w("para recordárselo", "as a reminder")
  }

  /** The line under the switch. */
  fun line(f: FollowUps, doc: Doc, lang: Lang, today: LocalDate): String {
    val w = Words(lang)
    if (!f.on) return w("Apagado: Loro no le escribe a este cliente.", "Off: Loro won't write to this client.")
    val next = f.next
    if (next != null && next.on.length >= 10) {
      val day = Dates.day(next.on)
      val whenWords = when (day) {
        null -> next.on
        today -> w("hoy", "today")
        today.plusDays(1) -> w("mañana", "tomorrow")
        else -> if (lang == Lang.ES) "el ${Dates.dayMonth(next.on, lang)}" else "on ${Dates.dayMonth(next.on, lang)}"
      }
      return w("Loro le escribe $whenWords: ${reason(next.kind, doc.kind, w)}.", "Loro writes to them $whenWords: ${reason(next.kind, doc.kind, w)}.")
    }
    if (f.sent > 0) {
      return if (f.sent == 1) w("Loro ya le escribió una vez.", "Loro has written to them once.") else w("Loro ya le escribió ${f.sent} veces.", "Loro has written to them ${f.sent} times.")
    }
    return w("Encendido: Loro le escribe cuando haga falta.", "On: Loro writes to them when it's needed.")
  }

  /** The sentence for a refused switch; null when the app's general sentence is right. */
  fun failure(e: ApiError, w: Words): String? =
    if (ContactLogic.notHere(e)) w("Cambiar el seguimiento todavía no está disponible.", "Changing the follow-up isn't available yet.") else null
}

// MARK: Editing

object EditLogic {
  /** A document can be changed until it is paid, accepted or void. */
  fun canEdit(kind: DocKind, status: DocStatus): Boolean = status == DocStatus.DRAFT || status == DocStatus.SENT

  /** The sentence for a refused save; null when the general ones fit. */
  fun failure(e: ApiError, kind: DocKind, w: Words): String? = when {
    e.code == "closed" -> w.message("closed")
    // What a server from before this answers for a document already sent.
    e.code == "not_draft" ->
      if (kind == DocKind.INVOICE) w("Cambiar una factura ya enviada todavía no está disponible.", "Changing an invoice that was already sent isn't available yet.")
      else w("Cambiar un estimado ya enviado todavía no está disponible.", "Changing an estimate that was already sent isn't available yet.")
    e.code == "kind_changed" -> w("Una factura no se puede volver estimado (ni al revés).", "An invoice can't become an estimate (or the other way).")
    e.status == 404 -> w("Ese documento ya no existe.", "That document doesn't exist any more.")
    else -> null
  }

  /** "Guardada. ¿Se la mandas otra vez?" after changing one that was already sent. */
  fun resendQuestion(kind: DocKind, w: Words): String =
    if (kind == DocKind.INVOICE) w("Guardada. ¿Se la mandas otra vez?", "Saved. Send it again?") else w("Guardado. ¿Se lo mandas otra vez?", "Saved. Send it again?")

  fun savedWords(kind: DocKind, w: Words): String = if (kind == DocKind.INVOICE) w("Guardada", "Saved") else w("Guardado", "Saved")
}
