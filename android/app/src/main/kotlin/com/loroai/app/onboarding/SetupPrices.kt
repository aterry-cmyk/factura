package com.loroai.app.onboarding

import com.loroai.app.data.ApiError
import com.loroai.app.data.Lang
import com.loroai.app.data.Money
import com.loroai.app.data.PriceDraft
import com.loroai.app.data.PriceStarter
import com.loroai.app.data.PriceUnit
import com.loroai.app.data.Words
import com.loroai.app.data.error
import com.loroai.app.data.generic
import com.loroai.app.data.message
import java.util.UUID

// "¿Cuánto cobras?": the one setup step after the answers are saved. The server offers common jobs
// for the trades he just picked (a description and a unit, never a price); he fills in the numbers
// he wants, tells Loro some in a sentence, or adds one by hand. Everything here can be skipped.
// (The full list lives in the app's "Mis precios" screen, in the docs package; the few rules this
// step needs are written here too.)

/** One price being filled in during the setup. */
data class SetupPriceLine(
  val description: String = "",
  val unit: PriceUnit = PriceUnit.JOB,
  /** Dollars as typed: "3", "65.50". */
  val price: String = "",
  val trade: String = "",
  val origin: Origin = Origin.TYPED,
  val id: String = "new-" + UUID.randomUUID().toString(),
) {
  enum class Origin {
    /** A common job the server offered: the description and unit are given. */
    STARTER,

    /** Loro read it from what he said. */
    READ,

    /** He is typing it himself: description, unit and price are all his. */
    TYPED,
  }

  companion object {
    /** A common job, waiting for its price. */
    fun of(starter: PriceStarter, price: String = ""): SetupPriceLine = SetupPriceLine(
      description = starter.description, unit = starter.unit, price = price, trade = starter.trade,
      origin = Origin.STARTER, id = "starter-" + starter.key,
    )
  }
}

object SetupPrices {
  /** The most one unit can cost: the same ceiling a document's line has. */
  const val MAX_CENTS = 100_000_000

  /** A typed price in cents: what `Money.parse` accepts, above zero, up to $1,000,000. */
  fun cents(text: String): Int? {
    val c = Money.parse(text.trim()) ?: return null
    return if (c > 0 && c <= MAX_CENTS) c else null
  }

  private val thousands = Regex("""^\D*\d{1,3}(,\d{3})+\D*$""")

  /**
   * What the number pad gives, as a plain amount: a comma is the decimal key on some phones
   * (unless it's clearly a thousands comma, "1,250"), digits and one dot only, two decimals.
   */
  fun cleanPrice(text: String): String {
    var t = text
    if (t.contains(",")) {
      val isThousands = t.contains(".") || thousands.matches(t)
      t = t.replace(",", if (isThousands) "" else ".")
    }
    val out = StringBuilder()
    var decimals = -1
    for (ch in t) {
      if (ch == '.') {
        if (decimals >= 0) continue
        decimals = 0
        out.append(ch)
      } else if (ch in '0'..'9') {
        if (decimals >= 2) continue
        if (decimals >= 0) decimals += 1
        out.append(ch)
      }
    }
    return out.toString()
  }

  /** A description and a price above zero: worth saving. */
  fun complete(line: SetupPriceLine): Boolean = !Setup.blank(line.description) && cents(line.price) != null

  /** A price was typed, but it isn't one (zero, or too big). */
  fun badPrice(line: SetupPriceLine): Boolean = !Setup.blank(line.price) && cents(line.price) == null

  /** What Next saves: the complete lines only. An empty list means "just move on". */
  fun drafts(lines: List<SetupPriceLine>): List<PriceDraft> = lines.mapNotNull { line ->
    val c = cents(line.price)
    if (!complete(line) || c == null) {
      null
    } else {
      PriceDraft(description = line.description.trim(), unit = line.unit, unitPriceCents = c, trade = line.trade.ifEmpty { null })
    }
  }

  private val spaces = Regex("""\s+""")

  /** Two lines are the same job when the description and the unit match, whatever the capitals. */
  fun key(description: String, unit: PriceUnit): String =
    description.lowercase().trim().split(spaces).filter { it.isNotEmpty() }.joinToString(" ") + "|" + unit.raw

  /**
   * Puts what Loro read on the step: a job already listed (a common job, or one he added) gets
   * its price filled in; anything else becomes a new line.
   */
  fun merge(read: List<PriceDraft>, into: List<SetupPriceLine>): List<SetupPriceLine> {
    val out = into.toMutableList()
    for (d in read) {
      val name = d.description.trim()
      if (name.isEmpty()) continue
      val price = if (d.unitPriceCents > 0) Money.fieldText(d.unitPriceCents) else ""
      val i = out.indexOfFirst { key(it.description, it.unit) == key(name, d.unit) }
      if (i >= 0) {
        out[i] = out[i].copy(price = price)
      } else {
        out.add(SetupPriceLine(description = name, unit = d.unit, price = price, trade = d.trade ?: "", origin = SetupPriceLine.Origin.READ))
      }
    }
    return out
  }

  /** Why reading failed, in words (the same sentences as the "Mis precios" screen). */
  fun readFailure(error: Throwable, lang: Lang): String {
    val w = Words(lang)
    val e = error as? ApiError ?: return w.generic
    if (e.planBlock) return w.message(e.code)
    if (e.notSetUp) return w("Loro no está conectado todavía. Puedes escribir tus precios abajo.", "Loro isn't connected yet. You can type your prices below.")
    if (e.code == "not_understood") {
      return w(
        "No encontré precios ahí. Dímelos con el trabajo y el precio: «pintura interior a 3 el pie».",
        "I couldn't find prices in that. Say the job and the price: “interior painting at 3 a foot”.",
      )
    }
    return w.error(e)
  }
}
