package com.loroai.app.voice

import com.loroai.app.data.ApiError
import com.loroai.app.data.LoroService
import com.loroai.app.data.SampleService
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * How Loro speaks, without a phone: sentence by sentence, all asked for at once, played in order,
 * kept so nothing is fetched twice, and the phone's own voice when the server's isn't there.
 */
class VoiceLinesTest {
  /** A server whose voice can be made to wait or to fail, piece by piece. */
  private class FakeVoice(base: LoroService = SampleService()) : LoroService by base {
    val asked = mutableListOf<String>()
    val waits = mutableMapOf<String, CompletableDeferred<Unit>>()
    var failure: (String) -> ApiError? = { null }

    override suspend fun speak(text: String): ByteArray {
      asked.add(text)
      waits[text]?.await()
      val error = failure(text)
      if (error != null) throw error
      return text.toByteArray(Charsets.UTF_8)
    }
  }

  /** What came out of the phone: Loro's clips and the phone's own voice, in order. */
  private class Sound {
    val played = mutableListOf<String>()
    val uttered = mutableListOf<String>()
    var playWorks = true
    var phoneHasVoice = true

    fun lines(server: LoroService, maxClips: Int = 48) = VoiceLines(
      server,
      play = { clip, piece ->
        if (playWorks) played.add(String(clip, Charsets.UTF_8) + "|" + piece)
        playWorks
      },
      utter = { text ->
        if (phoneHasVoice) uttered.add(text)
        phoneHasVoice
      },
      maxClips = maxClips,
    )
  }

  // Longer than one breath (170 characters), so it is cut in two.
  private val summary = "Listo. Una factura para María Fernanda Rodríguez: pintura interior de sala y comedor, \$450, y materiales, \$120. Total: \$570. Revisa los precios sugeridos antes de seguir, por favor."

  @Test
  fun everySentenceIsAskedForAtOnceAndPlayedInOrder() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    val lines = sound.lines(server)
    val pieces = lines.pieces(summary)
    assertEquals(2, pieces.size)
    // The server answers the second sentence first, and the first one late.
    for (p in pieces) server.waits[p] = CompletableDeferred()
    var said: Boolean? = null
    val job = launch { said = lines.say(pieces) }
    delay(10)
    assertEquals(pieces, server.asked)
    assertTrue(sound.played.isEmpty())
    server.waits.getValue(pieces[1]).complete(Unit)
    delay(10)
    assertTrue(sound.played.isEmpty())
    server.waits.getValue(pieces[0]).complete(Unit)
    job.join()
    assertEquals(pieces.map { "$it|$it" }, sound.played)
    assertTrue(sound.uttered.isEmpty())
    assertEquals(true, said)
  }

  @Test
  fun aLineIsNeverFetchedTwice() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    val lines = sound.lines(server)
    val pieces = lines.pieces(summary)
    assertTrue(lines.say(pieces))
    assertTrue(lines.say(pieces))
    assertEquals(pieces, server.asked)
    assertEquals(pieces + pieces, sound.played.map { it.substringAfter("|") })
    assertEquals(2, lines.kept)
  }

  @Test
  fun withNoServerVoiceThePhoneSaysItAll() = runTest {
    // The stand-in server has no cloud voice: 501 "voice_setup".
    val sound = Sound()
    val lines = sound.lines(SampleService())
    assertTrue(lines.say(lines.pieces(summary)))
    assertTrue(sound.played.isEmpty())
    assertEquals(listOf(summary), sound.uttered)
  }

  @Test
  fun whenAPieceFailsThePhoneSaysTheRest() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    val lines = sound.lines(server)
    val pieces = lines.pieces(summary)
    server.failure = { text -> if (text == pieces[1]) ApiError("voice_failed", 502) else null }
    assertTrue(lines.say(pieces))
    assertEquals(listOf(pieces[0]), sound.played.map { it.substringAfter("|") })
    assertEquals(listOf(pieces[1]), sound.uttered)
  }

  @Test
  fun whenOfflineThePhoneSaysItAll() = runTest {
    val server = FakeVoice()
    server.failure = { ApiError.offline() }
    val sound = Sound()
    val lines = sound.lines(server)
    assertTrue(lines.say(lines.pieces(summary)))
    assertTrue(sound.played.isEmpty())
    assertEquals(listOf(summary), sound.uttered)
  }

  @Test
  fun aClipThatWontPlayIsSaidByThePhone() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    sound.playWorks = false
    val lines = sound.lines(server)
    assertTrue(lines.say(lines.pieces(summary)))
    assertTrue(sound.played.isEmpty())
    assertEquals(listOf(summary), sound.uttered)
  }

  @Test
  fun heNeverPretendsHeSpoke() = runTest {
    // No server voice and no voice in the phone: the answer is "not said".
    val sound = Sound()
    sound.phoneHasVoice = false
    val lines = sound.lines(SampleService())
    assertFalse(lines.say(lines.pieces("Dale, ya te la armo.")))
    assertTrue(sound.played.isEmpty())
    assertTrue(sound.uttered.isEmpty())
  }

  @Test
  fun nothingToSayIsNothing() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    val lines = sound.lines(server)
    assertEquals(emptyList<String>(), lines.pieces("  "))
    assertTrue(lines.say(emptyList()))
    assertTrue(server.asked.isEmpty())
  }

  @Test
  fun aLineMadeReadyAheadPlaysWhole() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    val lines = sound.lines(server)
    val ack = summary
    // Cut up, it would be two requests; made ready ahead, it is one clip.
    assertEquals(2, VoicePieces.split(ack).size)
    assertFalse(lines.ready(ack))
    lines.prepare(this, listOf(ack, "", ack))
    delay(10)
    assertTrue(lines.ready(ack))
    assertEquals(listOf(ack), lines.pieces(ack))
    assertTrue(lines.say(lines.pieces(ack)))
    assertEquals(listOf(ack), server.asked)
    assertEquals(listOf("$ack|$ack"), sound.played)
    // Asking again for a line that is already here does nothing.
    lines.prepare(this, listOf(ack))
    delay(10)
    assertEquals(listOf(ack), server.asked)
  }

  @Test
  fun aLineStillOnItsWayIsWaitedForNotAskedAgain() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    val lines = sound.lines(server)
    val ack = "Dale, ya te la armo."
    server.waits[ack] = CompletableDeferred()
    lines.prepare(this, listOf(ack))
    delay(10)
    assertFalse(lines.ready(ack))
    val job = launch { lines.say(lines.pieces(ack)) }
    delay(10)
    assertEquals(listOf(ack), server.asked)
    server.waits.getValue(ack).complete(Unit)
    job.join()
    assertEquals(listOf(ack), server.asked)
    assertEquals(listOf("$ack|$ack"), sound.played)
  }

  @Test
  fun aLineThatFailedAheadIsAskedForAgainWhenNeeded() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    val lines = sound.lines(server)
    val ack = "Dale, ya te la armo."
    server.failure = { ApiError.offline() }
    lines.prepare(this, listOf(ack))
    delay(10)
    assertFalse(lines.ready(ack))
    server.failure = { null }
    assertTrue(lines.say(lines.pieces(ack)))
    assertEquals(listOf(ack, ack), server.asked)
    assertEquals(listOf("$ack|$ack"), sound.played)
  }

  @Test
  fun onlySoManyClipsAreKept() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    val lines = sound.lines(server, maxClips = 3)
    for (n in 1..5) assertTrue(lines.say(listOf("Línea número $n de cinco.")))
    assertEquals(3, lines.kept)
    assertFalse(lines.ready("Línea número 1 de cinco."))
    assertTrue(lines.ready("Línea número 5 de cinco."))
  }

  @Test
  fun lettingGoStopsWhatIsOnItsWay() = runTest {
    val server = FakeVoice()
    val sound = Sound()
    val lines = sound.lines(server)
    val ack = "Dale, ya te la armo."
    server.waits[ack] = CompletableDeferred()
    lines.prepare(this, listOf(ack))
    delay(10)
    lines.forget()
    delay(10)
    assertFalse(lines.ready(ack))
    // Needed after all: it is simply asked for again.
    server.waits.remove(ack)
    assertTrue(lines.say(lines.pieces(ack)))
    assertEquals(listOf(ack, ack), server.asked)
    assertEquals(listOf("$ack|$ack"), sound.played)
  }
}
