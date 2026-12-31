package com.loroai.app.docs

import com.loroai.app.data.*

// Loro's price guide as the screens use it: the range, where his own price sits against it, the
// three amounts to tap, and the words. Number for number and word for word the website's
// lib/price-guide.ts (and what components/MyPrices.tsx and LineGuide.tsx say around it), so the
// app and the site give the same guide. Nothing here talks to the server.

/** What a row shows of Loro's guide. `of` is the job (and unit or quantity) it was asked about. */
sealed class GuideView {
  /** Loro is looking. */
  data object Busy : GuideView()
  /** Loro has no guide for that job. */
  data class None(val of: String) : GuideView()
  /** It couldn't be asked; the sentence says why. Only under a document's line. */
  data class Bad(val of: String, val text: String) : GuideView()
  data class Ok(val of: String, val guide: PriceGuide, val yours: OwnPrice?, val state: String = "") : GuideView()

  /** What it was asked about; null while it is being asked. */
  val about: String?
    get() = when (this) {
      is Busy -> null
      is None -> of
      is Bad -> of
      is Ok -> of
    }
}

object GuideLogic {
  /** How many jobs one tap asks about (the server's limit). */
  const val AT_ONCE = 12
  /** A job needs at least this many letters to be asked about. */
  const val MIN_NAME = 3

  // MARK: Numbers

  enum class Against { LOW, HIGH, OK }

  /** Where a price he is about to save sits against the guide: far under, far over, or within reason. */
  fun against(cents: Int, g: PriceGuide): Against = when {
    cents < g.lowCents * 0.6 -> Against.LOW
    cents > g.highCents * 1.6 -> Against.HIGH
    else -> Against.OK
  }

  /**
   * The middle of the range as a price someone would actually quote: quarters under $10, dollars
   * under $100, fives under $1,000, then twenty-fives; never outside the range.
   */
  fun mid(g: PriceGuide): Int {
    val mid = (g.lowCents + g.highCents) / 2.0
    val step = when {
      mid < 1000 -> 25
      mid < 10_000 -> 100
      mid < 100_000 -> 500
      else -> 2500
    }
    val rounded = Math.round(mid / step) * step
    return minOf(g.highCents.toLong(), maxOf(g.lowCents.toLong(), rounded)).toInt()
  }

  /** The amounts offered to tap: the low end, the round middle, the high end (each once). */
  fun amounts(g: PriceGuide): List<Int> = listOf(g.lowCents, mid(g), g.highCents).distinct()

  /** "$3" or "$2.50": an amount without ".00". */
  fun money(cents: Int, lang: Lang): String = Money.format(cents, lang, whole = true)

  // MARK: Which jobs to ask about

  /** A row that can be asked about: a line of his list or a common job. */
  data class Row(val id: String, val description: String, val unit: PriceUnit, val priced: Boolean)

  fun askable(description: String): Boolean = name(description).length >= MIN_NAME

  /**
   * What one tap on a group's button asks: its rows with a job name and no guide yet, the ones
   * without a price first, at most `AT_ONCE` (tap again for the rest).
   */
  fun toAsk(rows: List<Row>, has: (String) -> Boolean): List<Row> {
    val open = rows.filter { askable(it.description) && !has(it.id) }
    return (open.filter { !it.priced } + open.filter { it.priced }).take(AT_ONCE)
  }

  /** The job name as it is sent: single spaces, nothing around it. */
  fun name(description: String): String = description.replace(Regex("\\s+"), " ").trim()

  /** What a guide in "Mis precios" belongs to: the job and its unit. Change either and it is gone. */
  fun key(description: String, unit: PriceUnit): String = "${description.trim().lowercase()}|${unit.raw}"

  /** What a guide under a document's line belongs to: the job and how many. */
  fun lineKey(description: String, quantity: Double?): String = "${name(description).lowercase()}|${quantity ?: 0.0}"

  /** The quantity to send with a document's line: only when it isn't one. */
  fun lineQuantity(quantity: Double?): Double? = if (quantity != null && quantity > 0 && quantity != 1.0) quantity else null

  // MARK: Words

  fun groupButton(w: Words): String = w("✦ Guía de precios de Loro", "✦ Loro's price guide")
  fun lineButton(w: Words): String = w("✦ ¿Cuánto cobrar?", "✦ What to charge?")
  fun busy(w: Words): String = w("Loro está viendo qué se cobra…", "Loro is checking what's typical…")
  fun noneForUnit(w: Words): String = w("Loro no tiene una guía para este trabajo con esta unidad.", "Loro has no guide for this job with this unit.")
  fun noneForLine(w: Words): String =
    w("Loro no tiene una guía para este trabajo. Descríbelo con más detalle y pregunta otra vez.", "Loro has no guide for this job. Describe it in more detail and ask again.")
  fun caution(w: Words): String = w(
    "La guía es lo que se cobra normalmente por un trabajo así, según Loro. No es una cotización: tu precio lo decides tú.",
    "The guide is what's normally charged for a job like this, according to Loro. It isn't a quote: you decide your price.",
  )
  fun lineCaution(w: Words): String = w("Es una guía de Loro, no una cotización: tu precio lo decides tú.", "This is Loro's guide, not a quote: you decide your price.")

  /** "$2.50–$4.50 por pie² en MD": the range the way it is read in "Mis precios". */
  fun range(g: PriceGuide, unit: PriceUnit, state: String, lang: Lang): String =
    "${money(g.lowCents, lang)}–${money(g.highCents, lang)} ${unit.guidePer(lang)}${where(state, lang)}"

  /** "$1,800–$3,200 en MD", with " por unidad" after the range when the line is for more than one. */
  fun lineRange(g: PriceGuide, quantity: Double?, state: String, lang: Lang): String {
    val each = if (lineQuantity(quantity) != null) Words(lang)(" por unidad", " per unit") else ""
    return "${money(g.lowCents, lang)}–${money(g.highCents, lang)}$each${where(state, lang)}"
  }

  /** "✦ Lo típico: $2.50–$4.50 por pie² en MD." — the line in bold. */
  fun lead(range: String, w: Words): String = "✦ ${w("Lo típico", "Typical")}: $range."

  private fun where(state: String, lang: Lang): String = if (state.isEmpty()) "" else Words(lang)(" en $state", " in $state")

  /** What Loro says when his price is far from the guide; "" when it's within reason. */
  fun warning(cents: Int, g: PriceGuide, w: Words): String = when (against(cents, g)) {
    Against.LOW -> w(
      "Tu precio está muy por debajo de lo típico. Revisa que cubra tu tiempo y los materiales.",
      "Your price is well under what's typical. Check that it covers your time and materials.",
    )
    Against.HIGH -> w(
      "Tu precio está muy por encima de lo típico. Si es por algo especial del trabajo, dilo en el detalle.",
      "Your price is well over what's typical. If the job calls for it, say why in the detail.",
    )
    Against.OK -> ""
  }

  /** "En tu lista: $3 por pie²." / "Cobraste $2,200 por esto antes.": his own number, said plainly. */
  fun ownText(o: OwnPrice, lang: Lang): String {
    val w = Words(lang)
    val m = money(o.cents, lang)
    return if (o.fromList) w("En tu lista: $m ${o.unit.guidePer(lang)}.", "On your list: $m ${o.unit.guidePer(lang)}.")
    else w("Cobraste $m por esto antes.", "You charged $m for this before.")
  }

  /** The note and, when there is one to mention, his own number: what follows the bold line. */
  fun detail(note: String, yours: OwnPrice?, lang: Lang): String =
    listOf(note.trim(), if (yours == null) "" else ownText(yours, lang)).filter { it.isNotEmpty() }.joinToString(" ")

  /** "Usar $3.00": what a tap on an amount does, for someone who hears the screen. */
  fun useLabel(cents: Int, lang: Lang): String = Words(lang)("Usar ${Money.format(cents, lang)}", "Use ${Money.format(cents, lang)}")

  /** Why the guide couldn't be asked, in one sentence. */
  fun failure(error: Throwable, w: Words): String {
    val e = error as? ApiError ?: return couldNot(w)
    return when {
      e.code == "offline" -> w.message("offline")
      e.planBlock -> w.message(e.code)
      e.code == "ai_setup" || e.code == "ai_key" -> w.message(e.code)
      // A server from before the guide.
      e.status == 404 || e.status == 405 || e.status == 501 -> w("La guía de precios todavía no está disponible.", "The price guide isn't available yet.")
      else -> couldNot(w)
    }
  }

  private fun couldNot(w: Words): String = w("Loro no pudo dar la guía esta vez. Intenta otra vez.", "Loro couldn't give the guide this time. Try again.")
}
