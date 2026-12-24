package com.loroai.app.onboarding

import com.loroai.app.data.Business
import com.loroai.app.data.Lang
import com.loroai.app.data.PaymentMethods
import com.loroai.app.data.Phone
import com.loroai.app.data.Settings
import com.loroai.app.data.SetupBody
import com.loroai.app.data.Words

// The business questions as plain rules (components/SetupWizard.tsx, lib/setup.ts): the starting
// answers, what each step needs, the body sent at the end of step 6, where a server error sends
// the person, and when the Loro team's help is offered.

/**
 * The screens of the setup, in the order they come. `PRICES` (the app's own: "¿Cuánto cobras?")
 * sits right after the answers are saved; the web numbers the others 1–7.
 */
enum class SetupStep {
  HELLO, BUSINESS, REGISTERED, CONTACT, PLACE, PAYMENT, VOICE, PRICES, LOGO, HELP, DONE;

  /**
   * Where the progress bar stands on this step, 1…7. The prices step isn't one of the seven: the
   * bar stays where the step before it left it. The help offer stays at 7.
   */
  val progress: Int
    get() = when (this) {
      HELLO, BUSINESS -> 1
      REGISTERED -> 2
      CONTACT -> 3
      PLACE -> 4
      PAYMENT -> 5
      VOICE, PRICES -> 6
      LOGO, HELP, DONE -> 7
    }

  companion object {
    /** The last step whose answers are saved together. */
    val lastQuestion: SetupStep = VOICE

    /** How many steps the progress bar counts ("Paso n de 7"). */
    const val COUNTED = 7
  }
}

/** Something a step still needs. Each one knows its sentence. */
sealed class SetupIssue {
  data object Name : SetupIssue()
  data object Registration : SetupIssue()
  data object Ein : SetupIssue()
  data object Site : SetupIssue()
  data object Website : SetupIssue()
  data object PhoneNumber : SetupIssue()
  data object EmailAddress : SetupIssue()
  data object State : SetupIssue()
  data object TaxRate : SetupIssue()
  data object PayNone : SetupIssue()
  data class PayDetail(val kind: PayKind) : SetupIssue()
  data object PayLink : SetupIssue()

  fun message(lang: Lang): String {
    val w = Words(lang)
    return when (this) {
      Name -> w("Tu negocio necesita un nombre.", "Your business needs a name.")
      Registration -> w("Escoge cómo está registrado tu negocio.", "Pick how your business is registered.")
      Ein -> w("Dinos si tienes EIN.", "Say whether you have an EIN.")
      Site -> w("Dinos si tienes página web.", "Say whether you have a website.")
      Website -> w("Escribe tu página web.", "Type your website.")
      PhoneNumber -> w("Escribe un teléfono de 10 dígitos.", "Type a 10-digit phone number.")
      EmailAddress -> w("Revisa el email.", "Check the email.")
      State -> w("Escoge el estado donde trabajas.", "Pick the state where you work.")
      TaxRate -> w("El impuesto va de 0 a 30%.", "The tax rate must be between 0 and 30%.")
      PayNone -> w("Escoge al menos una forma de pago y llena sus datos.", "Pick at least one way to get paid and fill in its details.")
      PayLink -> w("El enlace de pago tiene que empezar con https://", "The payment link must start with https://")
      is PayDetail -> when (kind) {
        PayKind.CHECK -> w("Escribe a nombre de quién van los cheques.", "Fill in who checks are payable to.")
        PayKind.ZELLE -> w("Escribe tu correo o teléfono de Zelle.", "Fill in your Zelle email or phone.")
        PayKind.VENMO -> w("Escribe tu usuario de Venmo.", "Fill in your Venmo username.")
        PayKind.BANK -> w("Escribe los datos de tu banco.", "Fill in your bank details.")
        PayKind.CARD -> w("Escribe tu enlace de pago.", "Fill in your payment link.")
        PayKind.OTHER, PayKind.CASH -> w("Escribe las instrucciones de pago.", "Fill in the payment instructions.")
      }
    }
  }
}

/** Everything the setup asks, as the person has it right now. */
data class SetupAnswers(
  val lang: Lang = Lang.ES,
  val name: String = "",
  val owner: String = "",
  /** The trades' ids joined by commas, in the order he picked them. */
  val trade: String = "",
  val legalEntity: String? = null,
  val hasEin: Boolean? = null,
  val hasSite: Boolean? = null,
  val website: String = "",
  val phone: String = "",
  val email: String = "",
  val address: String = "",
  val state: String = "",
  val chargesTax: Boolean = false,
  val taxRate: String = "",
  val payment: PaymentMethods = PaymentMethods(cash = PaymentMethods.Cash(enabled = true)),
  val dueDays: Int = 15,
  val reminderDays: Int = 7,
  val country: String = "US",
  val voiceGender: String = "male",
) {
  /** The first name Loro greets with. */
  val firstName: String get() = owner.split(" ").firstOrNull { it.isNotEmpty() } ?: ""

  // MARK: Ways to get paid

  fun isOn(kind: PayKind): Boolean = when (kind) {
    PayKind.CHECK -> payment.check != null
    PayKind.ZELLE -> payment.zelle != null
    PayKind.VENMO -> payment.venmo != null
    PayKind.CASH -> payment.cash != null
    PayKind.BANK -> payment.bank != null
    PayKind.CARD -> payment.card != null
    PayKind.OTHER -> payment.other != null
  }

  /** These answers with a way to pay switched on (with the web's starting detail) or off (forgetting its detail). */
  fun withOn(kind: PayKind, on: Boolean): SetupAnswers = copy(
    payment = when (kind) {
      PayKind.CHECK -> payment.copy(check = if (on) PaymentMethods.Check(true, payment.check?.payableTo ?: name) else null)
      PayKind.ZELLE -> payment.copy(zelle = if (on) PaymentMethods.Handle(true, payment.zelle?.handle ?: phone.filter { it.isDigit() }.takeLast(10)) else null)
      PayKind.VENMO -> payment.copy(venmo = if (on) PaymentMethods.Handle(true, payment.venmo?.handle ?: "") else null)
      PayKind.CASH -> payment.copy(cash = if (on) PaymentMethods.Cash(true) else null)
      PayKind.BANK -> payment.copy(bank = if (on) PaymentMethods.Bank(true, payment.bank?.details ?: "") else null)
      PayKind.CARD -> payment.copy(card = if (on) PaymentMethods.CardLink(true, payment.card?.link ?: "") else null)
      PayKind.OTHER -> payment.copy(other = if (on) PaymentMethods.Other(true, payment.other?.text ?: "") else null)
    },
  )

  fun detail(kind: PayKind): String = when (kind) {
    PayKind.CHECK -> payment.check?.payableTo ?: ""
    PayKind.ZELLE -> payment.zelle?.handle ?: ""
    PayKind.VENMO -> payment.venmo?.handle ?: ""
    PayKind.CASH -> ""
    PayKind.BANK -> payment.bank?.details ?: ""
    PayKind.CARD -> payment.card?.link ?: ""
    PayKind.OTHER -> payment.other?.text ?: ""
  }

  /** These answers with the detail of a way to pay that is on changed. The same answers when it's off. */
  fun withDetail(kind: PayKind, text: String): SetupAnswers {
    if (!isOn(kind)) return this
    return copy(
      payment = when (kind) {
        PayKind.CHECK -> payment.copy(check = PaymentMethods.Check(true, text))
        PayKind.ZELLE -> payment.copy(zelle = PaymentMethods.Handle(true, text))
        PayKind.VENMO -> payment.copy(venmo = PaymentMethods.Handle(true, text))
        PayKind.CASH -> payment
        PayKind.BANK -> payment.copy(bank = PaymentMethods.Bank(true, text))
        PayKind.CARD -> payment.copy(card = PaymentMethods.CardLink(true, text))
        PayKind.OTHER -> payment.copy(other = PaymentMethods.Other(true, text))
      },
    )
  }

  companion object {
    /**
     * The answers the wizard opens with: what the account already has (sign-up filled in the
     * business name, the phone and the email), with the web's fallbacks for the rest.
     */
    fun from(settings: Settings, ownerName: String, lang: Lang? = null): SetupAnswers {
      val s = settings
      var pay = Setup.onlyEnabled(s.paymentMethods)
      if (!pay.anyEnabled) pay = PaymentMethods(cash = PaymentMethods.Cash(enabled = true))
      val entity = s.legalEntity
      return SetupAnswers(
        lang = lang ?: s.lang,
        name = s.name,
        owner = s.ownerName.ifEmpty { ownerName },
        trade = Trade.list(s.trade).joinToString(","),
        legalEntity = if (entity != null && SetupChoices.legalEntities.contains(entity)) entity else null,
        hasEin = s.hasEin,
        hasSite = if (s.website.isEmpty()) null else true,
        website = s.website,
        phone = if (s.phone.isEmpty()) "" else Phone.pretty(s.phone),
        email = s.email,
        address = s.address,
        state = if (Places.state(s.state) == null) "" else s.state,
        chargesTax = s.taxEnabled,
        taxRate = if (s.taxRate > 0) Setup.rateText(s.taxRate) else "",
        payment = pay,
        dueDays = if (SetupChoices.due.contains(s.dueDays)) s.dueDays else 15,
        reminderDays = if (SetupChoices.reminder.contains(s.reminderDays)) s.reminderDays else 7,
        country = if (Places.country(s.country) == null) "US" else s.country,
        voiceGender = if (s.voiceGender == "female") "female" else "male",
      )
    }
  }
}

object Setup {
  /** A saved rate as field text: 6 → "6", 6.25 → "6.25". */
  fun rateText(rate: Double): String = if (rate == Math.floor(rate)) rate.toLong().toString() else rate.toString()

  /**
   * Keeps only digits and one dot, the way the web's tax field does. A comma counts as the dot:
   * that's the key the number pad shows when the phone is set to Spanish.
   */
  fun cleanRate(text: String): String {
    val out = StringBuilder()
    for (raw in text) {
      val ch = if (raw == ',') '.' else raw
      if (!(ch in '0'..'9' || ch == '.')) continue
      if (ch == '.' && out.contains('.')) continue
      out.append(ch)
    }
    return out.toString()
  }

  /** Drops the ways to pay that are stored switched off, so "there" always means "on". */
  fun onlyEnabled(p: PaymentMethods): PaymentMethods = PaymentMethods(
    check = if (p.check?.enabled == true) p.check else null,
    zelle = if (p.zelle?.enabled == true) p.zelle else null,
    venmo = if (p.venmo?.enabled == true) p.venmo else null,
    bank = if (p.bank?.enabled == true) p.bank else null,
    cash = if (p.cash?.enabled == true) p.cash else null,
    card = if (p.card?.enabled == true) p.card else null,
    other = if (p.other?.enabled == true) p.other else null,
  )

  /** The web's phone rule here: empty is fine, otherwise 10 digits (or 11 starting with 1). */
  fun phoneOk(text: String): Boolean = text.none { it.isDigit() } || Phone.valid(text)

  /** The web's email rule here: empty is fine, otherwise something@something.something. */
  fun emailOk(text: String): Boolean {
    val t = text.trim()
    return t.isEmpty() || Signup.emailLooksRight(t)
  }

  private val linkShape = Regex("""^https://\S+$""")
  fun linkOk(text: String): Boolean = linkShape.matches(text.trim())

  fun blank(s: String): Boolean = s.trim().isEmpty()

  /** The tax rate as a number; 0 when it isn't one. */
  private fun rate(text: String): Double = text.toDoubleOrNull() ?: 0.0

  /** What a step still needs before moving on, in the order it appears on the screen. Empty: go ahead. */
  fun issues(step: SetupStep, a: SetupAnswers): List<SetupIssue> = when (step) {
    SetupStep.HELLO, SetupStep.VOICE, SetupStep.PRICES, SetupStep.LOGO, SetupStep.HELP, SetupStep.DONE -> emptyList()
    SetupStep.BUSINESS -> if (blank(a.name)) listOf(SetupIssue.Name) else emptyList()
    SetupStep.REGISTERED -> {
      val out = mutableListOf<SetupIssue>()
      if (a.legalEntity == null) out.add(SetupIssue.Registration)
      if (a.hasEin == null) out.add(SetupIssue.Ein)
      if (a.hasSite == null) out.add(SetupIssue.Site) else if (a.hasSite == true && blank(a.website)) out.add(SetupIssue.Website)
      out
    }
    SetupStep.CONTACT -> {
      val out = mutableListOf<SetupIssue>()
      if (!phoneOk(a.phone)) out.add(SetupIssue.PhoneNumber)
      if (!emailOk(a.email)) out.add(SetupIssue.EmailAddress)
      out
    }
    SetupStep.PLACE -> {
      val out = mutableListOf<SetupIssue>()
      if (Places.state(a.state) == null) out.add(SetupIssue.State)
      if (a.chargesTax) {
        val r = rate(a.taxRate)
        if (!(r > 0 && r <= 30)) out.add(SetupIssue.TaxRate)
      }
      out
    }
    SetupStep.PAYMENT -> {
      if (!a.payment.anyEnabled) {
        listOf(SetupIssue.PayNone)
      } else {
        val out = mutableListOf<SetupIssue>()
        for (kind in PayKind.entries) {
          if (kind == PayKind.CASH || !a.isOn(kind)) continue
          if (blank(a.detail(kind))) {
            out.add(SetupIssue.PayDetail(kind))
          } else if (kind == PayKind.CARD && !linkOk(a.detail(kind))) {
            out.add(SetupIssue.PayLink)
          }
        }
        out
      }
    }
  }

  /** False only while the step's one required answer at the top is still blank. */
  fun hasAnswer(step: SetupStep, a: SetupAnswers): Boolean = if (step == SetupStep.BUSINESS) !blank(a.name) else true

  /** What goes to POST /api/setup, built the way the web wizard builds it. */
  fun body(a: SetupAnswers): SetupBody = SetupBody(
    business = Business(name = a.name, ownerName = a.owner, address = a.address, phone = a.phone, email = a.email, website = if (a.hasSite == true) a.website else ""),
    legalEntity = a.legalEntity,
    hasEin = a.hasEin,
    trade = a.trade,
    state = a.state,
    taxRate = if (a.chargesTax) rate(a.taxRate) else 0.0,
    dueDays = a.dueDays,
    reminderDays = a.reminderDays,
    paymentMethods = a.payment,
    country = a.country,
    voiceGender = a.voiceGender,
    lang = a.lang,
  )

  /** Which step a "field: message" error belongs to (lib/setup.ts stepOfError). */
  fun stepOfError(error: String): SetupStep {
    val field = error.substringBefore(":")
    if (field.startsWith("business.name") || field == "trade") return SetupStep.BUSINESS
    if (field == "business.website" || field == "legalEntity" || field == "hasEin") return SetupStep.REGISTERED
    if (field.startsWith("business.")) return SetupStep.CONTACT
    if (field == "state" || field == "taxRate") return SetupStep.PLACE
    if (field.startsWith("payment") || field == "dueDays" || field == "reminderDays") return SetupStep.PAYMENT
    return SetupStep.VOICE
  }

  /** The earliest step any of the errors belongs to; null when there are none. */
  fun firstStepOfErrors(errors: List<String>): SetupStep? = errors.map { stepOfError(it) }.minByOrNull { it.ordinal }

  /** The Loro team's help: a website when there is none, the EIN when it's missing or the business isn't registered. */
  data class Offers(val website: Boolean, val ein: Boolean) {
    val any: Boolean get() = website || ein
  }

  fun offers(a: SetupAnswers): Offers = Offers(website = a.hasSite == false, ein = a.hasEin == false || a.legalEntity == "none")

  /** Where the logo step leads. */
  fun afterLogo(a: SetupAnswers): SetupStep = if (offers(a).any) SetupStep.HELP else SetupStep.DONE

  /**
   * The step before this one. The logo goes back to the prices, help to the logo; the first and
   * last have none.
   */
  fun previous(step: SetupStep): SetupStep? = when (step) {
    SetupStep.HELLO, SetupStep.DONE -> null
    else -> SetupStep.entries[step.ordinal - 1]
  }

  private val fieldPrefix = Regex("""^[\w.]+: """)

  /** "field: English message" from the server, as a sentence in the person's language (lib/error-text.ts). */
  fun errorText(raw: String, lang: Lang): String {
    val found = fieldPrefix.find(raw)
    val msg = if (found != null) raw.substring(found.range.last + 1) else raw
    if (lang != Lang.ES) return msg
    return spanish[msg] ?: msg
  }

  private val spanish: Map<String, String> = mapOf(
    "That email doesn't look right." to "Ese correo no se ve bien.",
    "Your business needs a name." to "Tu negocio necesita un nombre.",
    "Use a 10-digit US phone number." to "Usa un teléfono de 10 dígitos.",
    "Fill in who checks are payable to." to "Escribe a nombre de quién van los cheques.",
    "Fill in your Zelle email or phone." to "Escribe tu correo o teléfono de Zelle.",
    "Fill in your Venmo username." to "Escribe tu usuario de Venmo.",
    "Fill in your bank details." to "Escribe los datos de tu banco.",
    "Fill in your payment link." to "Escribe tu enlace de pago.",
    "Fill in the payment instructions." to "Escribe las instrucciones de pago.",
    "The payment link must start with https://" to "El enlace de pago tiene que empezar con https://",
    "Choose at least one way to get paid." to "Escoge por lo menos una forma de pago.",
    "Pick your trade from the list." to "Escoge tu oficio de la lista.",
    "Pick the state where you work." to "Escoge el estado donde trabajas.",
    "The tax rate must be between 0 and 30%." to "El impuesto va de 0 a 30%.",
    "Pick when invoices are due." to "Escoge cuándo vencen las facturas.",
    "Pick how often to remind." to "Escoge cada cuánto recordar.",
    "Pick your country." to "Escoge tu país.",
    "Pick a voice." to "Escoge una voz.",
    "Pick a language." to "Escoge un idioma.",
    "Pick how your business is registered." to "Escoge cómo está registrado tu negocio.",
    "Say whether you have an EIN." to "Dinos si tienes EIN.",
  )
}

// MARK: The logo file

/** A picked picture, checked: ready to send, or refused with the reason. */
sealed class LogoResult {
  class Ready(val data: ByteArray, val mime: String) : LogoResult()
  data class Refused(val problem: LogoFile.Problem) : LogoResult()
}

/** Getting a picked picture ready for POST /api/settings/logo: PNG or JPEG, 1 MB at most. */
object LogoFile {
  const val MAX_BYTES = 1_000_000

  enum class Problem {
    TOO_BIG, BAD_TYPE;

    fun message(lang: Lang): String {
      val w = Words(lang)
      return when (this) {
        TOO_BIG -> w("Ese archivo pesa más de 1 MB.", "That file is over 1 MB.")
        BAD_TYPE -> w("Usa un PNG o JPG.", "Use a PNG or JPG.")
      }
    }
  }

  private val pngStart = intArrayOf(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)

  /** "image/png" or "image/jpeg" by the file's first bytes (the server checks the same way); null for anything else. */
  fun mime(data: ByteArray): String? {
    if (data.size >= 8 && pngStart.indices.all { (data[it].toInt() and 0xFF) == pngStart[it] }) return "image/png"
    if (data.size >= 3 && (data[0].toInt() and 0xFF) == 0xFF && (data[1].toInt() and 0xFF) == 0xD8 && (data[2].toInt() and 0xFF) == 0xFF) return "image/jpeg"
    return null
  }

  /** The web's two checks, as is: small enough, and the right kind. */
  fun check(data: ByteArray): LogoResult {
    if (data.size > MAX_BYTES) return LogoResult.Refused(Problem.TOO_BIG)
    val m = mime(data) ?: return LogoResult.Refused(Problem.BAD_TYPE)
    return LogoResult.Ready(data, m)
  }
}
