package com.loroai.app.onboarding

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.ApiError
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.Words
import com.loroai.app.kit.LoroMood
import java.time.LocalDate

/**
 * The state of the sign-up questions. Nothing goes to the server until the last step.
 * Starts at any step with any answers, so each screen can be drawn and checked on its own.
 */
class SignupModel(
  val service: LoroService,
  val lang: Lang,
  /** How they came in: by email (every question), or with a phone proof (fewer). */
  val method: SignupMethod = SignupMethod.ByEmail,
  step: SignupStep = SignupStep.NAME,
  answers: SignupAnswers = SignupAnswers(),
  errorCode: String? = null,
  busy: Boolean = false,
  inviteOnly: Boolean = false,
  /** "Today", for the birthday's range. Fixed in pictures and tests. */
  var today: LocalDate = LocalDate.now(),
) {
  private var answersState by mutableStateOf(answers)

  /** What has been answered so far. Changing an answer clears the error on screen. */
  var answers: SignupAnswers
    get() = answersState
    set(value) {
      if (value != answersState) {
        answersState = value
        errorCode = null
      }
    }

  // A step this way of coming in doesn't ask is never shown.
  var step by mutableStateOf(if (method.steps.contains(step)) step else SignupStep.NAME)
    private set
  var busy by mutableStateOf(busy)
    private set

  /** The server's code for what's wrong on the step being shown, or null. */
  var errorCode by mutableStateOf(errorCode)
    private set

  /** Sign-ups are closed and this email has no invitation: the flow shows that instead of the questions. */
  var inviteOnly by mutableStateOf(inviteOnly)
    private set

  val words: Words get() = Words(lang)

  /** The questions still to ask, in order: seven by email, fewer with a proof. */
  val steps: List<SignupStep> get() = method.steps

  /** 1…total, for the progress bar. */
  val number: Int get() = maxOf(0, steps.indexOf(step)) + 1
  val total: Int get() = steps.size

  /** False only while the step's one required answer is still blank. */
  val hasAnswer: Boolean get() = Signup.hasAnswer(step, answers)

  /** The sentence to put under a field of the current step, when the error is about that field. */
  fun errorUnder(field: SignupField): String? {
    val code = errorCode ?: return null
    return if (Signup.fieldForError(code) == field) DoorWords.message(code, words) else null
  }

  /** The sentence for an error that isn't about one field (no connection, too many tries). */
  val note: String?
    get() {
      val code = errorCode ?: return null
      return if (Signup.fieldForError(code) == null) DoorWords.message(code, words) else null
    }

  /** The account already exists: the screen offers the way to sign in. */
  val emailTaken: Boolean get() = errorCode == "email_taken"

  /** The proof ran out, or the number got an account meanwhile: back to the first screen. */
  val mustStartOver: Boolean get() = Signup.mustStartOver(errorCode)

  /** How Loro looks on a step: it follows what is being asked, and what just happened. */
  fun mood(step: SignupStep): LoroMood {
    if (step == this.step) {
      if (busy) return LoroMood.Thinking
      if (errorCode != null) return LoroMood.Sorry
    }
    return when (step) {
      SignupStep.NAME -> LoroMood.Attentive
      SignupStep.BIRTHDAY -> LoroMood.Curious
      SignupStep.COMPANY -> LoroMood.Hello
      SignupStep.PHONE -> LoroMood.Attentive
      SignupStep.ACCOUNT -> LoroMood.Idle
      SignupStep.PLAN -> LoroMood.Excited
      SignupStep.WHATSAPP -> LoroMood.Curious
    }
  }

  /** Moves on when the step's answer is fine; otherwise says what's wrong. Returns whether it moved. */
  fun next(): Boolean {
    if (busy) return false
    val code = Signup.problem(step, answers, today)
    if (code != null) {
      errorCode = code
      return false
    }
    errorCode = null
    val at = steps.indexOf(step)
    if (at < 0 || at + 1 >= steps.size) return false
    step = steps[at + 1]
    return true
  }

  /** Goes back one step. False at the first one: the caller leaves the flow. */
  fun back(): Boolean {
    if (busy) return true
    errorCode = null
    val at = steps.indexOf(step)
    if (at <= 0) return false
    step = steps[at - 1]
    return true
  }

  /** Creates the account. True when it exists and the person is signed in. */
  suspend fun finish(whatsapp: Boolean): Boolean {
    if (busy) return false
    // The same checks as each step, so a bad answer never costs a round trip.
    for (s in steps) {
      val code = Signup.problem(s, answers, today)
      if (code != null) {
        fail(code)
        return false
      }
    }
    busy = true
    errorCode = null
    try {
      service.signup(Signup.body(answers, lang, whatsapp, method))
      return true
    } catch (e: ApiError) {
      if (e.code == "invite_needed") {
        inviteOnly = true
      } else {
        fail(e.code)
      }
      return false
    } finally {
      busy = false
    }
  }

  /** Shows an error on the step that owns it. */
  internal fun fail(code: String) {
    // Only to a step this sign-up has: a proved phone has no cell or email step to go back to.
    val owner = Signup.stepForError(code)
    if (owner != null && steps.contains(owner)) step = owner
    errorCode = code
  }
}
