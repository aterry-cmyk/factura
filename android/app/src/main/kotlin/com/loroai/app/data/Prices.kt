package com.loroai.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// "Mis precios": the contractor's own price list. Each line is a job and what he charges for one
// unit of it. Loro uses these before anything else he didn't say out loud; the multiplication
// (200 sq ft × $3) is done by the app, never guessed.

/** What a price is for one of. A unit the app doesn't know yet reads as JOB. */
@Serializable
enum class PriceUnit(val raw: String) {
  /** The whole job, whatever its size. */
  @SerialName("job") JOB("job"),
  @SerialName("hour") HOUR("hour"),
  @SerialName("day") DAY("day"),
  /** Square foot, linear foot. */
  @SerialName("sqft") SQFT("sqft"),
  @SerialName("lf") LF("lf"),
  @SerialName("room") ROOM("room"),
  /** One of something: a window, a door, a fixture. */
  @SerialName("each") EACH("each");

  /** "por pie²", "la hora" — as it reads after a price: "$3.00 por pie²". */
  fun per(lang: Lang): String {
    val es = lang == Lang.ES
    return when (this) {
      JOB -> if (es) "por el trabajo" else "per job"
      HOUR -> if (es) "la hora" else "per hour"
      DAY -> if (es) "el día" else "per day"
      SQFT -> if (es) "por pie²" else "per sq ft"
      LF -> if (es) "por pie lineal" else "per linear ft"
      ROOM -> if (es) "por cuarto" else "per room"
      EACH -> if (es) "cada uno" else "each"
    }
  }

  /** As Loro's guide says it after a range, word for word as on the website: "$45–$65 por hora". */
  fun guidePer(lang: Lang): String {
    val es = lang == Lang.ES
    return when (this) {
      JOB -> if (es) "por trabajo" else "per job"
      HOUR -> if (es) "por hora" else "per hour"
      DAY -> if (es) "por día" else "per day"
      SQFT -> if (es) "por pie²" else "per sq ft"
      LF -> if (es) "por pie lineal" else "per linear ft"
      ROOM -> if (es) "por cuarto" else "per room"
      EACH -> if (es) "cada uno" else "each"
    }
  }

  /** The short name for a chooser: "Pie²", "Hora". */
  fun label(lang: Lang): String {
    val es = lang == Lang.ES
    return when (this) {
      JOB -> if (es) "Trabajo" else "Job"
      HOUR -> if (es) "Hora" else "Hour"
      DAY -> if (es) "Día" else "Day"
      SQFT -> if (es) "Pie²" else "Sq ft"
      LF -> if (es) "Pie lineal" else "Linear ft"
      ROOM -> if (es) "Cuarto" else "Room"
      EACH -> if (es) "Cada uno" else "Each"
    }
  }
}

/** A saved line of the price list. */
@Serializable
data class PriceItem(
  val id: String = "",
  val description: String = "",
  val unit: PriceUnit = PriceUnit.JOB,
  val unitPriceCents: Int = 0,
  /** The trade it belongs to ("painting"), or "". */
  val trade: String = "",
) {
  /** "$3.00 por pie²" */
  fun priceLine(lang: Lang): String = "${Money.format(unitPriceCents, lang)} ${unit.per(lang)}"
}

/** A common job for one of his trades, offered so he only has to fill in the number. Never a price. */
@Serializable
data class PriceStarter(val key: String = "", val description: String = "", val unit: PriceUnit = PriceUnit.JOB, val trade: String = "") {
  val id: String get() = key
}

/** GET /api/my-prices. */
@Serializable
data class MyPrices(val items: List<PriceItem> = emptyList(), val starters: List<PriceStarter> = emptyList())

/**
 * A line to save: with `id` it changes that line; without, it adds one (or updates the line with
 * the same description and unit).
 */
@Serializable
data class PriceDraft(
  val id: String? = null,
  val description: String = "",
  val unit: PriceUnit = PriceUnit.JOB,
  val unitPriceCents: Int = 0,
  val trade: String? = null,
)

// Loro's price guide (POST /api/prices/guide): what is normally charged for a job like this in his
// state. A range and a note, never a quote: his price is whatever he types or taps.

/** What is typical for ONE unit of a job: from `lowCents` to `highCents`, and what moves it. */
@Serializable
data class PriceGuide(val lowCents: Int = 0, val highCents: Int = 0, val note: String = "")

/** His own number for the same job: `from` is "list" (his price list) or "past" (what he charged before, always per job). */
@Serializable
data class OwnPrice(val cents: Int = 0, val unit: PriceUnit = PriceUnit.JOB, val from: String = "") {
  val fromList: Boolean get() = from == "list"
  val fromPast: Boolean get() = from == "past"
}

/** One job to ask about. `quantity` is a document line's quantity; the answer is still for one unit. */
@Serializable
data class GuideAsk(val description: String, val unit: PriceUnit = PriceUnit.JOB, val quantity: Double? = null)

/** The answer: `guides[i]` and `yours[i]` are for the i-th job asked; null = none. `state` is his state ("MD") or "". */
@Serializable
data class GuideAnswer(val guides: List<PriceGuide?> = emptyList(), val yours: List<OwnPrice?> = emptyList(), val state: String = "")
