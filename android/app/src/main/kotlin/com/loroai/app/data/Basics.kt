package com.loroai.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.util.Calendar

@Serializable
enum class Lang(val raw: String) {
  @SerialName("es") ES("es"),
  @SerialName("en") EN("en");

  companion object {
    fun of(raw: String?): Lang? = entries.firstOrNull { it.raw == raw }
  }
}

@Serializable
enum class DocKind(val raw: String) {
  @SerialName("invoice") INVOICE("invoice"),
  @SerialName("estimate") ESTIMATE("estimate"),
}

/** Picks the Spanish or the English wording: `val w = Words(lang); w("Enviar", "Send")`. */
class Words(val lang: Lang) {
  val es: Boolean get() = lang == Lang.ES
  operator fun invoke(es: String, en: String): String = if (lang == Lang.ES) es else en
}

object Greeting {
  /** "Buenos días", "Buenas tardes" or "Buenas noches" by the clock. */
  fun forHour(hour: Int, w: Words): String = when (hour) {
    in 5..11 -> w("Buenos días", "Good morning")
    in 12..18 -> w("Buenas tardes", "Good afternoon")
    else -> w("Buenas noches", "Good evening")
  }

  fun now(w: Words, name: String, hour: Int = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)): String {
    val g = forHour(hour, w)
    val first = name.trim().split(" ").firstOrNull().orEmpty()
    return if (first.isEmpty()) g else "$g, $first"
  }
}
