package com.loroai.app.voice

import kotlin.math.PI
import kotlin.math.min
import kotlin.math.sin

/**
 * Two soft notes that say "I'm listening" (rising) and "got it" (falling), so opening the
 * microphone is something you hear as well as see. Made here from sines; no sound file ships.
 * The same notes as the iPhone app (Earcon.swift). Plain Kotlin: the engine plays [samples]
 * through an AudioTrack; [tone] is the same sound as a WAV file.
 */
object Earcon {
  /** Samples a second. */
  const val RATE = 44_100
  /** How long each of the two notes lasts, in seconds. */
  const val NOTE_SECONDS = 0.085

  /** The two notes as 16-bit mono samples at [RATE]. */
  fun samples(rising: Boolean): ShortArray {
    val rate = RATE.toDouble()
    val notes = if (rising) doubleArrayOf(660.0, 880.0) else doubleArrayOf(880.0, 660.0)
    val n = (rate * NOTE_SECONDS).toInt()
    val out = ShortArray(n * notes.size)
    var at = 0
    for (hz in notes) {
      for (i in 0 until n) {
        val t = i / rate
        // A quick fade in and out, so each note is a soft tap and never a click.
        val edge = min(1.0, min(i / (rate * 0.012), (n - i) / (rate * 0.03)))
        out[at++] = (sin(2 * PI * hz * t) * edge * 0.32 * Short.MAX_VALUE).toInt().toShort()
      }
    }
    return out
  }

  /** How long the sound lasts, in milliseconds. */
  fun millis(): Long = (NOTE_SECONDS * 2 * 1000).toLong()

  /** The same two notes as a tiny WAV file (16-bit mono PCM). */
  fun tone(rising: Boolean): ByteArray {
    val pcm = samples(rising)
    val bytes = pcm.size * 2
    val out = ByteArray(44 + bytes)
    var at = 0
    fun text(s: String) {
      for (c in s) out[at++] = c.code.toByte()
    }
    fun int32(v: Int) {
      out[at++] = (v and 0xFF).toByte()
      out[at++] = ((v shr 8) and 0xFF).toByte()
      out[at++] = ((v shr 16) and 0xFF).toByte()
      out[at++] = ((v shr 24) and 0xFF).toByte()
    }
    fun int16(v: Int) {
      out[at++] = (v and 0xFF).toByte()
      out[at++] = ((v shr 8) and 0xFF).toByte()
    }
    text("RIFF"); int32(36 + bytes); text("WAVE")
    // PCM, one channel, 16 bits.
    text("fmt "); int32(16); int16(1); int16(1)
    int32(RATE); int32(RATE * 2); int16(2); int16(16)
    text("data"); int32(bytes)
    for (s in pcm) int16(s.toInt())
    return out
  }
}
