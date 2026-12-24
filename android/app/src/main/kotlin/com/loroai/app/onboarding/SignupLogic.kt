package com.loroai.app.onboarding

import com.loroai.app.data.Dates
import com.loroai.app.data.Lang
import com.loroai.app.data.Phone
import com.loroai.app.data.SignupBody
import java.time.LocalDate

// The sign-up questions as plain rules: what each step needs before moving on, what gets sent at the
// end, and which step owns each of the server's error codes (components/SignupWizard.tsx).

/** The steps, in order. The language isn't one of them: the first screen already asked. */
enum class SignupStep { NAME, BIRTHDAY, COMPANY, PHONE, ACCOUNT, PLAN, WHATSAPP }

/** How the person came in, which decides the questions that are left and what proves who they are. */
sealed class SignupMethod {
  /** Email and a password: every question. */
  data object ByEmail : SignupMethod()

  /** A cell number proved with a texted code: the cell isn't asked again, and there's no email or password. */
  data class ByPhone(val proof: String, val phone: String) : SignupMethod()

  /** The questions this way of coming in still has to ask, in order. */
  val steps: List<SignupStep>
    get() = when (this) {
      ByEmail -> SignupStep.entries.toList()
      is ByPhone -> listOf(SignupStep.NAME, SignupStep.BIRTHDAY, SignupStep.COMPANY, SignupStep.PLAN, SignupStep.WHATSAPP)
    }
}

/** Which field on a step an error belongs under. */
enum class SignupField { NAME, BIRTHDAY, COMPANY, PHONE, EMAIL, PASSWORD, PLAN }

/** Everything the person has answered so far. Nothing is saved until the last step. */
data class SignupAnswers(
  val name: String = "",
  /** "YYYY-MM-DD", or null when skipped. */
  val birthday: String? = null,
  val company: String = "",
  val phone: String = "",
  val email: String = "",
  val password: String = "",
  val plan: String = PlanOption.DEFAULT_ID,
)

/** The first and last day a birthday can be. */
data class DayRange(val first: LocalDate, val last: LocalDate) {
  fun contains(day: LocalDate): Boolean = !day.isBefore(first) && !day.isAfter(last)
}

object Signup {
  /** The birthday range the web's date field allows. */
  const val BIRTHDAY_MIN = "1900-01-01"
  const val BIRTHDAY_MAX = "2010-12-31"

  /** Where the birthday starts before anyone touches it. */
  const val BIRTHDAY_START = "1990-06-15"

  /** The days a birthday can be: the web's range, never later than 16 years ago today (the server's rule). */
  fun birthdayRange(today: LocalDate = LocalDate.now()): DayRange {
    val low = Dates.day(BIRTHDAY_MIN) ?: LocalDate.of(1900, 1, 1)
    val webHigh = Dates.day(BIRTHDAY_MAX) ?: today
    val sixteen = today.minusYears(16)
    val high = if (sixteen.isBefore(webHigh)) sixteen else webHigh
    return DayRange(low, if (high.isBefore(low)) low else high)
  }

  /** A day as the server wants it: "1990-06-15". */
  fun iso(date: LocalDate): String = date.toString()

  /** The server's rule for a password (lib/auth.ts passwordProblem): null when it's fine, else the code. */
  fun passwordProblem(password: String): String? {
    if (password.length < 8) return "password_short"
    if (password.length > 200) return "password_long"
    val hasLetter = password.any { it.isLetter() }
    val hasDigit = password.any { it in '0'..'9' }
    return if (hasLetter && hasDigit) null else "password_weak"
  }

  private val emailShape = Regex("""^[^\s@]+@[^\s@]+\.[^\s@]+$""")

  /** The web's email check (looser than the shared one: any ending after the dot). */
  fun emailLooksRight(email: String): Boolean = emailShape.matches(email)

  /** What stops this step, as one of the server's own codes, or null when it can move on. */
  fun problem(step: SignupStep, a: SignupAnswers, today: LocalDate = LocalDate.now()): String? = when (step) {
    SignupStep.NAME -> if (a.name.trim().length > 1) null else "name_missing"
    SignupStep.BIRTHDAY -> {
      val b = a.birthday
      if (b == null) {
        null
      } else {
        val d = Dates.day(b)
        if (d != null && iso(d) == b && birthdayRange(today).contains(d)) null else "birthday_invalid"
      }
    }
    SignupStep.COMPANY -> if (a.company.trim().isEmpty()) "company_missing" else null
    SignupStep.PHONE -> if (Phone.valid(a.phone)) null else "phone_invalid"
    SignupStep.ACCOUNT -> if (!emailLooksRight(a.email.trim())) "invalid_email" else passwordProblem(a.password)
    SignupStep.PLAN -> if (PlanOption.find(a.plan) == null) "plan_invalid" else null
    SignupStep.WHATSAPP -> null
  }

  /**
   * False only while the step's one required answer is still blank; everything else is checked on
   * Next, so the person is told what's wrong instead of facing a dead button.
   */
  fun hasAnswer(step: SignupStep, a: SignupAnswers): Boolean = when (step) {
    SignupStep.NAME -> a.name.trim().isNotEmpty()
    SignupStep.COMPANY -> a.company.trim().isNotEmpty()
    SignupStep.PHONE -> a.phone.trim().isNotEmpty()
    SignupStep.ACCOUNT -> a.email.trim().isNotEmpty() && a.password.isNotEmpty()
    SignupStep.BIRTHDAY, SignupStep.PLAN, SignupStep.WHATSAPP -> true
  }

  /** The step a server error sends the person back to (SignupWizard's `stepFor`). Null: stay put. */
  fun stepForError(code: String): SignupStep? = when (code) {
    "name_missing" -> SignupStep.NAME
    "birthday_invalid" -> SignupStep.BIRTHDAY
    "company_missing" -> SignupStep.COMPANY
    "phone_invalid" -> SignupStep.PHONE
    "invalid_email", "email_taken", "password_short", "password_weak", "password_long" -> SignupStep.ACCOUNT
    "plan_invalid" -> SignupStep.PLAN
    else -> null
  }

  /** The field the sentence goes under. Null: it's about the whole thing (no connection, too many tries). */
  fun fieldForError(code: String): SignupField? = when (code) {
    "name_missing" -> SignupField.NAME
    "birthday_invalid" -> SignupField.BIRTHDAY
    "company_missing" -> SignupField.COMPANY
    "phone_invalid" -> SignupField.PHONE
    "invalid_email", "email_taken" -> SignupField.EMAIL
    "password_short", "password_weak", "password_long" -> SignupField.PASSWORD
    "plan_invalid" -> SignupField.PLAN
    else -> null
  }

  /**
   * What goes to POST /api/signup, built the way the web wizard builds it. With a phone proof there
   * is no password and no typed email; the proved number is the cell, so a typed one isn't used.
   */
  fun body(a: SignupAnswers, lang: Lang, whatsapp: Boolean, method: SignupMethod = SignupMethod.ByEmail): SignupBody {
    var email = a.email.trim()
    var password: String? = a.password
    var phone = a.phone.trim()
    var phoneProof: String? = null
    if (method is SignupMethod.ByPhone) {
      email = ""
      password = null
      phone = method.phone
      phoneProof = method.proof
    }
    val birthday = a.birthday
    return SignupBody(
      name = a.name.trim(),
      email = email,
      password = password,
      lang = lang,
      profile = SignupBody.Profile(
        birthday = if (birthday.isNullOrEmpty()) null else birthday,
        phone = phone,
        company = a.company.trim(),
        plan = a.plan,
        whatsapp = whatsapp,
      ),
      phoneProof = phoneProof,
    )
  }

  /**
   * The proof can't be used any more (it lasts 45 minutes), or the number got an account meanwhile:
   * the only way on is back to the first screen.
   */
  fun mustStartOver(code: String?): Boolean = code == "proof_expired" || code == "phone_taken"

  /**
   * "(703) 555-0123" as the digits arrive; anything that isn't a US number is left as typed.
   * Call it only when the text grew, so deleting never fights the person.
   */
  fun phoneAsTyped(text: String): String {
    if (!text.all { it.isDigit() || it in " ()-+." }) return text
    var d = text.filter { it.isDigit() }
    // No US area code starts with 1, so a leading 1 is the country code.
    val country = d.startsWith("1")
    if (country) d = d.drop(1)
    if (d.length > 10) return text
    val a = d.take(3)
    val b = d.drop(3).take(3)
    val c = d.drop(6)
    val out = if (d.length > 6) "($a) $b-$c" else if (d.length > 3) "($a) $b" else a
    return if (country) "+1 $out" else out
  }
}
