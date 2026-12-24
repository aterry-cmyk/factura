package com.loroai.app.voice

import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.Words
import com.loroai.app.kit.LoroMood
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

// What the voice screen draws, and the words on it. Plain Kotlin, so every state can be checked
// without a phone. The same states and wording as the iPhone app (VoiceView.swift).

/** Where the conversation is right now. */
sealed class VoicePhase {
  /** Open, nothing happening yet. */
  data object Idle : VoicePhase()
  /** The microphone is opening (shown the instant the button is touched). */
  data object Starting : VoicePhase()
  /** Listening, quiet so far. */
  data object Listening : VoicePhase()
  /** Words are arriving. */
  data object Hearing : VoicePhase()
  /** Turning what was said into words. */
  data object Transcribing : VoicePhase()
  /** Loro is working out the answer. */
  data object Thinking : VoicePhase()
  /** Loro's voice is playing. */
  data object Speaking : VoicePhase()
  /** He was cut off; the microphone is opening again. */
  data object Interrupted : VoicePhase()
  data class Error(val message: String) : VoicePhase()
  /** Done: the invoice is ready. */
  data object Done : VoicePhase()

  /** How Loro looks in this phase. (While speaking, the screen uses the live level instead of 0.6.) */
  val mood: LoroMood
    get() = when (this) {
      is Idle -> LoroMood.Idle
      is Starting, is Listening, is Hearing, is Interrupted -> LoroMood.Listening
      is Transcribing, is Thinking -> LoroMood.Thinking
      is Speaking -> LoroMood.Talking(0.6)
      is Error -> LoroMood.Sorry
      is Done -> LoroMood.Celebrating
    }

  val micOpen: Boolean get() = this is Starting || this is Listening || this is Hearing || this is Interrupted
  val busy: Boolean get() = this is Transcribing || this is Thinking
}

data class VoiceState(
  val phase: VoicePhase = VoicePhase.Idle,
  val lang: Lang = Lang.ES,
  /** What he has said so far, as it arrives. */
  val heard: String = "",
  /** Loro's last line. */
  val reply: String = "",
  /** How loud the voice in the air is right now, 0 to 1: his while listening, Loro's while speaking. */
  val level: Double = 0.0,
  val kind: DocKind? = null,
) {
  /** Loro's mood on the screen: while he speaks, his beak follows `level`. */
  val mood: LoroMood get() = if (phase is VoicePhase.Speaking) LoroMood.Talking(level) else phase.mood
}

/** What the person can do on the voice screen. */
class VoiceActions(
  /** Tap Loro or the microphone: cut him off if he's talking, and listen. */
  val talk: () -> Unit = {},
  /** "Listo": the turn ends now with what was heard. */
  val done: () -> Unit = {},
  /** Type instead. */
  val keyboard: () -> Unit = {},
  /** Leave (the X, "start over" and the system's back button). */
  val close: () -> Unit = {},
)

/** Which words sit under Loro. */
sealed class VoiceShown {
  /** Loro's last line. */
  data class Reply(val text: String) : VoiceShown()
  /** What the person has said; `quiet` while Loro is working on it. */
  data class Heard(val text: String, val quiet: Boolean) : VoiceShown()
  /** The hint for what to say. */
  data object Prompt : VoiceShown()
  data object None : VoiceShown()
}

/** Every word on the voice screen. */
object VoiceWording {
  /** The line under Loro that says whose turn it is. */
  fun status(state: VoiceState, w: Words): String = when (val p = state.phase) {
    is VoicePhase.Idle ->
      if (state.heard.isEmpty()) w("Toca a Loro para hablar", "Tap Loro to talk") else w("Toca a Loro para seguir hablando", "Tap Loro to keep talking")
    is VoicePhase.Starting -> w("Te escucho…", "Listening…")
    is VoicePhase.Listening, is VoicePhase.Hearing -> w("Te escucho", "I'm listening")
    is VoicePhase.Transcribing -> w("Escribiendo lo que dijiste…", "Writing down what you said…")
    is VoicePhase.Thinking -> w("Armando tu factura…", "Putting it together…")
    is VoicePhase.Speaking -> w("Toca a Loro para interrumpir", "Tap Loro to cut in")
    is VoicePhase.Interrupted -> w("Dime", "Go ahead")
    is VoicePhase.Error -> p.message
    is VoicePhase.Done -> w("¡Listo!", "Done!")
  }

  /** What a tap on Loro does, for someone who can't see him. */
  fun loroLabel(phase: VoicePhase, w: Words): String = when {
    phase.micOpen -> w("Terminé", "Done")
    phase is VoicePhase.Speaking -> w("Interrumpir y hablar", "Cut in and talk")
    else -> w("Hablar", "Talk")
  }

  /** The big round button: a tick while the microphone is open, a microphone otherwise. */
  fun micLabel(phase: VoicePhase, w: Words): String = if (phase.micOpen) w("Listo", "Done") else w("Hablar", "Talk")

  fun prompt(w: Words): String = w("Dime el trabajo como se lo dirías a tu cliente", "Say the job the way you'd tell your client")
  fun close(w: Words): String = w("Cerrar", "Close")
  fun type(w: Words): String = w("Escribir", "Type")
  fun startOver(w: Words): String = w("Empezar de nuevo", "Start over")

  /** The three choices at the top: let Loro decide, an invoice, an estimate. */
  fun kind(kind: DocKind?, w: Words): String = when (kind) {
    null -> w("Loro decide", "Loro decides")
    DocKind.INVOICE -> w("Factura", "Invoice")
    DocKind.ESTIMATE -> w("Estimado", "Estimate")
  }

  /** His words, then Loro's: which of them is on screen right now. */
  fun shown(state: VoiceState): VoiceShown {
    val p = state.phase
    return if (state.reply.isNotEmpty() && (p is VoicePhase.Speaking || p is VoicePhase.Idle || p is VoicePhase.Done)) {
      VoiceShown.Reply(state.reply)
    } else if (state.heard.isNotEmpty()) {
      VoiceShown.Heard(state.heard, quiet = p.busy)
    } else if (p.micOpen || p is VoicePhase.Idle) {
      VoiceShown.Prompt
    } else {
      VoiceShown.None
    }
  }
}

/** The arithmetic behind the rings, the bars and the dots, and how big Loro is. */
object VoiceShapes {
  const val BARS = 23

  /**
   * How wide Loro's stage is, in dp: what's left after the words and the buttons, within limits,
   * so nothing is pushed off a small phone.
   */
  fun stageSide(height: Double, width: Double, margin: Double): Double =
    max(120.0, min(max(height * 0.36, 150.0), min(280.0, width - margin * 2)))

  /** How strongly the rings show, 0 to 1. Nothing when nobody is talking. */
  fun ringBase(active: Boolean, level: Double): Double = if (active) 0.5 + 0.5 * level.coerceIn(0.0, 1.0) else 0.0

  /** Where ring `i` of three is in its swell, 0 to 1, at `t` seconds. */
  fun ringPhase(t: Double, i: Int): Double {
    val x = (t / 2.4 + i / 3.0) % 1.0
    return if (x < 0) x + 1.0 else x
  }

  fun ringAlpha(active: Boolean, base: Double, phase: Double): Double = if (active) ((0.22 - 0.2 * phase) * base).coerceIn(0.0, 1.0) else 0.0

  /** The ring's size as a share of the stage. */
  fun ringScale(base: Double, phase: Double): Double = 0.72 + 0.36 * phase + 0.08 * base

  /** The height of bar `i`, 4 to 32: taller in the middle, each bar on its own rhythm. */
  fun barHeight(i: Int, t: Double, level: Double): Double {
    val x = i.toDouble() / (BARS - 1)
    val shape = sin(x * PI)
    val wobble = (sin(t * 9 + i * 1.7) + sin(t * 5.3 + i * 0.9)) / 4 + 0.5
    val h = 4 + 28 * shape * (0.12 + level.coerceIn(0.0, 1.0) * wobble)
    return max(4.0, h)
  }

  /** How far along its pulse thinking dot `i` of three is, 0 to 1. */
  fun dotPulse(i: Int, t: Double): Double = (sin(t * 5 - i * 0.9) + 1) / 2
}
