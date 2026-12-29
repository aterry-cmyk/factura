package com.loroai.app.data

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.roundToLong

// Money, the same way the server does it (lib/money.ts): whole cents, rounded once per line.

object Money {
  fun lineTotal(quantity: Double, unitPriceCents: Int): Int = (quantity * unitPriceCents).roundToLong().toInt()

  data class Totals(val subtotalCents: Int, val taxCents: Int, val totalCents: Int)

  /** `lines` are (quantity, unitPriceCents). */
  fun totals(lines: List<Pair<Double, Int>>, taxRate: Double): Totals {
    val subtotal = lines.sumOf { lineTotal(it.first, it.second) }
    val tax = (subtotal * taxRate / 100).roundToLong().toInt()
    return Totals(subtotal, tax, subtotal + tax)
  }

  /** "$1,350.00"; with `whole`, "$1,350" when there are no cents (the way Loro says a total). */
  fun format(cents: Int, lang: Lang = Lang.ES, whole: Boolean = false): String {
    val negative = cents < 0
    val a = abs(cents.toLong())
    val dollars = (a / 100).toString().reversed().chunked(3).joinToString(",").reversed()
    val noCents = whole && a % 100 == 0L
    val body = if (noCents) "\$" + dollars else "\$" + dollars + "." + (a % 100).toString().padStart(2, '0')
    return if (negative) "-$body" else body
  }

  private val price = Regex("""^\d{0,9}(\.\d{0,2})?$""")

  /** Reads what a person types as a price: "$2,200", "49.5", "1 350.00". Null when it isn't one. */
  fun parse(text: String): Int? {
    val cleaned = text.replace("$", "").replace(",", "").replace(" ", "")
    if (cleaned.isEmpty() || cleaned == "." || !price.matches(cleaned)) return null
    val value = cleaned.toBigDecimalOrNull() ?: return null
    return value.multiply(BigDecimal(100)).setScale(0, RoundingMode.HALF_UP).toInt()
  }

  /** The text for a price field: "2200" or "49.50". */
  fun fieldText(cents: Int): String =
    if (cents % 100 == 0) (cents / 100).toString() else "${cents / 100}.${(cents % 100).toString().padStart(2, '0')}"
}

object Phone {
  /** The ten digits of a US number, or null: "(703) 555-0123", "+1 703 555 0123" → "7035550123". */
  fun digits(text: String): String? {
    var d = text.filter { it.isDigit() }
    if (d.length == 11 && d.startsWith("1")) d = d.drop(1)
    return if (d.length == 10) d else null
  }

  fun valid(text: String): Boolean = digits(text) != null

  /** "(703) 555-0123" from whatever is stored; the input back when it isn't a US number. */
  fun pretty(text: String): String {
    val d = digits(text) ?: return text
    return "(${d.take(3)}) ${d.substring(3, 6)}-${d.takeLast(4)}"
  }

  /** As he types: up to ten digits, shaped "(703) 555-01". */
  fun typing(text: String): String {
    var d = text.filter { it.isDigit() }
    if (d.length == 11 && d.startsWith("1")) d = d.drop(1)
    d = d.take(10)
    return when {
      d.length <= 3 -> d
      d.length <= 6 -> "(${d.take(3)}) ${d.drop(3)}"
      else -> "(${d.take(3)}) ${d.substring(3, 6)}-${d.drop(6)}"
    }
  }
}

object Email {
  private val shape = Regex("""^[^@\s]+@[^@\s]+\.[^@\s]{2,}$""")
  fun valid(text: String): Boolean = shape.matches(text.trim())
}

object Dates {
  // Month names are written here rather than asked of the phone, so every phone prints the same.
  private val monthsEs = listOf("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre")
  private val monthsEn = listOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")

  /** Year, month, day from "2027-01-07" (or a timestamp starting that way). */
  private fun parts(iso: String): Triple<Int, Int, Int>? {
    val p = iso.take(10).split("-").mapNotNull { it.toIntOrNull() }
    if (p.size != 3 || p[1] !in 1..12 || p[2] !in 1..31) return null
    return Triple(p[0], p[1], p[2])
  }

  /** "7 de enero de 2027" / "January 7, 2027" from "2027-01-07". */
  fun long(iso: String, lang: Lang): String {
    val (y, m, d) = parts(iso) ?: return iso
    return if (lang == Lang.ES) "$d de ${monthsEs[m - 1]} de $y" else "${monthsEn[m - 1]} $d, $y"
  }

  /** "7 ene" / "Jan 7". */
  fun short(iso: String, lang: Lang): String {
    val (_, m, d) = parts(iso) ?: return iso
    return if (lang == Lang.ES) "$d ${monthsEs[m - 1].take(3)}" else "${monthsEn[m - 1].take(3)} $d"
  }

  /** "7 de enero" / "January 7": the day without its year. */
  fun dayMonth(iso: String, lang: Lang): String {
    val (_, m, d) = parts(iso) ?: return iso
    return if (lang == Lang.ES) "$d de ${monthsEs[m - 1]}" else "${monthsEn[m - 1]} $d"
  }

  /** "7 ene 2027" / "Jan 7, 2027": the short date for tight places, with its year. */
  fun shortYear(iso: String, lang: Lang): String {
    val (y, _, _) = parts(iso) ?: return iso
    return if (lang == Lang.ES) "${short(iso, lang)} $y" else "${short(iso, lang)}, $y"
  }

  fun day(iso: String): LocalDate? = try {
    LocalDate.parse(iso.take(10))
  } catch (_: Exception) {
    null
  }

  /** "hace 2 h", "ayer", "hace 3 días" from an ISO timestamp; "" when it can't be read. */
  fun ago(isoTime: String, lang: Lang, now: Instant = Instant.now()): String {
    val then = try {
      Instant.parse(isoTime)
    } catch (_: Exception) {
      return ""
    }
    val es = lang == Lang.ES
    val minutes = Duration.between(then, now).toMinutes()
    return when {
      minutes < 1 -> if (es) "ahora" else "now"
      minutes < 60 -> if (es) "hace $minutes min" else "$minutes min ago"
      minutes < 24 * 60 -> if (es) "hace ${minutes / 60} h" else "${minutes / 60} hr ago"
      minutes < 48 * 60 -> if (es) "ayer" else "yesterday"
      minutes < 30 * 24 * 60 -> if (es) "hace ${minutes / (24 * 60)} días" else "${minutes / (24 * 60)} days ago"
      else -> short(isoTime, lang)
    }
  }
}
