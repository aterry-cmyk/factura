package com.loroai.app.onboarding

import com.loroai.app.data.Phone
import com.loroai.app.data.PhoneVerify
import com.loroai.app.data.Words
import com.loroai.app.data.generic
import com.loroai.app.data.message

// "Continue with phone" as plain rules, so they can be checked without a screen: how a number is
// shaped while it's typed, what the six boxes do with each key and each answer from the server,
// and the countdown to another code. (The iPhone app's Apple button has no place on Android.)

// MARK: The number

object PhoneEntry {
  /**
   * The digits of the number so far, ten at most. The "+1" is fixed in front of the field, so a
   * leading 1 (typed, pasted or filled in by the phone as "+1 703…") is the country code, not part
   * of the number: no US or Canadian area code starts with 1.
   */
  fun digits(text: String): String {
    var d = text.filter { it in '0'..'9' }
    if (d.startsWith("1")) d = d.drop(1)
    return d.take(10)
  }

  /** "(201) 555-0123" as far as the digits go: "201", "(201) 5", "(201) 555-01". */
  fun format(digits: String): String {
    val d = digits.take(10)
    val a = d.take(3)
    val b = d.drop(3).take(3)
    val c = d.drop(6)
    return if (d.length > 6) "($a) $b-$c" else if (d.length > 3) "($a) $b" else a
  }

  /**
   * What the field should show after an edit. Typing and pasting are simply reshaped. Deleting a
   * bracket, space or dash would otherwise put it straight back, so it takes the digit before it.
   */
  fun edited(old: String, new: String): String {
    var d = digits(new)
    if (new.length < old.length && d == digits(old) && d.isNotEmpty()) d = d.dropLast(1)
    return format(d)
  }

  /** Ten digits: the code can be sent. */
  fun ready(text: String): Boolean = digits(text).length == 10

  /** "+17035550123", what the server is sent. Null until the number is whole. */
  fun e164(text: String): String? {
    val d = digits(text)
    return if (d.length == 10) "+1$d" else null
  }
}

// MARK: The code

/**
 * The six boxes: what has been typed, what is happening to it, and when another code can be asked
 * for. It never changes in place: every function gives back the next state, so the screen can't
 * get into a state the rules don't know. Times are milliseconds since 1970.
 */
data class CodeEntry(
  val digits: String = "",
  val phase: Phase = Phase.Typing,
  /** Goes up by one with each refusal: what the boxes shake on. */
  val shakes: Int = 0,
  /** When another code can be asked for. */
  val resendAt: Long = 0,
) {
  sealed class Phase {
    /** Waiting for digits. */
    data object Typing : Phase()

    /** Six digits are with the server. */
    data object Checking : Phase()

    /** The server said no. The boxes are empty again and the reason is shown until he types. */
    data class Refused(val code: String) : Phase()

    /** The server said yes: the flow moves on. */
    data class Accepted(val result: PhoneVerify) : Phase()
  }

  /** What typing leads to: the boxes as they now are, and the whole code when it should be sent. */
  data class Typed(val entry: CodeEntry, val send: String?)

  /**
   * What the hidden field now holds (typed, pasted, or filled in from the text message). Anything
   * that isn't a digit is dropped. `send` is the code to check when the sixth digit arrives, once.
   */
  fun type(text: String): Typed {
    if (phase is Phase.Checking || phase is Phase.Accepted) return Typed(this, null)
    val d = text.filter { it in '0'..'9' }.take(LENGTH)
    if (d == digits) return Typed(this, null)
    // The reason stays under empty boxes; the first new digit clears it.
    val next = if (d.isNotEmpty()) copy(digits = d, phase = Phase.Typing) else copy(digits = d)
    if (d.length != LENGTH) return Typed(next, null)
    return Typed(next.copy(phase = Phase.Checking), d)
  }

  /** The server refused (wrong, expired, too many tries, no connection): the boxes empty and shake. */
  fun refuse(code: String): CodeEntry = copy(digits = "", shakes = shakes + 1, phase = Phase.Refused(code))

  fun accept(result: PhoneVerify): CodeEntry = copy(phase = Phase.Accepted(result))

  /** A new code is on its way: empty boxes, no error, and the countdown starts again. */
  fun resent(now: Long, resendIn: Int): CodeEntry =
    copy(digits = "", phase = Phase.Typing, resendAt = now + maxOf(0, resendIn) * 1000L)

  /** The server said to wait this long before another code (it keeps its own clock). */
  fun mustWait(seconds: Int, now: Long): CodeEntry = copy(resendAt = now + maxOf(0, seconds) * 1000L)

  /** Whole seconds until another code can be asked for; 0 when it can. */
  fun secondsLeft(now: Long): Int {
    val left = resendAt - now
    return if (left <= 0) 0 else ((left + 999) / 1000).toInt()
  }

  fun canResend(now: Long): Boolean = secondsLeft(now) == 0 && !isChecking && !isAccepted

  /** The server's code for why the last one was refused, while it's showing. */
  val errorCode: String? get() = (phase as? Phase.Refused)?.code
  val isChecking: Boolean get() = phase is Phase.Checking
  val isAccepted: Boolean get() = phase is Phase.Accepted

  /** The code on file is dead (ten minutes, or five wrong tries): typing again can't help, only a new one. */
  val needsNewCode: Boolean get() = errorCode == "code_expired"

  /** The box the next digit goes in, or null when they're full or nothing can be typed. */
  val activeBox: Int?
    get() = when (phase) {
      is Phase.Typing, is Phase.Refused -> if (digits.length < LENGTH) digits.length else null
      is Phase.Checking, is Phase.Accepted -> null
    }

  companion object {
    const val LENGTH = 6

    /** A code was just sent at `now`; the server said how long until another (30 seconds). */
    fun sent(now: Long, resendIn: Int = 30): CodeEntry = CodeEntry(resendAt = now + maxOf(0, resendIn) * 1000L)
  }
}

/**
 * The signed-out screens' sentences where the iPhone app's wording is its own: the codes of the
 * phone door. Everything else is `Words.message`.
 */
object DoorWords {
  fun message(code: String, w: Words): String = when (code) {
    "wait" -> w("Acabamos de mandarte un código. Espera un momento antes de pedir otro.", "We just sent you a code. Wait a moment before asking for another.")
    "too_many_codes" -> w("Demasiados intentos con este número. Espera una hora, o entra con tu correo.", "Too many tries with this number. Wait an hour, or sign in with your email.")
    "sms_failed" -> w("No pudimos mandar el mensaje. Revisa el número e intenta otra vez.", "We couldn't send the text. Check the number and try again.")
    "demo" -> w("En la demo no se mandan códigos. Entra con tu correo.", "The demo doesn't send codes. Sign in with your email.")
    "code_wrong" -> w("Ese código no es. Revísalo e intenta otra vez.", "That code isn't right. Check it and try again.")
    "code_expired" -> w("Ese código ya no sirve. Pide uno nuevo.", "That code no longer works. Ask for a new one.")
    "phone_taken" -> w("Ya hay una cuenta con este número. Vuelve al inicio y entra con tu teléfono.", "There's already an account with this number. Go back to the start and sign in with your phone.")
    "proof_expired" -> w("Pasó mucho tiempo. Vuelve al inicio y confirma otra vez; tus respuestas no se mandaron.", "Too much time went by. Go back to the start and confirm again; your answers weren't sent.")
    // A failure on the server's side reads as one.
    "code_failed" -> w.generic
    else -> w.message(code)
  }

  /** The server's "wait" with its seconds: "Espera 23 segundos para pedir otro código." */
  fun waitForCode(seconds: Int, w: Words): String {
    val n = maxOf(1, seconds)
    return w(
      if (n == 1) "Espera 1 segundo para pedir otro código." else "Espera $n segundos para pedir otro código.",
      if (n == 1) "Wait 1 second to ask for another code." else "Wait $n seconds to ask for another code.",
    )
  }
}

object PhoneWords {
  /**
   * The sentence for one of the phone door's error codes. Two differ from the same code elsewhere:
   * "wait" carries its seconds, and "too_many" is about codes (an hour), not passwords (15 minutes).
   */
  fun message(code: String, wait: Int?, w: Words): String = when (code) {
    "wait" -> if (wait != null) DoorWords.waitForCode(wait, w) else DoorWords.message("wait", w)
    "too_many" -> DoorWords.message("too_many_codes", w)
    // Texting isn't switched on at the server (501 from a stand-in too).
    "setup" -> DoorWords.message("sms_setup", w)
    else -> DoorWords.message(code, w)
  }

  /** "Reenviar código" once it can be pressed; "Reenviar código en 0:23" until then. */
  fun resend(secondsLeft: Int, w: Words): String {
    if (secondsLeft <= 0) return w("Reenviar código", "Resend code")
    val clock = "${secondsLeft / 60}:${(secondsLeft % 60).toString().padStart(2, '0')}"
    return w("Reenviar código en $clock", "Resend code in $clock")
  }

  /** "Lo enviamos al (703) 555-0123". */
  fun sentTo(phone: String, w: Words): String =
    w("Lo enviamos al ${Phone.pretty(phone)}", "We sent it to ${Phone.pretty(phone)}")
}

object PhoneNumberPageRules {
  /**
   * Texting can't help right now (not connected, the demo, too many codes, the text failed): the
   * number screen offers the email door. A mistyped number doesn't: that is fixed by typing.
   */
  fun offersEmail(code: String?): Boolean =
    code == "sms_setup" || code == "setup" || code == "demo" || code == "too_many" || code == "sms_failed"
}

// MARK: Where each answer leads

/** What happens after the server answers a phone code: the three places the door leads. */
sealed class DoorNext {
  /** The session cookie is in: the app asks the server who this is and goes in. */
  data object SignedIn : DoorNext()

  /** A new person: the sign-up questions that are left, finishing with the proof. */
  data class SignUp(val method: SignupMethod) : DoorNext()

  /** An account has this number on file but never proved it: the email sign-in, sending the proof. */
  data class Connect(val link: PhoneLink) : DoorNext()

  companion object {
    /** Where the server's answer to a correct code leads. Null: an answer this app doesn't know. */
    fun of(result: PhoneVerify): DoorNext? = when (result.status) {
      "signed_in" -> SignedIn
      "new" -> if (result.proof.isEmpty()) null else SignUp(SignupMethod.ByPhone(proof = result.proof, phone = result.phone))
      "link" -> if (result.proof.isEmpty()) null else Connect(PhoneLink(proof = result.proof, hint = result.hint))
      else -> null
    }
  }
}

/**
 * A number proved with a code that an account has on file but never proved: signing in once with
 * that account's email connects the number, so from then on the phone alone signs in.
 */
data class PhoneLink(
  val proof: String,
  /** "j•••@gmail.com": enough to recognise the account, not enough to give it away. */
  val hint: String,
) {
  /** The sentence above the form. */
  fun sentence(w: Words): String {
    val which = if (hint.isEmpty()) "" else " ($hint)"
    return w(
      "Ya tienes una cuenta con este número. Entra una vez con tu correo$which y conectamos tu teléfono.",
      "You already have an account with this number. Sign in once with your email$which and we'll connect your phone.",
    )
  }
}
