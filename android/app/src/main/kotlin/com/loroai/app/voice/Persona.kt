package com.loroai.app.voice

import com.loroai.app.data.Lang
import com.loroai.app.data.Settings
import kotlin.math.abs
import kotlin.random.Random

// How Loro words what he says out loud. The facts never change here (amounts, names, the items):
// only his openers, so he sounds like a friend from the owner's own country instead of reading the
// same stiff line every time. The same table is in the iPhone app (Persona.swift) and the web app
// (lib/persona.ts); keep them equal.

data class Persona(
  val lang: Lang,
  /** The owner's country code ("PE"). */
  val country: String,
  /** True when Loro speaks the way people do in that country. */
  val local: Boolean,
) {
  /**
   * From the saved settings, by the server's rule (`speaksLocal` in lib/voice.ts): he chose a
   * "your country's accent" voice, or chose none and is from somewhere other than the US.
   */
  constructor(settings: Settings) : this(settings.lang, settings.country, speaksLocal(settings))

  /** What friends call each other in his country, or "" when Loro keeps it neutral. */
  val friend: String get() = if (lang == Lang.ES && local) friends[country] ?: "" else ""

  /** The ways he can say each thing; one is picked each time so he doesn't repeat himself. */
  val acks: List<String>
    get() {
      if (lang == Lang.EN) return listOf("Got it, putting it together.", "On it, give me a second.", "You got it, one moment.")
      val f = friend
      if (f.isEmpty()) return listOf("Dale, ya te la armo.", "Listo, dame un segundito.", "Va, ahorita te la tengo.")
      return listOf(onIt[country] ?: "Dale, $f, ya te la armo.", "Listo, $f, dame un segundito.", "Va, $f, ahorita te la tengo.")
    }

  val readies: List<String>
    get() {
      if (lang == Lang.EN) return listOf("Done!", "All set.", "Here you go.")
      val f = friend
      return if (f.isEmpty()) listOf("¡Listo!", "Ya quedó.", "Aquí está.") else listOf("¡Listo, $f!", "Ya quedó, $f.", "Aquí está, $f.")
    }

  val gos: List<String>
    get() {
      if (lang == Lang.EN) return listOf("Okay.", "Got it.")
      val f = friend
      return if (f.isEmpty()) listOf("Va.", "Bien.") else listOf("Va, $f.", "Bien, $f.")
    }

  private fun choose(list: List<String>, n: Int): String = list[abs(n % list.size)]

  /** What he says the moment the owner stops talking, while the invoice is being worked out. */
  fun ack(pick: Int = Random.nextInt(3)): String = choose(acks, pick)

  /**
   * One of Loro's standard lines in his own manner: the stiff opener ("Listo.", "Bien.", "No te
   * escuché.") becomes the way he'd say it. Everything after the opener is left exactly as it was.
   * A line already in his manner, or not one of his standard ones, comes back unchanged.
   */
  fun flavor(line: String, pick: Int = Random.nextInt(6)): String {
    val f = friend
    // Neutral Spanish and English keep the standard wording as it is.
    if (f.isEmpty()) return line
    val swaps = listOf(
      "Listo. " to choose(readies, pick) + " ",
      "Bien. " to choose(gos, pick) + " ",
      "No te escuché. " to "No te escuché, $f. ",
      "Necesito un poco más. " to "Necesito un poco más, $f. ",
      "No te entendí. " to "No te entendí, $f. ",
      "No escuché un trabajo. " to "No escuché un trabajo, $f. ",
    )
    for ((stiff, his) in swaps) {
      if (line.startsWith(stiff)) return his + line.substring(stiff.length)
    }
    return line
  }

  companion object {
    /** What friends call each other there. */
    val friends: Map<String, String> = mapOf(
      "MX" to "compa", "PR" to "mi pana", "DO" to "manito", "CU" to "asere", "GT" to "mano",
      "SV" to "maje", "HN" to "maje", "NI" to "maje", "CO" to "parce", "VE" to "mi pana",
      "EC" to "pana", "PE" to "causa", "AR" to "che",
    )

    /** The first thing he says when he has the job, where a country has its own way of saying "on it". */
    val onIt: Map<String, String> = mapOf(
      "MX" to "Órale, compa, ya te la armo.",
      "PE" to "Ya, causa, ahorita te la armo.",
      "CO" to "De una, parce, ya te la armo.",
      "AR" to "Dale, che, ya te la armo.",
      "CU" to "Dale, asere, ya te la armo.",
      "DO" to "Tranquilo, manito, ya te la armo.",
    )

    /** The server's rule for whether Loro talks the way people do in the owner's country. */
    fun speaksLocal(settings: Settings): Boolean {
      val known = friends.containsKey(settings.country)
      val picked = settings.voiceName
      return if (settings.lang != Lang.ES) {
        false
      } else if (picked.startsWith("openai:") && !picked.endsWith(":en")) {
        known && picked.endsWith(":local")
      } else {
        known
      }
    }
  }
}
