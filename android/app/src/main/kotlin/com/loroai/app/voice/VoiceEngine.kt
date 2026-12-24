package com.loroai.app.voice

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.media.MediaDataSource
import android.media.MediaPlayer
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

// The microphone, the phone's own speech recognition, and Loro's voice.
//
// Listening uses Android's recognizer on the phone: the words appear while the person is still
// talking and nothing is uploaded by the app first. Speaking asks the server for Loro's voice one
// sentence at a time, all at once, and plays them in order: he starts on the first sentence while
// the rest is still coming. If the server's voice isn't available the phone's own voice speaks
// instead. The iPhone app's engine (native/Sources/LoroVoice/VoiceEngine.swift) has the same shape.
//
// Everything here runs on the main thread. Every call into the recognizer, the players or the
// phone's voice is wrapped: a phone without speech services gets a `false` and a reason
// (`problem`), never a crash.

class VoiceEngine(context: Context, private val service: LoroService, var lang: Lang) {
  enum class Permission { Unknown, Granted, Denied }

  /** The microphone is open. */
  var listening by mutableStateOf(false)
    private set

  /** Loro's voice is playing. */
  var speaking by mutableStateOf(false)
    private set

  /** How loud the voice in the air is, 0 to 1: the person's while listening, Loro's while speaking. */
  var level by mutableStateOf(0.0)
    private set

  /** The words so far, as they arrive. */
  var heard by mutableStateOf("")
    private set

  var permission by mutableStateOf(Permission.Unknown)
    private set

  /**
   * The person has stopped (or tapped Done) and the recognizer is settling the last words:
   * `listening` is still true, the turn ends in a moment. (Android only; the iPhone has no such wait.)
   */
  var finishing by mutableStateOf(false)
    private set

  /** Why `listen()` answered false, or why the last turn ended badly. `None` when all is well. */
  var problem by mutableStateOf(ListenProblem.None)
    private set

  /**
   * True when the last line could not be said out loud at all: the server's voice wasn't there
   * and this phone has no voice of its own for the language. The words are still on the screen.
   */
  var couldNotSpeak by mutableStateOf(false)
    private set

  /** Called once per turn when the person stops talking (or taps Done) with everything heard; "" = nothing. */
  var onTurnEnd: ((String) -> Unit)? = null

  /** Asks the person for the microphone when it hasn't been allowed yet (see `rememberMicPermissionAsker`). */
  var askMicPermission: (suspend () -> Boolean)? = null

  /** The two-note sound when the microphone opens and closes. */
  var cues = true

  /** After the last word, how long before the turn is over (a hint: Android's recognizer decides). */
  var pauseAfterWords = 1.6

  /** How long to wait for a first word before giving the turn up. */
  var waitForFirstWord = 9.0

  private val app: Context = context.applicationContext ?: context
  private val main = Handler(Looper.getMainLooper())
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

  // Listening
  private var recognizer: SpeechRecognizer? = null
  /** Which turn the recognizer's calls belong to; calls from an older turn are ignored. */
  private var turn = 0
  /** Waiting for the recognizer to say the microphone is open. */
  private var opening: CompletableDeferred<Int>? = null
  private var quiet: Job? = null

  // Speaking
  private var speakJob: Job? = null
  private var player: MediaPlayer? = null
  /** What is said in which order, and the clips already fetched. */
  private val script = VoiceLines(
    service,
    play = { clip, piece -> play(clip, piece.length) },
    utter = { text -> utter(text) },
    maxClips = MAX_CLIPS,
  )
  private var phoneVoice: TextToSpeech? = null
  private var phoneVoiceReady: CompletableDeferred<Boolean>? = null
  private var uttering: CancellableContinuation<Boolean>? = null
  private var utteringId: String? = null
  private var utterances = 0
  private var focus: AudioFocusRequest? = null
  private val focusListener = AudioManager.OnAudioFocusChangeListener { }
  private var cueTrack: AudioTrack? = null

  // MARK: Listening

  /**
   * Opens the microphone. Returns false when it can't (no permission, no recognizer, it wouldn't
   * start); `permission` and `problem` say why. Returns once the microphone really is open.
   */
  suspend fun listen(): Boolean = withContext(Dispatchers.Main.immediate) {
    interrupt()
    dropTurn()
    problem = ListenProblem.None
    if (!allowed()) {
      permission = Permission.Denied
      problem = ListenProblem.NoPermission
      return@withContext false
    }
    permission = Permission.Granted
    heard = ""
    if (!recognizerHere()) {
      problem = ListenProblem.NoRecognizer
      return@withContext false
    }
    cue(rising = true)
    var opened = open()
    if (opened > 0 && ListenErrors.kind(opened) == ListenEnd.Busy) {
      // The recognizer was still letting go of the last turn: once more, after a breath.
      delay(RETRY_MS)
      opened = open()
    }
    if (opened == OPENED) return@withContext true
    if (opened != CANCELLED) {
      val why = if (opened > 0) ListenErrors.problem(opened) else ListenProblem.Failed
      problem = if (why == ListenProblem.None) ListenProblem.Failed else why
      if (why == ListenProblem.NoPermission) permission = Permission.Denied
    }
    false
  }

  /**
   * The person tapped Done: the turn ends with what was heard. The recognizer gets a moment to
   * settle the last words (`finishing`); a second tap ends it at once.
   */
  fun done() {
    if (!listening) return
    if (finishing) finish(null) else wrapUp()
  }

  /** Stops listening and throws the turn away. */
  fun cancel() {
    dropTurn()
    level = 0.0
  }

  /** True when the microphone is already allowed. */
  fun micAllowed(): Boolean = try {
    ContextCompat.checkSelfPermission(app, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
  } catch (_: Throwable) {
    false
  }

  private suspend fun allowed(): Boolean {
    if (micAllowed()) return true
    val ask = askMicPermission ?: return false
    return try {
      ask() && micAllowed()
    } catch (e: CancellationException) {
      throw e
    } catch (_: Throwable) {
      false
    }
  }

  private fun recognizerHere(): Boolean = try {
    SpeechRecognizer.isRecognitionAvailable(app)
  } catch (_: Throwable) {
    false
  }

  /** Starts one turn and waits until the microphone is open. `OPENED`, or why not. */
  private suspend fun open(): Int {
    val id = ++turn
    val gate = CompletableDeferred<Int>()
    opening = gate
    try {
      val r = SpeechRecognizer.createSpeechRecognizer(app)
      recognizer = r
      r.setRecognitionListener(TurnListener(id))
      r.startListening(recognizerIntent())
    } catch (_: Throwable) {
      if (opening === gate) opening = null
      closeRecognizer()
      return FAILED
    }
    var result = FAILED
    try {
      result = withTimeoutOrNull(READY_WAIT_MS) { gate.await() } ?: TIMED_OUT
    } finally {
      if (opening === gate) opening = null
      if (result != OPENED && turn == id && !listening) closeRecognizer()
    }
    return result
  }

  private fun recognizerIntent(): Intent {
    val silence = (pauseAfterWords * 1000).toLong()
    return Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE, VoiceLocales.recognizerTag(lang))
      .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, app.packageName)
      // A hint only: many recognizers keep their own idea of when someone has finished.
      .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, silence)
      .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, silence)
  }

  /** The recognizer's calls for one turn. They arrive on the main thread. */
  private inner class TurnListener(private val id: Int) : RecognitionListener {
    override fun onReadyForSpeech(params: Bundle?) = ready(id)

    override fun onBeginningOfSpeech() {
      ready(id)
      spoke(id)
    }

    override fun onRmsChanged(rmsdB: Float) = loud(id, rmsdB)

    override fun onBufferReceived(buffer: ByteArray?) {}

    override fun onEndOfSpeech() = stopped(id)

    override fun onError(error: Int) = failed(id, error)

    override fun onResults(results: Bundle?) = result(id, words(results))

    override fun onPartialResults(partialResults: Bundle?) = partial(id, words(partialResults))

    override fun onEvent(eventType: Int, params: Bundle?) {}
  }

  private fun words(bundle: Bundle?): String {
    if (bundle == null) return ""
    return try {
      val stable = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
      // Google's recognizer sends the words it is still working out separately.
      val unstable = bundle.getStringArrayList(UNSTABLE_TEXT)?.firstOrNull()
      VoiceText.live(stable, unstable)
    } catch (_: Throwable) {
      ""
    }
  }

  /** The microphone is open. */
  private fun ready(id: Int) {
    if (id != turn) return
    val gate = opening ?: return
    opening = null
    listening = true
    finishing = false
    arm(waitForFirstWord)
    gate.complete(OPENED)
  }

  /** The person started talking: the recognizer decides when they have finished. */
  private fun spoke(id: Int) {
    if (id != turn || !listening || finishing) return
    arm(SPOKE_WAIT_SECONDS)
  }

  private fun loud(id: Int, db: Float) {
    if (id != turn) return
    if (opening != null) ready(id)
    if (!listening || finishing) return
    level = VoiceLevels.follow(level, VoiceLevels.fromRmsDb(db))
  }

  private fun partial(id: Int, text: String) {
    if (id != turn) return
    if (opening != null) ready(id)
    if (!listening) return
    if (text.isNotBlank() && text != heard) {
      heard = text
      if (!finishing) arm(MAX_TURN_SECONDS)
    }
  }

  /** The recognizer heard the end of the sentence; its final words follow. */
  private fun stopped(id: Int) {
    if (id != turn || !listening) return
    level = 0.0
    if (!finishing) {
      finishing = true
      arm(RESULTS_WAIT_SECONDS)
    }
  }

  private fun result(id: Int, text: String) {
    if (id != turn) return
    if (opening != null) ready(id)
    if (!listening) return
    finish(text)
  }

  private fun failed(id: Int, code: Int) {
    if (id != turn) return
    val gate = opening
    if (gate != null) {
      // It never opened: `listen()` answers false with the reason.
      opening = null
      gate.complete(if (code > 0) code else FAILED)
      return
    }
    if (!listening) return
    // Silence or nothing made out ends the turn with what was heard, as the iPhone's silence rule
    // does. Anything else ends it too (with what was heard), and leaves the reason in `problem`;
    // an error while the microphone is already being closed is just the recognizer letting go.
    if (!finishing && ListenErrors.kind(code) != ListenEnd.Quiet) problem = ListenErrors.problem(code)
    finish(null)
  }

  /**
   * After `seconds` with nothing new from the recognizer the turn is wrapped up: first the
   * recognizer is asked for its final words, and if those don't come either, the turn ends with
   * what was heard.
   */
  private fun arm(seconds: Double) {
    quiet?.cancel()
    quiet = scope.launch {
      delay((seconds * 1000).toLong())
      quiet = null
      if (finishing) finish(null) else wrapUp()
    }
  }

  /** Closes the microphone and gives the recognizer a moment to hand over its final words. */
  private fun wrapUp() {
    if (!listening) return
    val r = recognizer
    if (r == null) {
      finish(null)
      return
    }
    finishing = true
    level = 0.0
    try {
      r.stopListening()
    } catch (_: Throwable) {
      finish(null)
      return
    }
    arm(if (heard.isBlank()) DONE_WAIT_NOTHING_SECONDS else DONE_WAIT_SECONDS)
  }

  private fun finish(last: String?) {
    if (!listening) return
    quiet?.cancel()
    quiet = null
    listening = false
    finishing = false
    level = 0.0
    val said = VoiceText.ending(last, heard)
    closeRecognizer()
    cue(rising = false)
    onTurnEnd?.invoke(said)
  }

  /** Lets go of the current turn without ending it: nothing is reported. */
  private fun dropTurn() {
    quiet?.cancel()
    quiet = null
    val gate = opening
    opening = null
    turn += 1
    gate?.complete(CANCELLED)
    closeRecognizer()
    listening = false
    finishing = false
  }

  private fun closeRecognizer() {
    val r = recognizer ?: return
    recognizer = null
    try {
      r.cancel()
    } catch (_: Throwable) {
      // A recognizer that never connected: nothing to cancel.
    }
    // Not from inside one of its own calls.
    main.post {
      try {
        r.destroy()
      } catch (_: Throwable) {
      }
    }
  }

  // MARK: The small sounds

  private fun cue(rising: Boolean) {
    if (!cues) return
    try {
      val samples = Earcon.samples(rising)
      cueTrack?.let { old ->
        try {
          old.release()
        } catch (_: Throwable) {
        }
      }
      // A notification-like sound: it stays silent when the phone is on silent.
      val track = AudioTrack.Builder()
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build(),
        )
        .setAudioFormat(
          AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(Earcon.RATE)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .build(),
        )
        .setBufferSizeInBytes(samples.size * 2)
        .setTransferMode(AudioTrack.MODE_STATIC)
        .build()
      cueTrack = track
      track.write(samples, 0, samples.size)
      track.setVolume(0.6f)
      track.play()
      main.postDelayed({
        if (cueTrack === track) cueTrack = null
        try {
          track.release()
        } catch (_: Throwable) {
        }
      }, Earcon.millis() + CUE_TAIL_MS)
    } catch (_: Throwable) {
      // No sound this time; the screen still shows the microphone opening.
    }
  }

  // MARK: Speaking

  /** Says the text in Loro's voice and returns when he has finished (or was cut off). */
  suspend fun say(text: String) {
    withContext(Dispatchers.Main.immediate) {
      interrupt()
      val pieces = script.pieces(text)
      if (pieces.isNotEmpty()) {
        speaking = true
        takeFocus()
        val job = scope.launch(start = CoroutineStart.LAZY) {
          val me = coroutineContext[Job]
          try {
            couldNotSpeak = !script.say(pieces)
          } catch (e: CancellationException) {
            throw e
          } catch (_: Throwable) {
            // A player or a voice that broke: he stops; the words are still on the screen.
          } finally {
            if (speakJob === me) {
              speakJob = null
              speaking = false
              level = 0.0
              dropFocus()
            }
          }
        }
        speakJob = job
        job.start()
        job.join()
      }
    }
  }

  /** Gets lines Loro is about to need ready ahead of time, so they play the instant they're wanted. */
  fun prepare(lines: List<String>) {
    script.prepare(scope, lines)
  }

  /** Cuts Loro off (the person tapped him to talk). */
  fun interrupt() {
    val job = speakJob
    speakJob = null
    job?.cancel()
    val p = player
    player = null
    if (p != null) {
      try {
        p.release()
      } catch (_: Throwable) {
      }
    }
    if (utteringId != null) {
      uttering = null
      utteringId = null
      try {
        phoneVoice?.stop()
      } catch (_: Throwable) {
      }
    }
    if (speaking) {
      speaking = false
      level = 0.0
    }
    dropFocus()
  }

  /**
   * Frees the recognizer, the players and the phone's voice. Safe to call twice, and the engine
   * can be used again afterwards (everything is made again when it's next needed).
   */
  fun release() {
    try {
      cancel()
    } catch (_: Throwable) {
    }
    try {
      interrupt()
    } catch (_: Throwable) {
    }
    try {
      scope.coroutineContext.cancelChildren()
    } catch (_: Throwable) {
    }
    script.forget()
    val voice = phoneVoice
    phoneVoice = null
    phoneVoiceReady = null
    if (voice != null) {
      try {
        voice.stop()
        voice.shutdown()
      } catch (_: Throwable) {
      }
    }
    val track = cueTrack
    cueTrack = null
    if (track != null) {
      try {
        track.release()
      } catch (_: Throwable) {
      }
    }
  }

  /** Plays one clip to its end. False when it never started. */
  private suspend fun play(data: ByteArray, chars: Int): Boolean = coroutineScope {
    val p = try {
      MediaPlayer()
    } catch (_: Throwable) {
      return@coroutineScope false
    }
    player = p
    var started = false
    // His beak and the rings follow a gentle level while the clip plays.
    val meter = launch {
      val from = SystemClock.elapsedRealtime()
      while (isActive) {
        if (started) {
          val t = (SystemClock.elapsedRealtime() - from) / 1000.0
          level = VoiceLevels.towards(level, VoiceLevels.spoken(t))
        }
        delay(METER_MS)
      }
    }
    try {
      withTimeoutOrNull(VoiceLevels.spokenLimitMs(chars)) {
        suspendCancellableCoroutine<Unit> { cont ->
          fun end() {
            if (cont.isActive) cont.resume(Unit)
          }
          try {
            p.setAudioAttributes(voiceAttributes())
            p.setDataSource(ClipSource(data))
            p.setOnPreparedListener { mp ->
              try {
                if (player === p) {
                  mp.start()
                  started = true
                } else {
                  end()
                }
              } catch (_: Throwable) {
                end()
              }
            }
            p.setOnCompletionListener { end() }
            p.setOnErrorListener { _, _, _ ->
              end()
              true
            }
            p.prepareAsync()
          } catch (_: Throwable) {
            end()
          }
        }
      }
    } finally {
      meter.cancel()
      if (player === p) {
        player = null
        try {
          p.release()
        } catch (_: Throwable) {
        }
      }
    }
    started
  }

  /** The phone's own voice says it. False when this phone has no voice for the language. */
  private suspend fun utter(text: String): Boolean {
    if (text.isBlank()) return true
    val voice = wakePhoneVoice() ?: return false
    var set = false
    for (locale in VoiceLocales.speech(lang)) {
      try {
        if (VoiceLocales.usable(voice.setLanguage(locale))) {
          set = true
          break
        }
      } catch (_: Throwable) {
        // Some voices throw on a language they don't know: try the next.
      }
    }
    if (!set) return false
    try {
      voice.setSpeechRate(1.04f)
      voice.setAudioAttributes(voiceAttributes())
    } catch (_: Throwable) {
    }
    utterances += 1
    val id = "loro-$utterances"
    level = 0.5
    var finished = false
    try {
      val spoke = withTimeoutOrNull(VoiceLevels.spokenLimitMs(text.length)) {
        suspendCancellableCoroutine<Boolean> { cont ->
          uttering = cont
          utteringId = id
          val code = try {
            voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
          } catch (_: Throwable) {
            TextToSpeech.ERROR
          }
          if (code != TextToSpeech.SUCCESS) utteranceEnded(id, false)
        }
      }
      finished = spoke != null
      return spoke ?: true
    } finally {
      if (utteringId == id) {
        uttering = null
        utteringId = null
      }
      if (!finished) {
        try {
          voice.stop()
        } catch (_: Throwable) {
        }
      }
    }
  }

  private fun utteranceEnded(id: String?, ok: Boolean) {
    if (id == null || id != utteringId) return
    val c = uttering
    uttering = null
    utteringId = null
    if (c != null && c.isActive) c.resume(ok)
  }

  /** The phone's own voice, started the first time it is needed. Null when the phone has none. */
  private suspend fun wakePhoneVoice(): TextToSpeech? {
    val gate: CompletableDeferred<Boolean> = phoneVoiceReady ?: startPhoneVoice()
    val ok = withTimeoutOrNull(PHONE_VOICE_WAIT_MS) { gate.await() } ?: false
    return if (ok) phoneVoice else null
  }

  private fun startPhoneVoice(): CompletableDeferred<Boolean> {
    val made = CompletableDeferred<Boolean>()
    phoneVoiceReady = made
    try {
      val voice = TextToSpeech(app, TextToSpeech.OnInitListener { status ->
        main.post { made.complete(status == TextToSpeech.SUCCESS) }
      })
      // Its calls come on another thread: each is handed to the main one.
      voice.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) {}

        override fun onDone(utteranceId: String?) {
          main.post { utteranceEnded(utteranceId, true) }
        }

        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String?) {
          main.post { utteranceEnded(utteranceId, false) }
        }

        override fun onError(utteranceId: String?, errorCode: Int) {
          main.post { utteranceEnded(utteranceId, false) }
        }

        override fun onStop(utteranceId: String?, interrupted: Boolean) {
          main.post { utteranceEnded(utteranceId, false) }
        }
      })
      phoneVoice = voice
    } catch (_: Throwable) {
      made.complete(false)
    }
    return made
  }

  private fun voiceAttributes(): AudioAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_ASSISTANT)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
    .build()

  /** While Loro talks, other sound (music, a podcast) steps back; it comes back when he's done. */
  private fun takeFocus() {
    try {
      val manager = app.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(voiceAttributes())
        .setOnAudioFocusChangeListener(focusListener)
        .build()
      manager.requestAudioFocus(request)
      focus = request
    } catch (_: Throwable) {
    }
  }

  private fun dropFocus() {
    val request = focus ?: return
    focus = null
    try {
      val manager = app.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
      manager.abandonAudioFocusRequest(request)
    } catch (_: Throwable) {
    }
  }

  /** A clip held in memory, for the player to read. */
  private class ClipSource(private val data: ByteArray) : MediaDataSource() {
    override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
      if (size <= 0) return 0
      if (position < 0 || position >= data.size) return -1
      val from = position.toInt()
      val count = minOf(size, data.size - from)
      System.arraycopy(data, from, buffer, offset, count)
      return count
    }

    override fun getSize(): Long = data.size.toLong()

    override fun close() {}
  }

  private companion object {
    /** What `open()` answers; a number above zero is the recognizer's own error code. */
    const val OPENED = 0
    const val CANCELLED = -1
    const val FAILED = -2
    const val TIMED_OUT = -3

    /** How long the recognizer gets to open the microphone. */
    const val READY_WAIT_MS = 6_000L
    const val RETRY_MS = 250L
    /** Once someone starts talking, how long the recognizer may go without a word or an ending. */
    const val SPOKE_WAIT_SECONDS = 20.0
    /** After a new word, how long the recognizer may go without another or an ending. */
    const val MAX_TURN_SECONDS = 60.0
    /** After the recognizer hears the end of the sentence, how long its final words may take. */
    const val RESULTS_WAIT_SECONDS = 4.0
    /** After a tap on Done, how long the recognizer gets to settle the last words. */
    const val DONE_WAIT_SECONDS = 1.5
    const val DONE_WAIT_NOTHING_SECONDS = 3.0
    const val PHONE_VOICE_WAIT_MS = 4_000L
    const val METER_MS = 45L
    const val CUE_TAIL_MS = 400L
    const val MAX_CLIPS = 48
    const val UNSTABLE_TEXT = "android.speech.extra.UNSTABLE_TEXT"
  }
}
