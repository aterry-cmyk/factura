package com.loroai.app.onboarding

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.loroai.app.data.AppModel
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.PhoneVerify
import com.loroai.app.data.Sample

// Signed out: the door (phone, email) and whatever each way in leads to: the code, the email
// sign-in, a new password, the sign-up questions.

/** Where someone who isn't signed in can be. */
sealed class SignedOutPlace {
  /** The first screen: the collage and the ways in. */
  data object Door : SignedOutPlace()

  /** The number, then the code. */
  data object Phone : SignedOutPlace()

  /** Email and password. With a `PhoneLink`, signing in also connects the number just proved. */
  data class SignIn(val link: PhoneLink?) : SignedOutPlace()
  data class Forgot(val email: String, val link: PhoneLink?) : SignedOutPlace()

  /** The questions: all of them by email, fewer after a phone code. */
  data class SignUp(val method: SignupMethod) : SignedOutPlace()

  /** How far from the door this is: moving deeper slides forward, coming back slides back. */
  val depth: Int
    get() = when (this) {
      Door -> 0
      Phone -> 1
      is SignIn -> 2
      is SignUp -> 3
      is Forgot -> 4
    }

  companion object {
    /** Where a correct phone code leads. Null: the person is signed in, and the app finds out who they are. */
    fun after(result: PhoneVerify): SignedOutPlace? = when (val next = DoorNext.of(result)) {
      is DoorNext.SignUp -> SignUp(next.method)
      is DoorNext.Connect -> SignIn(next.link)
      DoorNext.SignedIn, null -> null
    }
  }
}

/**
 * Everything signed out: the door, the phone and its code, connecting a number to an account, the
 * email sign-in, a forgotten password, and the sign-up questions. `onSignedIn` is called once the
 * server has set the session: the caller then finds out who it is (`app.refresh()`). The language
 * switch on the door sets `app.lang`.
 */
@Composable
fun SignedOutFlow(app: AppModel, onSignedIn: () -> Unit) {
  var place by remember { mutableStateOf<SignedOutPlace>(SignedOutPlace.Door) }
  val service = app.service
  val lang = app.lang
  StepStage(place, { it.depth }, Modifier) { at ->
    when (at) {
      SignedOutPlace.Door ->
        DoorView(
          lang = lang, onLang = { app.lang = it }, service = service,
          onPhone = { place = SignedOutPlace.Phone }, onEmail = { place = SignedOutPlace.SignIn(null) },
        )

      SignedOutPlace.Phone ->
        PhoneSignInFlow(
          service = service, lang = lang,
          onResult = { result ->
            val next = SignedOutPlace.after(result)
            if (next != null) {
              place = next
            } else {
              onSignedIn()
            }
          },
          onBack = { place = SignedOutPlace.Door },
          onEmail = { place = SignedOutPlace.SignIn(null) },
        )

      is SignedOutPlace.SignIn ->
        SignInView(
          service = service, lang = lang, onSignedIn = onSignedIn,
          onForgot = { email -> place = SignedOutPlace.Forgot(email, at.link) },
          onCreateAccount = { place = SignedOutPlace.SignUp(SignupMethod.ByEmail) },
          onBack = { place = SignedOutPlace.Door },
          link = at.link,
        )

      is SignedOutPlace.Forgot ->
        ForgotPasswordView(service = service, lang = lang, onBack = { place = SignedOutPlace.SignIn(at.link) }, email = at.email)

      is SignedOutPlace.SignUp ->
        SignupFlow(
          service = service, lang = lang, onDone = onSignedIn,
          onBack = { place = SignedOutPlace.Door },
          onSignIn = { place = SignedOutPlace.SignIn(null) },
          method = at.method,
        )
    }
  }
}

// MARK: Screens a picture run can open by themselves

// Each of these opens one screen with sample data and no server (pass `SampleService()`), and does
// nothing when its buttons are pressed beyond what the screen itself does. `frozenAt` holds Loro
// and the collage still at that moment (seconds), shows everything already in place and keeps the
// keypad down, so two pictures of the same screen come out the same; null runs live.

/** The first screen, signed out. */
@Composable
fun DemoDoor(service: LoroService, lang: Lang = Lang.ES, frozenAt: Double? = null) {
  var shown by remember { mutableStateOf(lang) }
  CompositionLocalProvider(LocalFrozenAt provides frozenAt) {
    DoorView(lang = shown, onLang = { shown = it }, service = service, onPhone = {}, onEmail = {})
  }
}

/** "Continue with phone", at the number, with one typed. */
@Composable
fun DemoPhone(service: LoroService, lang: Lang = Lang.ES, frozenAt: Double? = null) {
  val model = remember(service, lang) { PhoneSignInModel(service, lang, number = "(703) 555-0123") }
  CompositionLocalProvider(LocalFrozenAt provides frozenAt) {
    PhoneSignInFlow(model, onResult = {}, onBack = {}, onEmail = {})
  }
}

/** "Continue with phone", at the six boxes. In a still picture the countdown stands at 0:30. */
@Composable
fun DemoCode(service: LoroService, lang: Lang = Lang.ES, frozenAt: Double? = null) {
  val still = frozenAt != null
  val model = remember(service, lang, still) {
    PhoneSignInModel(
      service, lang, number = "(703) 555-0123", stage = PhoneSignInModel.Stage.CODE, sentTo = "+17035550123",
      now = { if (still) 0L else System.currentTimeMillis() },
    )
  }
  CompositionLocalProvider(LocalFrozenAt provides frozenAt) {
    PhoneSignInFlow(model, onResult = {}, onBack = {}, onEmail = {})
  }
}

/** The email sign-in. */
@Composable
fun DemoSignIn(service: LoroService, lang: Lang = Lang.ES, frozenAt: Double? = null) {
  CompositionLocalProvider(LocalFrozenAt provides frozenAt) {
    SignInView(service = service, lang = lang, onSignedIn = {}, onForgot = {}, onCreateAccount = {}, onBack = {})
  }
}

/** The sign-up questions, at the first one (or any other: `step`). */
@Composable
fun DemoSignup(service: LoroService, lang: Lang = Lang.ES, step: SignupStep = SignupStep.NAME, frozenAt: Double? = null) {
  val model = remember(service, lang, step) { SignupModel(service, lang, step = step) }
  CompositionLocalProvider(LocalFrozenAt provides frozenAt) {
    SignupFlow(model, onDone = {}, onBack = {}, onSignIn = {})
  }
}

/** The business questions at any step, filled in with the sample account's answers. */
@Composable
fun DemoSetup(service: LoroService, lang: Lang = Lang.ES, step: SetupStep = SetupStep.BUSINESS, frozenAt: Double? = null) {
  val model = remember(service, lang, step) { SetupModel(service, Sample.settings, Sample.me.user.name, lang, step) }
  CompositionLocalProvider(LocalFrozenAt provides frozenAt) {
    SetupFlow(model, onDone = {})
  }
}

/** The business questions at "¿Cómo se llama tu negocio?". */
@Composable
fun DemoSetupBusiness(service: LoroService, lang: Lang = Lang.ES, frozenAt: Double? = null) {
  DemoSetup(service, lang, SetupStep.BUSINESS, frozenAt)
}

/** The business questions at "¿Cómo te pagan?". */
@Composable
fun DemoSetupPayment(service: LoroService, lang: Lang = Lang.ES, frozenAt: Double? = null) {
  DemoSetup(service, lang, SetupStep.PAYMENT, frozenAt)
}

/** The business questions at "¿Cuánto cobras?". */
@Composable
fun DemoSetupPrices(service: LoroService, lang: Lang = Lang.ES, frozenAt: Double? = null) {
  DemoSetup(service, lang, SetupStep.PRICES, frozenAt)
}

/**
 * Opens one of this package's screens by its picture name, the same names the iPhone app's picture
 * run uses: "door" (or "welcome"), "phone", "code", "signin", "signup-name", "setup-business",
 * "setup-pay", "setup-prices". False when the name isn't one of them (nothing is drawn).
 */
@Composable
fun OnboardingDemo(name: String, service: LoroService, lang: Lang = Lang.ES, frozenAt: Double? = null): Boolean {
  var known = true
  when (name) {
    "door", "welcome" -> DemoDoor(service, lang, frozenAt)
    "phone" -> DemoPhone(service, lang, frozenAt)
    "code" -> DemoCode(service, lang, frozenAt)
    "signin" -> DemoSignIn(service, lang, frozenAt)
    "signup-name" -> DemoSignup(service, lang, SignupStep.NAME, frozenAt)
    "setup-business" -> DemoSetupBusiness(service, lang, frozenAt)
    "setup-pay" -> DemoSetupPayment(service, lang, frozenAt)
    "setup-prices" -> DemoSetupPrices(service, lang, frozenAt)
    else -> known = false
  }
  return known
}
