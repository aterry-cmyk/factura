package com.loroai.app.voice

import com.loroai.app.data.Lang
import com.loroai.app.data.Words
import java.util.Locale
import kotlin.math.sin

// The parts of the voice engine that are plain arithmetic and wording, kept out of it so they can
// be checked without a phone: how loud, which language, what an error means, what to say about it.

/** Why the microphone could not be opened, or why a turn ended badly. */
enum class ListenProblem {
  None,
  /** The person said no to the microphone. */
  NoPermission,
  /** This phone has no speech recognition (no Google speech services, or it is switched off). */
  NoRecognizer,
  /** The recognizer needed the internet and could not reach it. */
  Network,
  /** The recognizer doesn't have this language. */
  Language,
  /** Anything else: it could not be opened, or it broke. */
  Failed,
}

/** What one of the recognizer's error codes means for the turn. */
enum class ListenEnd {
  /** Nobody spoke, or nothing could be made out: the turn ends with what was heard so far. */
  Quiet,
  /** The recognizer was still busy with the last turn: worth one more try. */
  Busy,
  Permission,
  Network,
  Language,
  Failed,
}

/**
 * `android.speech.SpeechRecognizer`'s error codes, written out here so this file needs no Android
 * (the numbers are part of Android's public API and never change).
 */
object ListenErrors {
  const val NETWORK_TIMEOUT = 1
  const val NETWORK = 2
  const val AUDIO = 3
  const val SERVER = 4
  const val CLIENT = 5
  const val SPEECH_TIMEOUT = 6
  const val NO_MATCH = 7
  const val RECOGNIZER_BUSY = 8
  const val INSUFFICIENT_PERMISSIONS = 9
  const val TOO_MANY_REQUESTS = 10
  const val SERVER_DISCONNECTED = 11
  const val LANGUAGE_NOT_SUPPORTED = 12
  const val LANGUAGE_UNAVAILABLE = 13

  fun kind(code: Int): ListenEnd = when (code) {
    SPEECH_TIMEOUT, NO_MATCH -> ListenEnd.Quiet
    CLIENT, RECOGNIZER_BUSY, SERVER_DISCONNECTED -> ListenEnd.Busy
    INSUFFICIENT_PERMISSIONS -> ListenEnd.Permission
    NETWORK_TIMEOUT, NETWORK -> ListenEnd.Network
    LANGUAGE_NOT_SUPPORTED, LANGUAGE_UNAVAILABLE -> ListenEnd.Language
    else -> ListenEnd.Failed
  }

  fun problem(code: Int): ListenProblem = when (kind(code)) {
    ListenEnd.Quiet -> ListenProblem.None
    ListenEnd.Permission -> ListenProblem.NoPermission
    ListenEnd.Network -> ListenProblem.Network
    ListenEnd.Language -> ListenProblem.Language
    ListenEnd.Busy, ListenEnd.Failed -> ListenProblem.Failed
  }
}

/** How loud the voice in the air is, 0 to 1. */
object VoiceLevels {
  /** Android's recognizer reports the microphone in decibels, roughly −2 (quiet) to 10 (loud). */
  const val RMS_QUIET_DB = -2.0
  const val RMS_LOUD_DB = 10.0

  /** 0 to 1 from what `onRmsChanged` reports. */
  fun fromRmsDb(db: Float): Double {
    if (db.isNaN()) return 0.0
    return ((db - RMS_QUIET_DB) / (RMS_LOUD_DB - RMS_QUIET_DB)).coerceIn(0.0, 1.0)
  }

  /** Rise fast, fall slowly, so the picture follows speech instead of flickering. */
  fun follow(level: Double, loud: Double): Double =
    if (loud > level) level + (loud - level) * 0.6 else level + (loud - level) * 0.18

  /** Halfway to the target each step: how the level follows Loro's own voice. */
  fun towards(level: Double, target: Double): Double = level + (target - level) * 0.5

  /**
   * A gentle level for Loro's own voice at `t` seconds into a clip: it moves at the pace of
   * syllables and stays between a murmur and full voice. (Android can't measure a clip while it
   * plays without extra machinery, so his beak follows this instead.)
   */
  fun spoken(t: Double): Double {
    val wave = 0.52 + 0.2 * sin(t * 8.3) + 0.14 * sin(t * 5.1 + 0.7) + 0.08 * sin(t * 13.7 + 1.9)
    return wave.coerceIn(0.15, 0.95)
  }

  /**
   * The longest a spoken piece can take before it is considered over, in milliseconds
   * (the web app's rule: 4 seconds plus 110 ms a character).
   */
  fun spokenLimitMs(chars: Int): Long = 4000L + 110L * maxOf(chars, 0)
}

/** Which language the phone listens and speaks in. */
object VoiceLocales {
  /** What the recognizer is asked for: US Spanish or US English. */
  fun recognizerTag(lang: Lang): String = if (lang == Lang.ES) "es-US" else "en-US"

  /** The phone's own voices to try, best first, when the server's voice isn't there. */
  fun speech(lang: Lang): List<Locale> =
    if (lang == Lang.ES) {
      listOf(Locale.forLanguageTag("es-US"), Locale.forLanguageTag("es-MX"), Locale.forLanguageTag("es"))
    } else {
      listOf(Locale.forLanguageTag("en-US"), Locale.forLanguageTag("en"))
    }

  /** True when `TextToSpeech.setLanguage` took the language (it answers below zero when it can't). */
  fun usable(result: Int): Boolean = result >= 0
}

object VoiceText {
  /**
   * The words so far: the part the recognizer is sure of, then the part it is still working out.
   */
  fun live(stable: String?, unstable: String?): String {
    val a = stable.orEmpty().trim()
    val b = unstable.orEmpty().trim()
    return when {
      a.isEmpty() -> b
      b.isEmpty() -> a
      else -> "$a $b"
    }
  }

  /** What the turn ends with: the recognizer's final words, or what was heard live when it gave none. */
  fun ending(result: String?, heard: String): String {
    val r = result.orEmpty().trim()
    return if (r.isEmpty()) heard.trim() else r
  }
}

/** What to tell the person when Loro can't listen. */
object ListenWording {
  fun cantListen(problem: ListenProblem, w: Words): String = when (problem) {
    ListenProblem.NoPermission -> w(
      "Loro necesita permiso para usar el micrófono. Dáselo en Ajustes del teléfono.",
      "Loro needs permission to use the microphone. Allow it in the phone's Settings.",
    )
    ListenProblem.NoRecognizer -> w(
      "Este teléfono no tiene el reconocimiento de voz activado. Escribe el trabajo con el teclado.",
      "Speech recognition isn't turned on in this phone. Type the job with the keyboard.",
    )
    ListenProblem.Network -> w(
      "No hay conexión. Revisa tu internet e intenta otra vez.",
      "No connection. Check your internet and try again.",
    )
    ListenProblem.Language -> w(
      "Este teléfono no tiene el reconocimiento de voz en español. Escribe el trabajo con el teclado.",
      "This phone doesn't have speech recognition in English. Type the job with the keyboard.",
    )
    ListenProblem.None, ListenProblem.Failed -> w(
      "No pude abrir el micrófono. Intenta otra vez.",
      "I couldn't open the microphone. Try again.",
    )
  }
}
