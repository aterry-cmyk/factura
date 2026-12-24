package com.loroai.app.voice

import com.loroai.app.data.ApiError
import com.loroai.app.data.LoroService
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlin.coroutines.coroutineContext

/**
 * The order of things when Loro speaks, with no phone in it: every sentence is asked for at once,
 * they are played in order, a clip is kept so the same line is never fetched twice, and when the
 * server's voice can't be had (or a clip won't play) the phone's own voice says the rest.
 * The engine gives it the two ways of making sound ([play] a clip, [utter] with the phone's voice).
 *
 * Use it from one thread (the engine uses the main one).
 */
class VoiceLines(
  private val service: LoroService,
  /** Plays one clip of Loro's voice to its end. False when it never started. */
  private val play: suspend (clip: ByteArray, piece: String) -> Boolean,
  /** The phone's own voice says the text. False when it has none. */
  private val utter: suspend (text: String) -> Boolean,
  /** How many clips are kept. */
  private val maxClips: Int = 48,
) {
  private val clips = LinkedHashMap<String, ByteArray>()
  private val inFlight = HashMap<String, Deferred<ByteArray?>>()

  /** True when this exact line is already here as a clip. */
  fun ready(text: String): Boolean = clips.containsKey(text)

  /** How many clips are kept right now. */
  val kept: Int get() = clips.size

  /** What will be said, piece by piece: a line that is already here whole is one piece. */
  fun pieces(text: String): List<String> = if (ready(text)) listOf(text) else VoicePieces.split(text)

  /**
   * Says the pieces in order and returns when the last one has ended. True when all of it was
   * said, by Loro's voice or the phone's; false when there was no voice at all for some of it.
   */
  suspend fun say(pieces: List<String>): Boolean = coroutineScope {
    // Every sentence is asked for at once; they are played in order.
    val fetches: List<Deferred<ByteArray?>> = pieces.map { piece ->
      async { clips[piece] ?: ahead(piece) ?: fetch(piece) }
    }
    var said = true
    try {
      for (i in pieces.indices) {
        val data = fetches[i].await()
        var played = false
        if (data != null && data.isNotEmpty()) {
          keep(pieces[i], data)
          played = play(data, pieces[i])
        }
        if (!played) {
          // The server's voice isn't there (or wouldn't play): the phone says the rest.
          said = utter(pieces.subList(i, pieces.size).joinToString(" "))
          break
        }
      }
    } finally {
      for (f in fetches) f.cancel()
    }
    said
  }

  /** Gets lines Loro is about to need ready ahead of time, so they play the instant they're wanted. */
  fun prepare(scope: CoroutineScope, lines: List<String>) {
    for (line in lines) {
      if (line.isBlank() || clips.containsKey(line) || inFlight.containsKey(line)) continue
      val ahead: Deferred<ByteArray?> = scope.async(start = CoroutineStart.LAZY) {
        try {
          val data = fetch(line)
          if (data != null && data.isNotEmpty()) keep(line, data)
          data
        } finally {
          inFlight.remove(line)
        }
      }
      inFlight[line] = ahead
      ahead.start()
    }
  }

  /** Lets go of requests still on their way (the clips already here are kept). */
  fun forget() {
    val waiting = inFlight.values.toList()
    inFlight.clear()
    for (w in waiting) w.cancel()
  }

  /** A piece that `prepare` is already fetching: wait for that request instead of making another. */
  private suspend fun ahead(piece: String): ByteArray? {
    val waiting = inFlight[piece] ?: return null
    return try {
      waiting.await()
    } catch (_: CancellationException) {
      // That request was let go of. If it is this one that was stopped, stop; otherwise ask again.
      coroutineContext.ensureActive()
      null
    }
  }

  /** One piece in Loro's voice from the server, or null when it can't be had. */
  private suspend fun fetch(piece: String): ByteArray? = try {
    service.speak(piece)
  } catch (_: ApiError) {
    null
  }

  private fun keep(text: String, data: ByteArray) {
    clips[text] = data
    while (clips.size > maxClips) {
      val oldest = clips.keys.firstOrNull() ?: break
      clips.remove(oldest)
    }
  }
}
