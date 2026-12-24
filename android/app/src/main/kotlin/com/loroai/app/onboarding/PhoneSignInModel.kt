package com.loroai.app.onboarding

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.ApiError
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.PhoneVerify
import com.loroai.app.data.Words
import com.loroai.app.kit.LoroMood

/**
 * "Continue with phone": the number, the text with the code, the six boxes. It ends in one of three
 * places, which the caller decides what to do with: signed in, a new number, or an account to connect.
 * Starts at either screen in any state, so each can be drawn and checked on its own.
 */
class PhoneSignInModel(
  val service: LoroService,
  val lang: Lang,
  number: String = "",
  stage: Stage = Stage.NUMBER,
  sentTo: String = "",
  code: CodeEntry? = null,
  busy: Boolean = false,
  errorCode: String? = null,
  waitSeconds: Int? = null,
  /** The clock (milliseconds since 1970), so pictures and tests can hold it still. */
  private val now: () -> Long = { System.currentTimeMillis() },
) {
  enum class Stage { NUMBER, CODE }

  private var numberState by mutableStateOf(number)

  /** The field's text as this model last shaped it. */
  private var shaped: String = number

  /** The number as shown in the field: "(703) 555-0123". Changing it clears the error under it. */
  var number: String
    get() = numberState
    set(value) {
      if (value != numberState) {
        numberState = value
        errorCode = null
      }
    }

  var stage by mutableStateOf(stage)
    private set
  var code by mutableStateOf(code ?: CodeEntry.sent(now()))
    private set

  /** The number the code went to, as the server keeps it: "+17035550123". */
  var sentTo by mutableStateOf(sentTo)
    private set

  /** A text is being sent (the first, or another). */
  var busy by mutableStateOf(busy)
    private set

  /** What stopped the text from going out, as the server's code. */
  var errorCode by mutableStateOf(errorCode)
    private set

  /** The seconds that came with the server's "wait". */
  var waitSeconds by mutableStateOf(waitSeconds)
    private set

  /** Called once with the server's answer to a correct code. */
  var onResult: (PhoneVerify) -> Unit = {}

  val words: Words get() = Words(lang)
  val ready: Boolean get() = PhoneEntry.ready(number)

  /** The sentence under the number field, when sending the text failed. */
  val note: String? get() = errorCode?.let { PhoneWords.message(it, waitSeconds, words) }

  /** The sentence under the boxes, when a code was refused. */
  val codeNote: String? get() = code.errorCode?.let { PhoneWords.message(it, waitSeconds, words) }

  fun secondsLeft(): Int = code.secondsLeft(now())

  /** How Loro looks on each screen: it follows what is being asked and what just happened. */
  fun mood(stage: Stage): LoroMood = when (stage) {
    Stage.NUMBER -> if (busy) LoroMood.Thinking else if (errorCode != null) LoroMood.Sorry else LoroMood.Attentive
    Stage.CODE -> when {
      code.isChecking || busy -> LoroMood.Thinking
      code.isAccepted -> LoroMood.Celebrating
      code.errorCode != null -> LoroMood.Sorry
      else -> LoroMood.Curious
    }
  }

  /**
   * The field changed: keep it shaped as "(703) 555-0123". Text this model shaped itself comes
   * back unchanged (an echo): it is recognised and left alone, so a reshaped number is never
   * mistaken for a deletion.
   */
  fun numberEdited(new: String) {
    if (new == shaped) return
    shaped = PhoneEntry.edited(shaped, new)
    if (number != shaped) number = shaped
  }

  /** Asks for the text with the code, and moves to the boxes when it's on its way. True when it did. */
  suspend fun send(): Boolean {
    if (busy) return false
    val phone = PhoneEntry.e164(number)
    if (phone == null) {
      errorCode = "phone_invalid"
      return false
    }
    busy = true
    errorCode = null
    try {
      val sent = service.phoneStart(phone, lang)
      sentTo = sent.phone.ifEmpty { phone }
      code = CodeEntry.sent(now(), sent.resendIn)
      stage = Stage.CODE
      return true
    } catch (e: ApiError) {
      if (e.code == "wait" && sentTo == phone) {
        // A code for this very number went out moments ago and is still good: back to the boxes.
        code = code.mustWait(e.wait ?: 30, now())
        stage = Stage.CODE
        return true
      }
      errorCode = e.code
      waitSeconds = e.wait
      return false
    } finally {
      busy = false
    }
  }

  /**
   * The hidden field under the boxes changed. When the sixth digit arrives this gives back the
   * whole code, once: the screen then calls [check] with it.
   */
  fun typed(text: String): String? {
    val result = code.type(text)
    code = result.entry
    return result.send
  }

  /** Sends a whole code to the server and takes its answer. True when the code was right. */
  suspend fun check(full: String): Boolean {
    try {
      val result = service.phoneVerify(sentTo, full)
      if (DoorNext.of(result) == null) {
        // An answer this app doesn't know (or a new number with no proof): say something failed
        // rather than guess.
        code = code.refuse("failed")
        return false
      }
      code = code.accept(result)
      onResult(result)
      return true
    } catch (e: ApiError) {
      waitSeconds = e.wait
      code = code.refuse(e.code)
      return false
    }
  }

  /** Another text with a new code, once the countdown is over. True when it's on its way. */
  suspend fun resend(): Boolean {
    if (busy || !code.canResend(now())) return false
    busy = true
    try {
      val sent = service.phoneStart(sentTo, lang)
      code = code.resent(now(), sent.resendIn)
      return true
    } catch (e: ApiError) {
      waitSeconds = e.wait
      // The server's own clock says it's too soon: follow it, and say so.
      if (e.code == "wait") code = code.mustWait(e.wait ?: 30, now())
      code = code.refuse(e.code)
      return false
    } finally {
      busy = false
    }
  }

  /** "Cambiar número": back to the field, with the number still there to fix. */
  fun changeNumber() {
    if (code.isChecking) return
    errorCode = null
    stage = Stage.NUMBER
  }
}
