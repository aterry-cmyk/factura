package com.loroai.app.docs

import com.loroai.app.data.*
import java.util.Locale
import java.util.UUID

// "Mis precios" as plain rules: what a line on screen is, when it is complete, what gets sent,
// how lines Loro read are merged in, how the list is grouped. No screen, no server.
// (The iPhone app's PricesLogic.swift; its checks are in PricesLogicTest.kt.)

/**
 * One line of the price list as it is on the screen: saved, being changed, or not saved yet.
 * `saved` is the line as the server has it (null for one that was never saved); `price` is
 * dollars as typed ("3", "65.50"); `trade` is the trade it belongs to ("painting"), or "".
 */
data class PriceLine(
  val description: String = "",
  val price: String = "",
  val unit: PriceUnit = PriceUnit.JOB,
  val trade: String = "",
  val id: String = "new-" + UUID.randomUUID().toString(),
  val saved: PriceItem? = null,
) {
  /** A saved line, as it came from the server. */
  constructor(item: PriceItem) : this(item.description, Money.fieldText(item.unitPriceCents), item.unit, item.trade, item.id, item)

  val isNew: Boolean get() = saved == null

  /** The price in cents; null until it is an amount above zero. */
  val cents: Int? get() = PricesLogic.cents(price)
}

/** A run of lines under one heading: a trade, "General", or the ones not saved yet. */
data class PriceGroup(val id: String, val title: String, val lines: List<PriceLine>)

object PricesLogic {
  /** The most one unit can cost: the same ceiling a document's line has. */
  const val MAX_CENTS = 100_000_000

  /** What a line still needs before it can be saved. */
  enum class Missing {
    DESCRIPTION, PRICE;

    fun message(lang: Lang): String {
      val w = Words(lang)
      return when (this) {
        DESCRIPTION -> w("Escribe el trabajo.", "Type the job.")
        PRICE -> w("Pon un precio mayor que cero.", "Enter a price above zero.")
      }
    }
  }

  fun trimmed(s: String): String = s.trim()

  /** A typed price in cents: what `Money.parse` accepts, above zero, up to $1,000,000. */
  fun cents(text: String): Int? {
    val c = Money.parse(trimmed(text)) ?: return null
    return if (c > 0 && c <= MAX_CENTS) c else null
  }

  private val thousandsShape = Regex("^\\D*\\d{1,3}(,\\d{3})+\\D*$")

  /**
   * What the number pad gives, made into a plain amount as it is typed. A comma is the decimal
   * key on a phone set to Spanish (Spain), so it counts as the dot; "1,250" and "1,250.00"
   * (pasted, with a thousands comma) lose the comma instead. Two decimals at most.
   */
  fun cleanPrice(text: String): String {
    var t = text
    if (t.contains(",")) {
      val thousands = t.contains(".") || thousandsShape.matches(t)
      t = t.replace(",", if (thousands) "" else ".")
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

  /** The price a row shows: whatever amount is typed, even one too big to save (the row says so). */
  fun shownCents(line: PriceLine): Int? {
    val c = Money.parse(trimmed(line.price)) ?: return null
    return if (c > 0) c else null
  }

  // MARK: One line

  fun missing(line: PriceLine): List<Missing> {
    val out = mutableListOf<Missing>()
    if (trimmed(line.description).isEmpty()) out.add(Missing.DESCRIPTION)
    if (line.cents == null) out.add(Missing.PRICE)
    return out
  }

  /** A description and a price above zero. */
  fun complete(line: PriceLine): Boolean = missing(line).isEmpty()

  /** Nothing typed in it at all. */
  fun isBlank(line: PriceLine): Boolean = trimmed(line.description).isEmpty() && trimmed(line.price).isEmpty()

  /** True for a line the server doesn't have as it stands: new, or changed since it was saved. */
  fun changed(line: PriceLine): Boolean {
    val s = line.saved ?: return true
    return trimmed(line.description) != s.description || line.unit != s.unit || Money.parse(trimmed(line.price)) != s.unitPriceCents
  }

  /** What goes to the server for a line: only when it is complete and not already saved that way. */
  fun draft(line: PriceLine): PriceDraft? {
    if (!complete(line) || !changed(line)) return null
    val cents = line.cents ?: return null
    return PriceDraft(
      id = line.saved?.id,
      description = trimmed(line.description),
      unit = line.unit,
      unitPriceCents = cents,
      trade = if (line.trade.isEmpty()) null else line.trade,
    )
  }

  // MARK: Common jobs

  /** Two lines are the same job when the description and the unit match, whatever the capitals. */
  fun key(description: String, unit: PriceUnit): String {
    val words = description.lowercase(Locale.ROOT).split(Regex("\\s+")).filter { it.isNotEmpty() }.joinToString(" ")
    return words + "|" + unit.raw
  }

  /** The common jobs still worth offering: the ones that aren't in the list already. */
  fun openStarters(starters: List<PriceStarter>, lines: List<PriceLine>): List<PriceStarter> {
    val have = lines.map { key(it.description, it.unit) }.toSet()
    return starters.filter { !have.contains(key(it.description, it.unit)) }
  }

  /** A common job with the price typed beside it, as a line to save. Null until the price is one. */
  fun draft(starter: PriceStarter, price: String): PriceDraft? {
    val c = cents(price) ?: return null
    return PriceDraft(
      id = null,
      description = starter.description,
      unit = starter.unit,
      unitPriceCents = c,
      trade = if (starter.trade.isEmpty()) null else starter.trade,
    )
  }

  /**
   * Everything that would be saved right now: the complete, unsaved lines, then the common jobs
   * that got a price. Incomplete ones are left out (and stay on screen).
   */
  fun drafts(lines: List<PriceLine>, starters: List<PriceStarter> = emptyList(), prices: Map<String, String> = emptyMap()): List<PriceDraft> =
    lines.mapNotNull { draft(it) } + openStarters(starters, lines).mapNotNull { draft(it, prices[it.key] ?: "") }

  // MARK: What Loro read

  /**
   * Puts the lines Loro read into the list. A job already there (same description and unit) gets
   * the new price instead of a second row; a new one is added, not saved, for him to check.
   */
  fun merge(read: List<PriceDraft>, into: List<PriceLine>, starters: List<PriceStarter> = emptyList()): List<PriceLine> {
    val out = into.toMutableList()
    for (d in read) {
      val name = trimmed(d.description)
      if (name.isEmpty()) continue
      val k = key(name, d.unit)
      val price = if (d.unitPriceCents > 0) Money.fieldText(d.unitPriceCents) else ""
      val i = out.indexOfFirst { key(it.description, it.unit) == k }
      if (i >= 0) {
        if (out[i].cents != d.unitPriceCents) out[i] = out[i].copy(price = price)
      } else {
        val trade = d.trade ?: starters.firstOrNull { key(it.description, it.unit) == k }?.trade ?: ""
        out.add(PriceLine(description = name, price = price, unit = d.unit, trade = trade))
      }
    }
    return out
  }

  /**
   * The list after the server answered. `keep` says which of the lines on screen stay as they
   * are: after a save, the ones that weren't complete; after a refresh, everything not saved.
   */
  fun refreshed(lines: List<PriceLine>, with: List<PriceItem>, keep: (PriceLine) -> Boolean): List<PriceLine> {
    val out = mutableListOf<PriceLine>()
    for (item in with) {
      val mine = lines.firstOrNull { it.saved?.id == item.id }
      if (mine != null && changed(mine) && keep(mine)) {
        out.add(mine.copy(saved = item))
      } else {
        out.add(PriceLine(item))
      }
    }
    out.addAll(lines.filter { it.isNew && keep(it) })
    return out
  }

  // MARK: Groups

  /** A trade, by the id the server uses, with its name in both languages. */
  data class TradeName(val id: String, val es: String, val en: String)

  /** The trades' names, by the ids the server uses (the same twelve the setup offers). */
  val trades: List<TradeName> = listOf(
    TradeName("painting", "Pintura", "Painting"), TradeName("remodeling", "Remodelación", "Remodeling"), TradeName("roofing", "Techos", "Roofing"),
    TradeName("landscaping", "Jardinería", "Landscaping"), TradeName("cleaning", "Limpieza", "Cleaning"), TradeName("plumbing", "Plomería", "Plumbing"),
    TradeName("electrical", "Electricidad", "Electrical"), TradeName("flooring", "Pisos", "Flooring"), TradeName("drywall", "Drywall", "Drywall"),
    TradeName("hvac", "Aire acondicionado", "HVAC"), TradeName("concrete", "Concreto", "Concrete"), TradeName("other", "Otro", "Other"),
  )

  val tradeIds: List<String> get() = trades.map { it.id }

  /** "Pintura" for "painting"; "General" for no trade or one the app doesn't know. */
  fun tradeName(id: String, lang: Lang): String {
    val t = trades.firstOrNull { it.id == id } ?: return "General"
    return if (lang == Lang.ES) t.es else t.en
  }

  /**
   * The list as the screen shows it: the lines not saved yet first (so what Loro just read is
   * right there), then one group per trade in the trades' own order, then "General".
   */
  fun groups(lines: List<PriceLine>, lang: Lang): List<PriceGroup> {
    val out = mutableListOf<PriceGroup>()
    val fresh = lines.filter { it.isNew }
    if (fresh.isNotEmpty()) out.add(PriceGroup("new", Words(lang)("Nuevos", "New"), fresh))
    val saved = lines.filter { !it.isNew }
    for (t in trades) {
      val mine = saved.filter { it.trade == t.id }
      if (mine.isNotEmpty()) out.add(PriceGroup(t.id, tradeName(t.id, lang), mine))
    }
    val rest = saved.filter { line -> trades.none { it.id == line.trade } }
    if (rest.isNotEmpty()) out.add(PriceGroup("general", "General", rest))
    return out
  }

  // MARK: Words

  /** Why reading failed, when it has its own sentence; null for anything `Words.error` covers. */
  fun readFailure(error: Throwable, w: Words): String? {
    val e = error as? ApiError ?: return null
    if (e.planBlock) return w.message(e.code)
    if (e.notSetUp) return w("Loro no está conectado todavía. Puedes escribir tus precios abajo.", "Loro isn't connected yet. You can type your prices below.")
    if (e.code == "not_understood") {
      return w(
        "No encontré precios ahí. Dímelos con el trabajo y el precio: «pintura interior a 3 el pie».",
        "I couldn't find prices in that. Say the job and the price: “interior painting at 3 a foot”.",
      )
    }
    return null
  }
}
