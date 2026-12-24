package com.loroai.app.onboarding

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.ApiError
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.Settings
import com.loroai.app.data.Words
import com.loroai.app.data.error
import com.loroai.app.kit.LoroMood

/**
 * The state of the business questions after the first sign-in.
 * Starts at any step in any state, so each screen can be drawn and checked on its own.
 */
class SetupModel(
  val service: LoroService,
  answers: SetupAnswers,
  /** The account already had a logo before this. */
  val hadLogo: Boolean = false,
  step: SetupStep = SetupStep.HELLO,
  busy: Boolean = false,
  attempted: Set<SetupStep> = emptySet(),
  serverErrors: List<String> = emptyList(),
  logo: ByteArray? = null,
  logoBusy: Boolean = false,
  logoError: String? = null,
  asked: Map<String, Asked> = emptyMap(),
  prices: SetupPricesModel? = null,
) {
  enum class Asked { BUSY, SENT, FAILED }

  /** Starts from what the account already has. `step` lets a demo open any step. */
  constructor(service: LoroService, settings: Settings, ownerName: String, lang: Lang? = null, step: SetupStep = SetupStep.HELLO) :
    this(service = service, answers = SetupAnswers.from(settings, ownerName, lang), hadLogo = settings.hasLogo, step = step)

  private var answersState by mutableStateOf(answers)

  /** Every answer so far. Changing one clears what the server refused. */
  var answers: SetupAnswers
    get() = answersState
    set(value) {
      if (value != answersState) {
        answersState = value
        serverErrors = emptyList()
      }
    }

  var step by mutableStateOf(step)
    private set

  /** Saving the answers (step 6). */
  var busy by mutableStateOf(busy)
    private set

  /** Steps where Next was pressed with something missing: their problems show until fixed. */
  var attempted by mutableStateOf(attempted)
    private set

  /** What the server refused, as sentences, shown on the step it sent the person back to. */
  var serverErrors by mutableStateOf(serverErrors)
    private set

  /** The logo just uploaded, to show it. */
  var logo by mutableStateOf(logo)
    private set
  var logoBusy by mutableStateOf(logoBusy)
    private set
  var logoError by mutableStateOf(logoError)
    private set

  /** The help asked for, by kind ("website", "ein"). */
  var asked by mutableStateOf(asked)
    private set

  /** The "¿Cuánto cobras?" step: the common jobs, what he typed, saving them. */
  val prices: SetupPricesModel = prices ?: SetupPricesModel(service)

  /** Called with any failed call, so the app can notice an ended session. */
  var onError: ((Throwable) -> Unit)? = null
    set(value) {
      field = value
      prices.onError = value
    }

  val lang: Lang get() = answers.lang
  val words: Words get() = Words(answers.lang)

  /** 1…7 for the progress bar (the prices step doesn't count; the help offer stays at 7). */
  val number: Int get() = step.progress
  val hasLogo: Boolean get() = logo != null || hadLogo
  val offers: Setup.Offers get() = Setup.offers(answers)

  /** What the step being shown still needs, once Next has been tried on it. */
  fun issues(step: SetupStep): List<SetupIssue> = if (attempted.contains(step)) Setup.issues(step, answers) else emptyList()
  fun has(issue: SetupIssue, step: SetupStep): Boolean = issues(step).contains(issue)
  fun message(issue: SetupIssue, step: SetupStep): String? = if (has(issue, step)) issue.message(lang) else null
  val hasAnswer: Boolean get() = Setup.hasAnswer(step, answers)

  /** How Loro looks on a step. */
  fun mood(step: SetupStep): LoroMood {
    if (step == this.step) {
      if (busy || logoBusy) return LoroMood.Thinking
      if (serverErrors.isNotEmpty() || logoError != null) return LoroMood.Sorry
      if (step == SetupStep.PRICES) {
        if (prices.busy) return LoroMood.Thinking
        if (prices.saveError != null || prices.readError != null) return LoroMood.Sorry
      }
    }
    return when (step) {
      SetupStep.HELLO -> LoroMood.Hello
      SetupStep.BUSINESS -> LoroMood.Attentive
      SetupStep.REGISTERED -> LoroMood.Curious
      SetupStep.CONTACT -> LoroMood.Attentive
      SetupStep.PLACE -> LoroMood.Curious
      SetupStep.PAYMENT -> LoroMood.Excited
      SetupStep.VOICE -> LoroMood.Talking(0.4)
      SetupStep.PRICES -> LoroMood.Curious
      // Attentive, not curious: the prices step before it already is.
      SetupStep.LOGO -> if (logo != null) LoroMood.Excited else LoroMood.Attentive
      SetupStep.HELP -> LoroMood.Hello
      SetupStep.DONE -> LoroMood.Celebrating
    }
  }

  // MARK: Moving

  /** The Next of every step: checks the step, saves at step 6, and moves on. */
  suspend fun next() {
    if (busy || logoBusy || prices.saving) return
    val missing = Setup.issues(step, answers)
    if (missing.isNotEmpty()) {
      attempted = attempted + step
      return
    }
    when (step) {
      SetupStep.VOICE -> save()
      // Saves what he filled in; with nothing filled in it just moves on.
      SetupStep.PRICES -> if (prices.save(lang)) go(SetupStep.LOGO)
      SetupStep.LOGO -> go(Setup.afterLogo(answers))
      SetupStep.HELP -> go(SetupStep.DONE)
      SetupStep.DONE -> {}
      else -> go(SetupStep.entries[step.ordinal + 1])
    }
  }

  /** "Saltar" on the prices step: on to the logo, saving nothing. */
  fun skipPrices() {
    if (step != SetupStep.PRICES || prices.saving) return
    go(SetupStep.LOGO)
  }

  fun back() {
    if (busy || logoBusy || prices.saving) return
    val before = Setup.previous(step) ?: return
    serverErrors = emptyList()
    step = before
  }

  private fun go(to: SetupStep) {
    serverErrors = emptyList()
    step = to
  }

  // MARK: Ways to get paid

  fun toggle(kind: PayKind) {
    answers = answers.withOn(kind, !answers.isOn(kind))
  }

  // MARK: Saving

  /** Sends every answer at once. On a refusal, goes to the first step with a problem and says what. */
  suspend fun save() {
    if (busy) return
    // Every step's own check first, so a slip never costs a round trip.
    for (s in SetupStep.entries) {
      if (s.ordinal > SetupStep.lastQuestion.ordinal) break
      if (Setup.issues(s, answers).isNotEmpty()) {
        attempted = attempted + s
        step = s
        return
      }
    }
    busy = true
    serverErrors = emptyList()
    try {
      service.setup(Setup.body(answers))
      step = SetupStep.PRICES
    } catch (e: ApiError) {
      onError?.invoke(e)
      if (e.code == "invalid" && e.errors.isNotEmpty()) {
        Setup.firstStepOfErrors(e.errors)?.let { step = it }
        serverErrors = e.errors.map { Setup.errorText(it, lang) }
      } else if (e.status != 400 && e.code != "save_failed") {
        // No connection, not the owner, signed out: say that, not "check your details".
        serverErrors = listOf(words.error(e))
      } else {
        serverErrors = listOf(words("No se pudo guardar. Revisa tus datos e intenta otra vez.", "Couldn't save. Check your details and try again."))
      }
    } finally {
      busy = false
    }
  }

  // MARK: Logo

  /** Checks a picked picture as it is (PNG or JPEG, 1 MB at most) and uploads it. */
  suspend fun uploadLogo(picked: ByteArray) {
    uploadLogo(LogoFile.check(picked))
  }

  /**
   * Uploads a picture that was already made ready (the screen makes a big photo smaller first,
   * with `LogoImage.prepare`), or says why it was refused.
   */
  suspend fun uploadLogo(file: LogoResult) {
    if (logoBusy) return
    logoError = null
    val ready = when (file) {
      is LogoResult.Ready -> file
      is LogoResult.Refused -> {
        logoError = file.problem.message(lang)
        return
      }
    }
    logoBusy = true
    try {
      service.uploadLogo(ready.data, ready.mime)
      logo = ready.data
    } catch (e: ApiError) {
      onError?.invoke(e)
      logoError = when (e.code) {
        "too_big" -> LogoFile.Problem.TOO_BIG.message(lang)
        "bad_type" -> LogoFile.Problem.BAD_TYPE.message(lang)
        "offline", "owner_only" -> words.error(e)
        else -> words("No se pudo subir. Intenta otra vez.", "Couldn't upload it. Try again.")
      }
    } finally {
      logoBusy = false
    }
  }

  /** The picture couldn't be read from the phone at all. */
  fun logoUnreadable() {
    logoError = LogoFile.Problem.BAD_TYPE.message(lang)
  }

  // MARK: The Loro team's help

  /** Asks the Loro team to call about a website or the EIN. `wants` is "website" or "ein". */
  suspend fun askHelp(wants: String) {
    if (asked[wants] == Asked.BUSY || asked[wants] == Asked.SENT) return
    asked = asked + (wants to Asked.BUSY)
    try {
      service.businessHelp(wants)
      asked = asked + (wants to Asked.SENT)
    } catch (e: ApiError) {
      onError?.invoke(e)
      asked = asked + (wants to Asked.FAILED)
    }
  }
}
